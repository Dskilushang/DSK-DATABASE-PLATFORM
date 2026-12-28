import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  Inject,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { performance } from "node:perf_hooks";
import Cursor from "pg-cursor";
import { Client } from "pg";
import type { QueryResult } from "pg";
import { DatabaseService } from "../database/database.service";
import { OrganizationRole, ProjectRole } from "../organizations/organization.service";
import { PROJECT_DATABASE_PROVISIONER } from "./project-database.types";
import type { ProjectDatabaseProvisioner } from "./project-database.types";
import { ProjectDatabaseCredentialVault } from "./project-database-credential-vault";
import { ProjectDatabaseReference } from "./project-database.types";

const MAX_SQL_BYTES = 16_000;
const MAX_PARAMETER_COUNT = 100;
const MAX_PARAMETER_BYTES = 256_000;
const MAX_RESULT_COLUMNS = 100;
const MAX_RESULT_ROWS = 500;
const MAX_RESULT_BYTES = 1_000_000;
const STATEMENT_TIMEOUT_MS = 10_000;
const LOCK_TIMEOUT_MS = 1_000;

interface ProjectGatewayRow {
  project_status: string;
  organization_role: OrganizationRole;
  project_role: ProjectRole | null;
  database_status: string | null;
  cluster_id: string | null;
  database_name: string | null;
  runtime_role_name: string | null;
  provider: "postgres" | "neon";
  neon_project_id: string | null;
  neon_branch_id: string | null;
  owner_role_name: string | null;
  credential_ciphertext: Buffer | null;
  credential_nonce: Buffer | null;
  credential_auth_tag: Buffer | null;
  credential_key_version: number | null;
}

interface QuotaReservation {
  periodStart: string;
  requestsUsed: number;
}

export interface ProjectSqlExecutionResult {
  projectId: string;
  command: string;
  rowCount: number;
  columns: Array<{ name: string; dataTypeId: number }>;
  rows: Array<Record<string, unknown>>;
  rowsTruncated: boolean;
  readOnly: boolean;
  durationMs: number;
  usage: {
    periodStart: string;
    requestsUsed: number;
    dailyLimit: number;
    remaining: number;
  };
}

function isReadOnlyRole(
  organizationRole: OrganizationRole,
  projectRole: ProjectRole | null,
): boolean {
  if (organizationRole === "owner" || organizationRole === "admin") {
    return false;
  }
  if (projectRole === "admin" || projectRole === "developer") return false;
  return projectRole === "viewer";
}

function validateSqlInput(sql: string, parameters: unknown[]): void {
  if (typeof sql !== "string" || Buffer.byteLength(sql, "utf8") > MAX_SQL_BYTES) {
    throw new BadRequestException("SQL must be a non-empty statement under 16 KB");
  }
  if (sql.trim().length === 0) {
    throw new BadRequestException("SQL must be a non-empty statement under 16 KB");
  }
  if (!Array.isArray(parameters) || parameters.length > MAX_PARAMETER_COUNT) {
    throw new BadRequestException("A query may include at most 100 parameters");
  }

  let totalBytes = 0;
  for (const value of parameters) {
    if (value === null || typeof value === "boolean") continue;
    if (typeof value === "number") {
      if (!Number.isFinite(value)) {
        throw new BadRequestException("SQL parameters must be finite JSON scalars");
      }
      totalBytes += 8;
      continue;
    }
    if (typeof value !== "string") {
      throw new BadRequestException("SQL parameters must be strings, numbers, booleans, or null");
    }
    totalBytes += Buffer.byteLength(value, "utf8");
  }

  if (totalBytes > MAX_PARAMETER_BYTES) {
    throw new BadRequestException("SQL parameter payload exceeds 256 KB");
  }
}

function serializedStringBytes(value: string, maximum: number): number {
  let bytes = 2;
  for (let index = 0; index < value.length; index += 1) {
    const codeUnit = value.charCodeAt(index);
    if (codeUnit === 0x22 || codeUnit === 0x5c || [0x08, 0x09, 0x0a, 0x0c, 0x0d].includes(codeUnit)) {
      bytes += 2;
    } else if (codeUnit < 0x20) {
      bytes += 6;
    } else if (codeUnit >= 0xd800 && codeUnit <= 0xdbff) {
      const next = value.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        index += 1;
      } else {
        bytes += 6;
      }
    } else if (codeUnit >= 0xdc00 && codeUnit <= 0xdfff) {
      bytes += 6;
    } else if (codeUnit <= 0x7f) {
      bytes += 1;
    } else if (codeUnit <= 0x7ff) {
      bytes += 2;
    } else {
      bytes += 3;
    }
    if (bytes > maximum) return maximum + 1;
  }
  return bytes;
}

function boundedJsonBytes(
  value: unknown,
  maximum: number,
  ancestors = new WeakSet<object>(),
  arrayItem = false,
): number {
  if (maximum < 0) return 1;
  if (value === null) return 4;
  if (typeof value === "string") return serializedStringBytes(value, maximum);
  if (typeof value === "boolean") return value ? 4 : 5;
  if (typeof value === "number") {
    return Buffer.byteLength(JSON.stringify(value) ?? "null", "utf8");
  }
  if (value === undefined || typeof value === "function" || typeof value === "symbol") {
    return arrayItem ? 4 : 0;
  }
  if (typeof value === "bigint") {
    throw new TypeError("BigInt values cannot be serialized as JSON");
  }
  if (typeof value !== "object") {
    throw new TypeError("Database response contains an unsupported JSON value");
  }

  if (Buffer.isBuffer(value)) {
    let bytes = Buffer.byteLength('{"type":"Buffer","data":[');
    for (let index = 0; index < value.length; index += 1) {
      if (index > 0) bytes += 1;
      const byte = value[index] ?? 0;
      bytes += byte < 10 ? 1 : byte < 100 ? 2 : 3;
      if (bytes > maximum) return maximum + 1;
    }
    return bytes + 2;
  }
  if (value instanceof Date) {
    return boundedJsonBytes(value.toJSON(), maximum, ancestors);
  }
  if (ancestors.has(value)) {
    throw new TypeError("Circular database response cannot be serialized as JSON");
  }

  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      let bytes = 2;
      for (let index = 0; index < value.length; index += 1) {
        if (index > 0) bytes += 1;
        if (bytes > maximum) return maximum + 1;
        bytes += boundedJsonBytes(value[index], maximum - bytes, ancestors, true);
        if (bytes > maximum) return maximum + 1;
      }
      return bytes;
    }

    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      const toJSON = (value as { toJSON?: () => unknown }).toJSON;
      if (typeof toJSON === "function") {
        return boundedJsonBytes(toJSON.call(value), maximum, ancestors);
      }
      throw new TypeError("Database response contains an unsupported object");
    }

    let bytes = 2;
    let first = true;
    for (const key in value as Record<string, unknown>) {
      if (!Object.prototype.hasOwnProperty.call(value, key)) continue;
      const propertyValue = (value as Record<string, unknown>)[key];
      if (propertyValue === undefined || typeof propertyValue === "function" || typeof propertyValue === "symbol") {
        continue;
      }
      if (!first) bytes += 1;
      first = false;
      if (bytes > maximum) return maximum + 1;
      bytes += serializedStringBytes(key, maximum - bytes) + 1;
      if (bytes > maximum) return maximum + 1;
      bytes += boundedJsonBytes(propertyValue, maximum - bytes, ancestors);
      if (bytes > maximum) return maximum + 1;
    }
    return bytes;
  } finally {
    ancestors.delete(value);
  }
}

interface CursorInternals {
  _result: QueryResult<Record<string, unknown>>;
  state: string;
  handleRowDescription(message: unknown): void;
  _ifNoData(): void;
}

interface BoundedQueryResult {
  fields: QueryResult<Record<string, unknown>>["fields"];
  command: string;
  rowCount: number;
  rows: Array<Record<string, unknown>>;
  truncated: boolean;
  bytes: number;
}

function waitForCursorFields(
  cursor: Cursor<Record<string, unknown>>,
  internals: CursorInternals,
): Promise<QueryResult<Record<string, unknown>>["fields"]> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const originalRowDescription = internals.handleRowDescription.bind(cursor);
    const originalNoData = internals._ifNoData.bind(cursor);
    const restore = () => {
      internals.handleRowDescription = originalRowDescription;
      internals._ifNoData = originalNoData;
      cursor.removeListener("error", onError);
    };
    const finish = () => {
      if (settled) return;
      settled = true;
      restore();
      resolve(internals._result.fields);
    };
    const onError = (error: Error) => {
      if (settled) return;
      settled = true;
      restore();
      reject(error);
    };

    cursor.once("error", onError);
    internals.handleRowDescription = (message) => {
      originalRowDescription(message);
      finish();
    };
    internals._ifNoData = () => {
      originalNoData();
      finish();
    };
  });
}

function readCursorRows(
  cursor: Cursor<Record<string, unknown>>,
  maximumRows: number,
): Promise<{
  rows: Array<Record<string, unknown>>;
  result: QueryResult<Record<string, unknown>>;
}> {
  return new Promise((resolve, reject) => {
    cursor.read(maximumRows, (error, rows, result) => {
      if (error) {
        reject(error);
      } else {
        resolve({ rows, result });
      }
    });
  });
}

async function executeBoundedQuery(
  client: Client,
  sql: string,
  parameters: unknown[],
): Promise<BoundedQueryResult> {
  const cursor = new Cursor<Record<string, unknown>>(sql, parameters);
  const internals = cursor as unknown as CursorInternals;
  const rows: Array<Record<string, unknown>> = [];
  let bytes = 0;
  let truncated = false;

  try {
    const fieldsPromise = waitForCursorFields(cursor, internals);
    client.query(cursor);
    const fields = await fieldsPromise;
    if (fields.length > MAX_RESULT_COLUMNS) {
      await cursor.close();
      throw new BadRequestException(
        `SQL results are limited to ${MAX_RESULT_COLUMNS} columns`,
      );
    }

    let result = internals._result;
    while (true) {
      const chunk = await readCursorRows(cursor, 1);
      result = chunk.result;
      if (chunk.rows.length === 0) break;

      const row = chunk.rows[0];
      if (!row) continue;
      let rowBytes: number;
      try {
        rowBytes = boundedJsonBytes(row, MAX_RESULT_BYTES);
      } catch {
        throw new ServiceUnavailableException(
          "The database response contains a value that cannot be serialized",
        );
      }
      if (rows.length >= MAX_RESULT_ROWS || bytes + rowBytes > MAX_RESULT_BYTES) {
        truncated = true;
        await cursor.close();
        break;
      }
      rows.push(row);
      bytes += rowBytes;
    }

    return {
      fields: result.fields,
      command: result.command ?? "QUERY",
      rowCount: result.rowCount ?? rows.length,
      rows,
      truncated,
      bytes,
    };
  } catch (error) {
    if (internals.state !== "done" && internals.state !== "error") {
      await cursor.close().catch(() => undefined);
    }
    throw error;
  }
}

function postgresErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? code : undefined;
}

@Injectable()
export class ProjectDatabaseGatewayService {
  private readonly logger = new Logger(ProjectDatabaseGatewayService.name);
  private readonly dailyQueryLimit: number;

  constructor(
    private readonly database: DatabaseService,
    @Inject(PROJECT_DATABASE_PROVISIONER)
    private readonly provisioner: ProjectDatabaseProvisioner,
    private readonly credentialVault: ProjectDatabaseCredentialVault,
    config: ConfigService,
  ) {
    this.dailyQueryLimit = config.getOrThrow<number>("DATA_PLANE_DAILY_QUERY_LIMIT");
  }

  async executeSql(
    userId: string,
    organizationId: string,
    projectId: string,
    sql: string,
    parameters: unknown[] = [],
  ): Promise<ProjectSqlExecutionResult> {
    validateSqlInput(sql, parameters);
    if (!this.provisioner.isConfigured || !this.credentialVault.isConfigured) {
      throw new ServiceUnavailableException(
        "The project SQL gateway is not configured on this DSK instance",
      );
    }

    const context = await this.reserveProjectQuery(
      userId,
      organizationId,
      projectId,
    );
    const connectionString = this.provisioner.createRuntimeConnectionString(
      context.reference,
      context.runtimePassword,
    );
    const readOnly = isReadOnlyRole(
      context.organizationRole,
      context.projectRole,
    );
    const client = new Client({
      connectionString,
      connectionTimeoutMillis: 5_000,
      query_timeout: STATEMENT_TIMEOUT_MS + 2_000,
      statement_timeout: STATEMENT_TIMEOUT_MS,
      idle_in_transaction_session_timeout: STATEMENT_TIMEOUT_MS + 2_000,
      application_name: `dsk-gateway-${context.reference.projectId.slice(0, 8)}`,
    });
    const startedAt = performance.now();
    let successful = false;
    let returnedRows = 0;
    let responseBytes = 0;

    try {
      await client.connect();
      await client.query(readOnly ? "BEGIN READ ONLY" : "BEGIN");
      await client.query(`SET LOCAL lock_timeout TO '${LOCK_TIMEOUT_MS}ms'`);
      const bounded = await executeBoundedQuery(client, sql, parameters);
      returnedRows = bounded.rows.length;
      responseBytes = bounded.bytes;
      await client.query("COMMIT");
      successful = true;

      return {
        projectId: context.reference.projectId,
        command: bounded.command,
        rowCount: bounded.rowCount,
        columns: bounded.fields.map((field) => ({
          name: field.name,
          dataTypeId: field.dataTypeID,
        })),
        rows: bounded.rows,
        rowsTruncated: bounded.truncated,
        readOnly,
        durationMs: Math.round((performance.now() - startedAt) * 10) / 10,
        usage: {
          periodStart: context.quota.periodStart,
          requestsUsed: context.quota.requestsUsed,
          dailyLimit: this.dailyQueryLimit,
          remaining: Math.max(0, this.dailyQueryLimit - context.quota.requestsUsed),
        },
      };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw this.mapQueryError(error);
    } finally {
      await client.end().catch(() => undefined);
      await this.recordQueryResult(
        context.reference.projectId,
        context.quota.periodStart,
        returnedRows,
        responseBytes,
        !successful,
      );
    }
  }

  private async reserveProjectQuery(
    userId: string,
    organizationId: string,
    projectId: string,
  ): Promise<{
    reference: ProjectDatabaseReference;
    runtimePassword: string;
    organizationRole: OrganizationRole;
    projectRole: ProjectRole | null;
    quota: QuotaReservation;
  }> {
    if (!this.provisioner.isConfigured || !this.credentialVault.isConfigured) {
      throw new ServiceUnavailableException(
        "The project SQL gateway is not configured on this DSK instance",
      );
    }

    return this.database.transaction(async (client) => {
      const result = await client.query<ProjectGatewayRow>(
        `SELECT p.status AS project_status,
                om.role AS organization_role,
                pm.role AS project_role,
                d.status AS database_status,
                d.cluster_id,
                d.database_name,
                d.runtime_role_name,
                d.provider,
                d.neon_project_id,
                d.neon_branch_id,
                d.owner_role_name,
                d.credential_ciphertext,
                d.credential_nonce,
                d.credential_auth_tag,
                d.credential_key_version
         FROM public.dsk_projects AS p
         JOIN public.dsk_organization_members AS om
           ON om.organization_id = p.organization_id
          AND om.user_id = $3
         LEFT JOIN public.dsk_project_members AS pm
           ON pm.organization_id = p.organization_id
          AND pm.project_id = p.id
          AND pm.user_id = om.user_id
         LEFT JOIN public.dsk_project_databases AS d
           ON d.project_id = p.id
         WHERE p.organization_id = $1
           AND p.id = $2
         FOR SHARE OF p`,
        [organizationId, projectId, userId],
      );
      const row = result.rows[0];
      if (!row) throw new NotFoundException("Project not found");

      if (
        row.organization_role !== "owner" &&
        row.organization_role !== "admin" &&
        row.project_role === null
      ) {
        throw new NotFoundException("Project not found");
      }
      if (row.project_status !== "active") {
        throw new ConflictException("The project is not active");
      }
      if (row.database_status !== "active") {
        throw new ServiceUnavailableException(
          "The project database is not active",
        );
      }
      if (
        !row.credential_ciphertext ||
        !row.credential_nonce ||
        !row.credential_auth_tag ||
        row.credential_key_version === null
      ) {
        throw new ServiceUnavailableException(
          "The project database credentials are not available to the SQL gateway; rotate credentials after configuring DATA_PLANE_CREDENTIALS_KEY",
        );
      }

      const configuredReference = this.provisioner.getReference(projectId);
      const storedProvider = row.provider ?? "postgres";
      const reference: ProjectDatabaseReference = {
        ...configuredReference,
        ...(storedProvider === "neon"
          ? {
              provider: "neon" as const,
              ...(row.neon_project_id ? { neonProjectId: row.neon_project_id } : {}),
              ...(row.neon_branch_id ? { neonBranchId: row.neon_branch_id } : {}),
              ...(row.owner_role_name ? { ownerRoleName: row.owner_role_name } : {}),
            }
          : {}),
      };
      if (
        row.cluster_id !== reference.clusterId ||
        storedProvider !== (configuredReference.provider ?? "postgres") ||
        row.database_name !== reference.databaseName ||
        row.runtime_role_name !== reference.runtimeRoleName
      ) {
        throw new ServiceUnavailableException(
          "Project database metadata does not match the configured data-plane cluster",
        );
      }

      let runtimePassword: string;
      try {
        runtimePassword = this.credentialVault.decrypt(reference.projectId, {
          version: row.credential_key_version,
          nonce: row.credential_nonce,
          ciphertext: row.credential_ciphertext,
          authenticationTag: row.credential_auth_tag,
        });
      } catch {
        throw new ServiceUnavailableException(
          "The project database credential is unavailable; rotate credentials to restore gateway access",
        );
      }

      const quotaResult = await client.query<{
        period_start: string;
        request_count: string | number;
      }>(
        `INSERT INTO public.dsk_project_query_usage AS usage (
           project_id, period_start, request_count
         )
         VALUES ($1, (now() AT TIME ZONE 'UTC')::date, 1)
         ON CONFLICT (project_id) DO UPDATE
         SET period_start = EXCLUDED.period_start,
             request_count = CASE
               WHEN usage.period_start < EXCLUDED.period_start THEN 1
               ELSE usage.request_count + 1
             END,
             updated_at = now()
         WHERE usage.period_start < EXCLUDED.period_start
            OR usage.request_count < $2
         RETURNING period_start::text AS period_start, request_count`,
        [reference.projectId, this.dailyQueryLimit],
      );
      const quotaRow = quotaResult.rows[0];
      if (!quotaRow) {
        throw new HttpException(
          "The daily SQL query limit for this project has been reached",
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }

      const requestsUsed = Number(quotaRow.request_count);
      if (!Number.isSafeInteger(requestsUsed) || requestsUsed < 1) {
        throw new ServiceUnavailableException(
          "Project query quota metadata is invalid",
        );
      }

      return {
        reference,
        runtimePassword,
        organizationRole: row.organization_role,
        projectRole: row.project_role,
        quota: {
          periodStart: quotaRow.period_start,
          requestsUsed,
        },
      };
    });
  }

  private async recordQueryResult(
    projectId: string,
    periodStart: string,
    rowsReturned: number,
    responseBytes: number,
    failed: boolean,
  ): Promise<void> {
    try {
      await this.database.transaction(async (client) => {
        await client.query(
          `UPDATE public.dsk_project_query_usage
           SET rows_returned = rows_returned + $3,
               response_bytes = response_bytes + $4,
               failed_requests = failed_requests + $5
           WHERE project_id = $1 AND period_start = $2::date`,
          [projectId, periodStart, rowsReturned, responseBytes, failed ? 1 : 0],
        );
      });
    } catch {
      this.logger.error(
        `Could not record SQL gateway usage for project ${projectId}`,
      );
    }
  }

  private mapQueryError(error: unknown): Error {
    if (
      error instanceof BadRequestException ||
      error instanceof ConflictException ||
      error instanceof ForbiddenException ||
      error instanceof NotFoundException ||
      error instanceof ServiceUnavailableException
    ) {
      return error;
    }

    const code = postgresErrorCode(error);
    if (code === "57014") {
      return new BadRequestException({
        message: "The SQL query exceeded the 10 second execution limit",
        code,
      });
    }
    if (code === "42501" || code === "25006") {
      return new ForbiddenException({
        message: "The project database rejected this operation",
        code,
      });
    }
    if (code?.startsWith("08") || code === "3D000" || code === "28P01") {
      return new ServiceUnavailableException(
        "The project database is unavailable to the SQL gateway",
      );
    }
    if (code) {
      return new BadRequestException({
        message: "The project database could not execute this SQL statement",
        code,
      });
    }

    return new ServiceUnavailableException(
      "The SQL gateway could not complete this request",
    );
  }
}

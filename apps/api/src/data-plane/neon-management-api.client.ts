import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

const NEON_API_ORIGIN = "https://console.neon.tech/api/v2";
const DEFAULT_POSTGRES_VERSION = 17;
const MIN_COMPUTE_UNITS = 0.25;
const MAX_COMPUTE_UNITS = 0.25;
const COMPUTE_SUSPEND_SECONDS = 300;

interface NeonProjectCreateResponse {
  project?: { id?: unknown };
  branch?: { id?: unknown };
  operations?: Array<{ id?: unknown }>;
}

interface NeonProjectOperationsResponse {
  operations?: Array<{ id?: unknown; status?: unknown }>;
}

interface NeonConnectionUriResponse {
  uri?: unknown;
}

interface NeonApiErrorBody {
  message?: unknown;
  code?: unknown;
  request_id?: unknown;
}

function safeProviderText(value: unknown, maxLength = 240): string | undefined {
  if (typeof value !== "string") return undefined;
  const safe = value
    .replace(/postgres(?:ql)?:\/\/[^\s"'<>]+/gi, "[redacted-uri]")
    .replace(/\bBearer\s+[^\s"'<>]+/gi, "Bearer [redacted]")
    .replace(/\b(?:napi|sk|pk)_[A-Za-z0-9_-]{8,}\b/g, "[redacted-key]")
    .replace(/\b(password|passwd|token|secret|authorization)\s*[:=]\s*[^\s,;]+/gi, "$1=[redacted]")
    .replace(/[\r\n\t]+/g, " ")
    .slice(0, maxLength);
  return safe || undefined;
}

export class NeonManagementApiError extends Error {
  constructor(
    readonly statusCode: number,
    readonly providerCode?: string,
    readonly providerMessage?: string,
    readonly requestId?: string,
  ) {
    super(`Neon Management API request failed with HTTP ${statusCode}`);
    this.name = "NeonManagementApiError";
  }
}

export interface NeonCreatedProject {
  projectId: string;
  branchId: string;
  operationIds: string[];
}

export interface NeonOperationWaitOptions {
  timeoutMs?: number;
  pollIntervalMs?: number;
}

export interface NeonProjectConnectionOptions {
  projectId: string;
  branchId: string;
  databaseName: string;
  roleName: string;
  pooled: boolean;
}

@Injectable()
export class NeonManagementApiClient {
  private readonly logger = new Logger(NeonManagementApiClient.name);
  private readonly apiKey: string | undefined;
  private readonly organizationId: string | undefined;
  private readonly regionId: string | undefined;

  constructor(config: ConfigService) {
    this.apiKey = config.get<string>("NEON_API_KEY");
    this.organizationId = config.get<string>("NEON_ORG_ID");
    this.regionId = config.get<string>("NEON_REGION_ID");
  }

  get isConfigured(): boolean {
    return Boolean(this.apiKey && this.organizationId && this.regionId);
  }

  async createProject(
    dskProjectId: string,
    databaseName: string,
    ownerRoleName: string,
    onCreated?: (project: NeonCreatedProject) => Promise<void>,
  ): Promise<NeonCreatedProject> {
    this.requireConfiguration();
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(dskProjectId) ||
      !/^[a-z_][a-z0-9_]{0,62}$/.test(databaseName) ||
      !/^[a-z_][a-z0-9_]{0,62}$/.test(ownerRoleName)
    ) {
      throw new Error("Neon project resource identifiers are invalid");
    }

    const response = await this.request<NeonProjectCreateResponse>(
      "POST",
      "/projects",
      {
        project: {
          name: `dsk-${dskProjectId.toLowerCase()}`,
          org_id: this.organizationId,
          region_id: this.regionId,
          pg_version: DEFAULT_POSTGRES_VERSION,
          store_passwords: true,
          provisioner: "k8s-neonvm",
          default_endpoint_settings: {
            autoscaling_limit_min_cu: MIN_COMPUTE_UNITS,
            autoscaling_limit_max_cu: MAX_COMPUTE_UNITS,
            suspend_timeout_seconds: COMPUTE_SUSPEND_SECONDS,
          },
          branch: {
            name: "main",
            database_name: databaseName,
            role_name: ownerRoleName,
          },
        },
      },
    );

    const projectId = response.project?.id;
    const branchId = response.branch?.id;
    const operationIds = response.operations?.map((operation) => operation.id);
    if (
      typeof projectId !== "string" ||
      !/^[a-z0-9-]{8,64}$/.test(projectId) ||
      typeof branchId !== "string" ||
      !/^[a-z0-9-]{8,64}$/.test(branchId) ||
      !operationIds ||
      operationIds.length === 0 ||
      operationIds.some(
        (operationId) =>
          typeof operationId !== "string" ||
          !/^[a-z0-9-]{8,64}$/.test(operationId),
      )
    ) {
      throw new Error(
        "Neon did not return valid project, branch and operation identifiers",
      );
    }

    const created = { projectId, branchId, operationIds: operationIds as string[] };
    try {
      await onCreated?.(created);
      await this.waitForOperations(projectId, operationIds as string[]);
    } catch (error) {
      // The create response already identifies the provider resource. Attempt
      // compensation if metadata persistence or asynchronous operations fail.
      await this.deleteProject(projectId).catch(() => undefined);
      throw error;
    }
    return created;
  }

  async waitForOperations(
    projectId: string,
    operationIds: string[],
    options: NeonOperationWaitOptions = {},
  ): Promise<void> {
    this.assertProjectId(projectId);
    if (
      operationIds.length === 0 ||
      operationIds.some((id) => !/^[a-z0-9-]{8,64}$/.test(id))
    ) {
      throw new Error("Neon operation identifiers are invalid");
    }

    const timeoutMs = options.timeoutMs ?? 120_000;
    const pollIntervalMs = options.pollIntervalMs ?? 500;
    if (
      !Number.isSafeInteger(timeoutMs) ||
      timeoutMs < 1 ||
      !Number.isSafeInteger(pollIntervalMs) ||
      pollIntervalMs < 0
    ) {
      throw new Error("Neon operation wait options are invalid");
    }

    const pending = new Set(operationIds);
    const deadline = Date.now() + timeoutMs;
    while (pending.size > 0) {
      const response = await this.request<NeonProjectOperationsResponse>(
        "GET",
        `/projects/${encodeURIComponent(projectId)}/operations?limit=100`,
      );
      for (const operation of response.operations ?? []) {
        if (typeof operation.id !== "string" || !pending.has(operation.id)) {
          continue;
        }
        if (operation.status === "finished" || operation.status === "skipped") {
          pending.delete(operation.id);
        } else if (
          operation.status === "failed" ||
          operation.status === "error" ||
          operation.status === "cancelled"
        ) {
          throw new Error("A Neon project provisioning operation failed");
        }
      }

      if (pending.size === 0) return;
      if (Date.now() >= deadline) {
        throw new Error("Timed out waiting for Neon project operations");
      }
      await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
    }
  }

  async getProject(projectId: string): Promise<Record<string, unknown>> {
    this.assertProjectId(projectId);
    try {
      return await this.request<Record<string, unknown>>(
        "GET",
        `/projects/${encodeURIComponent(projectId)}`,
      );
    } catch (error) {
      if (error instanceof Error && error.message.includes("HTTP 404")) {
        return { not_found: true };
      }
      throw error;
    }
  }

  async getConnectionUri(
    options: NeonProjectConnectionOptions,
  ): Promise<string> {
    this.assertProjectId(options.projectId);
    if (
      !/^[a-z0-9-]{8,64}$/.test(options.branchId) ||
      !/^[a-z_][a-z0-9_]{0,62}$/.test(options.databaseName) ||
      !/^[a-z_][a-z0-9_]{0,62}$/.test(options.roleName)
    ) {
      throw new Error("Neon connection resource identifiers are invalid");
    }

    const query = new URLSearchParams({
      database_name: options.databaseName,
      role_name: options.roleName,
      branch_id: options.branchId,
      pooled: String(options.pooled),
    });
    const response = await this.request<NeonConnectionUriResponse>(
      "GET",
      `/projects/${encodeURIComponent(options.projectId)}/connection_uri?${query.toString()}`,
    );
    if (
      typeof response.uri !== "string" ||
      !response.uri.startsWith("postgresql://")
    ) {
      throw new Error("Neon did not return a valid PostgreSQL connection URI");
    }
    return response.uri;
  }

  async deleteProject(projectId: string): Promise<void> {
    this.assertProjectId(projectId);
    await this.request<Record<string, unknown>>(
      "DELETE",
      `/projects/${encodeURIComponent(projectId)}`,
    );
  }

  private assertProjectId(projectId: string): void {
    if (!/^[a-z0-9-]{8,64}$/.test(projectId)) {
      throw new Error("Neon project identifier is invalid");
    }
  }

  private requireConfiguration(): void {
    if (!this.isConfigured) {
      throw new Error(
        "Neon project provisioning requires NEON_API_KEY, NEON_ORG_ID and NEON_REGION_ID",
      );
    }
  }

  private async request<T>(
    method: "GET" | "POST" | "DELETE",
    path: string,
    body?: Record<string, unknown>,
  ): Promise<T> {
    this.requireConfiguration();
    const startedAt = Date.now();
    const safePath = path.split("?")[0];
    let response: Response;
    try {
      response = await fetch(`${NEON_API_ORIGIN}${path}`, {
        method,
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${this.apiKey}`,
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (error) {
      this.logger.error(JSON.stringify({
        event: "neon.management_api.request_failed",
        method,
        path: safePath,
        errorName: error instanceof Error ? error.name : "UnknownError",
        durationMs: Date.now() - startedAt,
      }));
      throw error;
    }

    if (!response.ok) {
      // Keep only Neon’s documented diagnostic fields. Never log raw response bodies,
      // request headers, payloads, credentials, or connection URIs.
      let providerError: NeonApiErrorBody = {};
      try {
        providerError = await response.clone().json() as NeonApiErrorBody;
      } catch {
        providerError = {};
      }
      const providerCode = safeProviderText(providerError.code, 80);
      const providerMessage = safeProviderText(providerError.message);
      const requestId = safeProviderText(providerError.request_id, 100);
      this.logger.error(JSON.stringify({
        event: "neon.management_api.response_error",
        method,
        path: safePath,
        statusCode: response.status,
        ...(providerCode ? { providerCode } : {}),
        ...(providerMessage ? { providerMessage } : {}),
        ...(requestId ? { requestId } : {}),
        durationMs: Date.now() - startedAt,
      }));
      throw new NeonManagementApiError(response.status, providerCode, providerMessage, requestId);
    }

    if (response.status === 204) {
      this.logger.log(JSON.stringify({
        event: "neon.management_api.request_succeeded",
        method,
        path: safePath,
        statusCode: response.status,
        durationMs: Date.now() - startedAt,
      }));
      return {} as T;
    }
    try {
      const result = (await response.json()) as T;
      this.logger.log(JSON.stringify({
        event: "neon.management_api.request_succeeded",
        method,
        path: safePath,
        statusCode: response.status,
        durationMs: Date.now() - startedAt,
      }));
      return result;
    } catch {
      this.logger.error(JSON.stringify({
        event: "neon.management_api.invalid_json",
        method,
        path: safePath,
        statusCode: response.status,
        durationMs: Date.now() - startedAt,
      }));
      throw new Error("Neon Management API returned an invalid JSON response");
    }
  }
}

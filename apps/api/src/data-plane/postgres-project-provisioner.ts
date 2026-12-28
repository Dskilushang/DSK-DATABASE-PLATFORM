import { randomBytes } from "node:crypto";
import { Injectable, Logger, OnApplicationShutdown } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Client, Pool, PoolClient } from "pg";
import {
  ProjectDatabaseProvisioningInProgressError,
  ProjectDatabaseReference,
  ProvisionedProjectDatabase,
} from "./project-database.types";

const CONNECTION_LIMIT = 20;
const PROJECT_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`;
}

function quoteLiteral(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

export function projectDatabaseNames(projectId: string): {
  databaseName: string;
  runtimeRoleName: string;
} {
  if (!PROJECT_ID_PATTERN.test(projectId)) {
    throw new Error("A valid DSK project UUID is required");
  }
  const token = projectId.replaceAll("-", "").toLowerCase();
  return {
    databaseName: `dsk_${token}`,
    runtimeRoleName: `dsk_app_${token}`,
  };
}

@Injectable()
export class PostgresProjectProvisioner implements OnApplicationShutdown {
  private readonly logger = new Logger(PostgresProjectProvisioner.name);
  private readonly adminDatabaseUrl: string | undefined;
  private readonly configuredClusterId: string | undefined;
  private readonly pool: Pool | undefined;
  private shutdownStarted = false;

  constructor(private readonly config: ConfigService) {
    this.adminDatabaseUrl = config.get<string>("DATA_PLANE_ADMIN_DATABASE_URL");
    this.configuredClusterId = config.get<string>("DATA_PLANE_CLUSTER_ID");
    if (this.adminDatabaseUrl && this.configuredClusterId) {
      const pool = new Pool({
        connectionString: this.adminDatabaseUrl,
        connectionTimeoutMillis: 3_000,
        idleTimeoutMillis: 30_000,
        statement_timeout: 60_000,
        max: 4,
        application_name: `dsk-provisioner-${this.configuredClusterId}`,
      });
      pool.on("error", (error: Error) => {
        this.logger.error(
          "An idle data-plane PostgreSQL connection failed",
          error.stack,
        );
      });
      this.pool = pool;
    }
  }

  get isConfigured(): boolean {
    return this.pool !== undefined;
  }

  get clusterId(): string | null {
    return this.configuredClusterId ?? null;
  }

  getReference(projectId: string): ProjectDatabaseReference {
    if (!this.isConfigured || !this.configuredClusterId) {
      throw new Error("Project database provisioning is not configured");
    }
    return {
      projectId: projectId.toLowerCase(),
      clusterId: this.configuredClusterId,
      ...projectDatabaseNames(projectId),
    };
  }

  async provision(
    reference: ProjectDatabaseReference,
    hooks: {
      beforeProvision?: () => Promise<void>;
      afterProviderProjectCreated?: (reference: ProjectDatabaseReference) => Promise<void>;
      afterProvision?: (database: ProvisionedProjectDatabase) => Promise<void>;
    } = {},
  ): Promise<ProvisionedProjectDatabase> {
    const password = randomBytes(32).toString("base64url");
    return this.withProjectLock(reference, async (client) => {
      await hooks.beforeProvision?.();
      await this.ensureDatabase(client, reference);
      await this.ensureRuntimeRole(client, reference, password);
      await this.applyDatabaseGrants(client, reference);
      await this.configurePublicSchema(reference);
      const provisioned = { ...reference, runtimePassword: password };
      await hooks.afterProvision?.(provisioned);
      return provisioned;
    });
  }

  async rotateCredentials(
    reference: ProjectDatabaseReference,
    afterRotation?: (database: ProvisionedProjectDatabase) => Promise<void>,
  ): Promise<ProvisionedProjectDatabase> {
    const password = randomBytes(32).toString("base64url");
    return this.withProjectLock(reference, async (client) => {
      await this.assertDatabaseOwnedByProvisioner(client, reference);
      await this.ensureRuntimeRole(client, reference, password);
      const rotated = { ...reference, runtimePassword: password };
      await afterRotation?.(rotated);
      return rotated;
    });
  }

  async destroy(reference: ProjectDatabaseReference): Promise<void> {
    await this.withProjectLock(reference, async (client) => {
      const database = await client.query<{ exists: boolean }>(
        "SELECT EXISTS (SELECT 1 FROM pg_database WHERE datname = $1) AS exists",
        [reference.databaseName],
      );
      if (database.rows[0]?.exists) {
        await this.assertDatabaseOwnedByProvisioner(client, reference);
        const databaseName = quoteIdentifier(reference.databaseName);
        await client.query(
          `ALTER DATABASE ${databaseName} WITH ALLOW_CONNECTIONS false`,
        );
        try {
          await client.query(
            `SELECT pg_terminate_backend(pid)
             FROM pg_stat_activity
             WHERE datname = $1 AND pid <> pg_backend_pid()`,
            [reference.databaseName],
          );
          await client.query(`DROP DATABASE ${databaseName}`);
        } catch (error) {
          await client
            .query(`ALTER DATABASE ${databaseName} WITH ALLOW_CONNECTIONS true`)
            .catch(() => undefined);
          throw error;
        }
      }
      const roleResult = await client.query<{ comment: string | null }>(
        `SELECT shobj_description(oid, 'pg_authid') AS comment
         FROM pg_roles
         WHERE rolname = $1`,
        [reference.runtimeRoleName],
      );
      if (
        roleResult.rows[0] &&
        roleResult.rows[0].comment !==
          `dsk-managed-project:${reference.projectId.toLowerCase()}`
      ) {
        throw new Error("Refusing to drop an unmanaged project runtime role");
      }
      await client.query(
        `DROP ROLE IF EXISTS ${quoteIdentifier(reference.runtimeRoleName)}`,
      );
    });
  }

  createRuntimeConnectionString(
    reference: ProjectDatabaseReference,
    password: string,
  ): string {
    if (!password || reference.clusterId !== this.configuredClusterId) {
      throw new Error("Project database credential does not match this cluster");
    }
    const expectedNames = projectDatabaseNames(reference.projectId);
    if (
      reference.databaseName !== expectedNames.databaseName ||
      reference.runtimeRoleName !== expectedNames.runtimeRoleName
    ) {
      throw new Error("Project database resource names do not match its id");
    }
    return this.runtimeConnectionString(reference, password);
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.shutdownStarted) return;
    this.shutdownStarted = true;
    await this.pool?.end();
  }

  private requirePool(): Pool {
    if (!this.pool || !this.adminDatabaseUrl || !this.configuredClusterId) {
      throw new Error("Project database provisioning is not configured");
    }
    return this.pool;
  }

  private async withProjectLock<T>(
    reference: ProjectDatabaseReference,
    operation: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    const pool = this.requirePool();
    if (reference.clusterId !== this.configuredClusterId) {
      throw new Error("Project database belongs to a different cluster");
    }
    const expectedNames = projectDatabaseNames(reference.projectId);
    if (
      reference.databaseName !== expectedNames.databaseName ||
      reference.runtimeRoleName !== expectedNames.runtimeRoleName
    ) {
      throw new Error("Project database resource names do not match its id");
    }

    const client = await pool.connect();
    let lockAcquired = false;
    let releaseError: Error | undefined;
    const lockKey = `dsk-project-database:${reference.clusterId}:${reference.projectId}`;
    try {
      const lockResult = await client.query<{ locked: boolean }>(
        "SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS locked",
        [lockKey],
      );
      lockAcquired = lockResult.rows[0]?.locked === true;
      if (!lockAcquired) {
        throw new ProjectDatabaseProvisioningInProgressError();
      }
      return await operation(client);
    } finally {
      if (lockAcquired) {
        try {
          await client.query(
            "SELECT pg_advisory_unlock(hashtextextended($1, 0))",
            [lockKey],
          );
        } catch (error) {
          releaseError =
            error instanceof Error
              ? error
              : new Error("Could not release project provisioning lock");
        }
      }
      client.release(releaseError);
    }
  }

  private async ensureRuntimeRole(
    client: PoolClient,
    reference: ProjectDatabaseReference,
    password: string,
  ): Promise<void> {
    const runtimeRoleName = reference.runtimeRoleName;
    const roleMarker = `dsk-managed-project:${reference.projectId.toLowerCase()}`;
    const result = await client.query<{
      can_login: boolean;
      is_superuser: boolean;
      can_create_database: boolean;
      can_create_role: boolean;
      can_replicate: boolean;
      bypasses_rls: boolean;
      inherits: boolean;
      connection_limit: number;
      comment: string | null;
      has_membership: boolean;
      has_external_members: boolean;
    }>(
      `SELECT r.rolcanlogin AS can_login,
              r.rolsuper AS is_superuser,
              r.rolcreatedb AS can_create_database,
              r.rolcreaterole AS can_create_role,
              r.rolreplication AS can_replicate,
              r.rolbypassrls AS bypasses_rls,
              r.rolinherit AS inherits,
              r.rolconnlimit AS connection_limit,
              shobj_description(r.oid, 'pg_authid') AS comment,
              EXISTS (
                SELECT 1 FROM pg_auth_members AS memberships
                WHERE memberships.member = r.oid
              ) AS has_membership,
              EXISTS (
                SELECT 1 FROM pg_auth_members AS memberships
                WHERE memberships.roleid = r.oid
                  AND memberships.member <> (
                    SELECT provisioner_role.oid FROM pg_roles AS provisioner_role
                    WHERE provisioner_role.rolname = current_user
                  )
              ) AS has_external_members
       FROM pg_roles AS r
       WHERE r.rolname = $1`,
      [runtimeRoleName],
    );
    const role = result.rows[0];
    const roleIdentifier = quoteIdentifier(runtimeRoleName);
    const roleOptions = `WITH LOGIN PASSWORD ${quoteLiteral(password)}
       NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT
       NOREPLICATION NOBYPASSRLS CONNECTION LIMIT ${CONNECTION_LIMIT}`;

    if (!role) {
      await client.query(`CREATE ROLE ${roleIdentifier} ${roleOptions}`);
      try {
        await client.query(
          `COMMENT ON ROLE ${roleIdentifier} IS ${quoteLiteral(roleMarker)}`,
        );
      } catch (error) {
        await client
          .query(`DROP ROLE IF EXISTS ${roleIdentifier}`)
          .catch(() => undefined);
        throw error;
      }
      return;
    }

    if (
      role.comment !== roleMarker ||
      !role.can_login ||
      role.is_superuser ||
      role.can_create_database ||
      role.can_create_role ||
      role.can_replicate ||
      role.bypasses_rls ||
      role.inherits ||
      role.connection_limit !== CONNECTION_LIMIT ||
      role.has_membership ||
      role.has_external_members
    ) {
      throw new Error(
        "Existing project runtime role is not a managed least-privilege role",
      );
    }

    // The role's least-privilege attributes were validated above. PostgreSQL
    // requires extra privileges to alter REPLICATION or BYPASSRLS, so rotation
    // must update only the credential.
    await client.query(
      `ALTER ROLE ${roleIdentifier} WITH PASSWORD ${quoteLiteral(password)}`,
    );
  }

  private async ensureDatabase(
    client: PoolClient,
    reference: ProjectDatabaseReference,
  ): Promise<void> {
    const marker = `dsk-managed-project:${reference.projectId.toLowerCase()}`;
    const existingDatabase = await client.query<{
      owner_name: string;
      provisioner_name: string;
      comment: string | null;
    }>(
      `SELECT pg_get_userbyid(db.datdba) AS owner_name,
              current_user AS provisioner_name,
              shobj_description(db.oid, 'pg_database') AS comment
       FROM pg_database AS db
       WHERE db.datname = $1`,
      [reference.databaseName],
    );

    if (existingDatabase.rows[0]) {
      const database = existingDatabase.rows[0];
      if (
        database.owner_name !== database.provisioner_name ||
        database.comment !== marker
      ) {
        throw new Error(
          "Existing project database is not owned and managed by the configured provisioner",
        );
      }
      return;
    }

    const databaseName = quoteIdentifier(reference.databaseName);
    await client.query(
      `CREATE DATABASE ${databaseName} TEMPLATE template0 ENCODING 'UTF8'`,
    );
    try {
      await client.query(
        `COMMENT ON DATABASE ${databaseName} IS ${quoteLiteral(marker)}`,
      );
    } catch (error) {
      await client
        .query(`DROP DATABASE ${databaseName}`)
        .catch(() => undefined);
      throw error;
    }
  }

  private async assertDatabaseOwnedByProvisioner(
    client: PoolClient,
    reference: ProjectDatabaseReference,
  ): Promise<void> {
    const result = await client.query<{
      owner_name: string;
      provisioner_name: string;
      comment: string | null;
    }>(
      `SELECT pg_get_userbyid(db.datdba) AS owner_name,
              current_user AS provisioner_name,
              shobj_description(db.oid, 'pg_database') AS comment
       FROM pg_database AS db
       WHERE db.datname = $1`,
      [reference.databaseName],
    );
    const database = result.rows[0];
    if (
      !database ||
      database.owner_name !== database.provisioner_name ||
      database.comment !==
        `dsk-managed-project:${reference.projectId.toLowerCase()}`
    ) {
      throw new Error(
        "Project database is not owned and managed by the configured provisioner",
      );
    }
  }

  private async applyDatabaseGrants(
    client: PoolClient,
    reference: ProjectDatabaseReference,
  ): Promise<void> {
    const databaseName = quoteIdentifier(reference.databaseName);
    const runtimeRoleName = quoteIdentifier(reference.runtimeRoleName);
    await client.query(
      `REVOKE CONNECT, TEMPORARY ON DATABASE ${databaseName} FROM PUBLIC`,
    );
    await client.query(
      `GRANT CONNECT, TEMPORARY ON DATABASE ${databaseName}
       TO ${runtimeRoleName}`,
    );
    await client.query(
      `ALTER ROLE ${runtimeRoleName} IN DATABASE ${databaseName}
       SET search_path TO public`,
    );
  }

  private async configurePublicSchema(
    reference: ProjectDatabaseReference,
  ): Promise<void> {
    if (!this.adminDatabaseUrl) {
      throw new Error("Project database provisioning is not configured");
    }

    const connectionUrl = new URL(this.adminDatabaseUrl);
    connectionUrl.pathname = `/${reference.databaseName}`;
    connectionUrl.searchParams.set(
      "application_name",
      `dsk-provisioner-${reference.projectId.slice(0, 8)}`,
    );
    const client = new Client({
      connectionString: connectionUrl.toString(),
      connectionTimeoutMillis: 3_000,
      statement_timeout: 30_000,
    });

    await client.connect();
    try {
      await client.query("REVOKE ALL ON SCHEMA public FROM PUBLIC");
      await client.query(
        `GRANT USAGE, CREATE ON SCHEMA public
         TO ${quoteIdentifier(reference.runtimeRoleName)}`,
      );
    } finally {
      await client.end();
    }
  }

  private runtimeConnectionString(
    reference: ProjectDatabaseReference,
    password: string,
  ): string {
    if (!this.adminDatabaseUrl) {
      throw new Error("Project database provisioning is not configured");
    }
    const connectionUrl = new URL(this.adminDatabaseUrl);
    connectionUrl.username = reference.runtimeRoleName;
    connectionUrl.password = password;
    connectionUrl.pathname = `/${reference.databaseName}`;
    connectionUrl.searchParams.set(
      "application_name",
      `dsk-project-${reference.projectId.slice(0, 8)}`,
    );
    return connectionUrl.toString();
  }
}

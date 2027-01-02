import { randomBytes } from "node:crypto";
import { Injectable } from "@nestjs/common";
import { Client } from "pg";
import { NeonManagementApiClient } from "./neon-management-api.client";
import type {
  ProjectDatabaseReference,
  ProvisionedProjectDatabase,
} from "./project-database.types";

function quoteIdentifier(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

function quoteLiteral(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

function runtimeUri(ownerUri: string, roleName: string, password: string): string {
  const uri = new URL(ownerUri);
  uri.username = roleName;
  uri.password = password;
  return uri.toString();
}

const PROJECT_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function names(projectId: string) {
  if (!PROJECT_ID_PATTERN.test(projectId)) {
    throw new Error("A valid DSK project UUID is required");
  }
  const token = projectId.replaceAll("-", "").toLowerCase();
  return {
    databaseName: `dsk_${token}`,
    runtimeRoleName: `dsk_app_${token}`,
    ownerRoleName: `dsk_owner_${token}`,
  };
}

@Injectable()
export class NeonProjectProvisioner {
  constructor(private readonly neon: NeonManagementApiClient) {}

  get isConfigured(): boolean {
    return this.neon.isConfigured;
  }

  getReference(projectId: string): ProjectDatabaseReference {
    if (!this.isConfigured) {
      throw new Error("Neon project provisioning is not configured");
    }
    return {
      projectId: projectId.toLowerCase(),
      clusterId: "neon",
      provider: "neon",
      ...names(projectId),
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
    this.assertReference(reference);
    await hooks.beforeProvision?.();

    let allocatedReference = reference;
    const created = await this.neon.createProject(
      reference.projectId,
      reference.databaseName,
      reference.ownerRoleName!,
      async (providerProject) => {
        allocatedReference = {
          ...reference,
          neonProjectId: providerProject.projectId,
          neonBranchId: providerProject.branchId,
        };
        await hooks.afterProviderProjectCreated?.(allocatedReference);
      },
    );
    // Keep the adapter deterministic when a test double or alternate client
    // does not invoke the early-allocation callback.
    if (!allocatedReference.neonProjectId) {
      allocatedReference = {
        ...reference,
        neonProjectId: created.projectId,
        neonBranchId: created.branchId,
      };
      await hooks.afterProviderProjectCreated?.(allocatedReference);
    }
    let ownerUri: string;
    try {
      ownerUri = await this.neon.getConnectionUri({
        projectId: created.projectId,
        branchId: created.branchId,
        databaseName: reference.databaseName,
        roleName: reference.ownerRoleName!,
        pooled: false,
      });
    } catch (error) {
      await this.neon.deleteProject(created.projectId).catch(() => undefined);
      throw error;
    }
    const password = randomBytes(32).toString("base64url");
    const owner = new Client({
      connectionString: ownerUri,
      connectionTimeoutMillis: 5_000,
      statement_timeout: 30_000,
      application_name: `dsk-provisioner-${reference.projectId.slice(0, 8)}`,
    });
    try {
      await owner.connect();
      await owner.query(
        `CREATE ROLE ${quoteIdentifier(reference.runtimeRoleName)} WITH LOGIN PASSWORD ${quoteLiteral(password)} NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 20`,
      );
      await owner.query(
        `COMMENT ON ROLE ${quoteIdentifier(reference.runtimeRoleName)} IS 'dsk-managed-project:${reference.projectId}'`,
      );
      await owner.query(
        `REVOKE CONNECT, TEMPORARY ON DATABASE ${quoteIdentifier(reference.databaseName)} FROM PUBLIC`,
      );
      await owner.query(
        `GRANT CONNECT, TEMPORARY ON DATABASE ${quoteIdentifier(reference.databaseName)} TO ${quoteIdentifier(reference.runtimeRoleName)}`,
      );
      await owner.query("REVOKE ALL ON SCHEMA public FROM PUBLIC");
      await owner.query(
        `GRANT USAGE, CREATE ON SCHEMA public TO ${quoteIdentifier(reference.runtimeRoleName)}`,
      );
    } catch (error) {
      // The Neon project is known here, so failed role setup is compensated.
      await this.neon.deleteProject(created.projectId).catch(() => undefined);
      throw error;
    } finally {
      await owner.end().catch(() => undefined);
    }

    let pooledOwnerUri: string;
    try {
      pooledOwnerUri = await this.neon.getConnectionUri({
        projectId: created.projectId,
        branchId: created.branchId,
        databaseName: reference.databaseName,
        roleName: reference.ownerRoleName!,
        pooled: true,
      });
    } catch (error) {
      await this.neon.deleteProject(created.projectId).catch(() => undefined);
      throw error;
    }
    const provisioned: ProvisionedProjectDatabase = {
      ...allocatedReference,
      provider: "neon",
      runtimePassword: runtimeUri(pooledOwnerUri, reference.runtimeRoleName, password),
    };
    try {
      await hooks.afterProvision?.(provisioned);
    } catch (error) {
      // Metadata persistence is part of provisioning. If it fails, remove the
      // just-created provider project rather than leave an untracked resource.
      await this.neon.deleteProject(created.projectId).catch(() => undefined);
      throw error;
    }
    return provisioned;
  }

  async rotateCredentials(
    reference: ProjectDatabaseReference,
    afterRotation?: (database: ProvisionedProjectDatabase) => Promise<void>,
  ): Promise<ProvisionedProjectDatabase> {
    this.assertPersistedReference(reference);
    const password = randomBytes(32).toString("base64url");
    const ownerUri = await this.neon.getConnectionUri({
      projectId: reference.neonProjectId!,
      branchId: reference.neonBranchId!,
      databaseName: reference.databaseName,
      roleName: reference.ownerRoleName!,
      pooled: false,
    });
    const pooledOwnerUri = await this.neon.getConnectionUri({
      projectId: reference.neonProjectId!,
      branchId: reference.neonBranchId!,
      databaseName: reference.databaseName,
      roleName: reference.ownerRoleName!,
      pooled: true,
    });
    const owner = new Client({
      connectionString: ownerUri,
      connectionTimeoutMillis: 5_000,
      statement_timeout: 30_000,
    });
    try {
      await owner.connect();
      const role = await owner.query<{ comment: string | null }>(
        `SELECT shobj_description(oid, 'pg_authid') AS comment FROM pg_roles WHERE rolname = $1`,
        [reference.runtimeRoleName],
      );
      if (role.rows[0]?.comment !== `dsk-managed-project:${reference.projectId}`) {
        throw new Error("Refusing to rotate an unmanaged Neon runtime role");
      }
      await owner.query(
        `ALTER ROLE ${quoteIdentifier(reference.runtimeRoleName)} WITH PASSWORD ${quoteLiteral(password)}`,
      );
    } finally {
      await owner.end().catch(() => undefined);
    }

    const rotated: ProvisionedProjectDatabase = {
      ...reference,
      runtimePassword: runtimeUri(
        pooledOwnerUri,
        reference.runtimeRoleName,
        password,
      ),
    };
    await afterRotation?.(rotated);
    return rotated;
  }

  async destroy(reference: ProjectDatabaseReference): Promise<void> {
    this.assertPersistedReference(reference);
    const project = await this.neon.getProject(reference.neonProjectId!);
    if (project.not_found === true) return;
    const metadata = project as { project?: { id?: unknown; name?: unknown } };
    if (
      metadata.project?.id !== reference.neonProjectId ||
      metadata.project?.name !== `dsk-${reference.projectId}`
    ) {
      throw new Error("Refusing to delete a Neon project not owned by DSK");
    }
    await this.neon.deleteProject(reference.neonProjectId!);
  }

  createRuntimeConnectionString(
    reference: ProjectDatabaseReference,
    encryptedCredentialValue: string,
  ): string {
    this.assertPersistedReference(reference);
    if (!encryptedCredentialValue.startsWith("postgresql://")) {
      throw new Error("The encrypted Neon runtime URI is invalid");
    }
    return encryptedCredentialValue;
  }

  private assertReference(reference: ProjectDatabaseReference): void {
    const expected = names(reference.projectId);
    if (
      reference.provider !== "neon" ||
      reference.clusterId !== "neon" ||
      reference.databaseName !== expected.databaseName ||
      reference.runtimeRoleName !== expected.runtimeRoleName ||
      reference.ownerRoleName !== expected.ownerRoleName
    ) {
      throw new Error("Neon project resource reference is invalid");
    }
  }

  private assertPersistedReference(reference: ProjectDatabaseReference): void {
    this.assertReference(reference);
    if (
      !reference.neonProjectId ||
      !/^[a-z0-9-]{8,64}$/.test(reference.neonProjectId) ||
      !reference.neonBranchId ||
      !/^[a-z0-9-]{8,64}$/.test(reference.neonBranchId)
    ) {
      throw new Error("Persisted Neon project identifiers are missing or invalid");
    }
  }
}

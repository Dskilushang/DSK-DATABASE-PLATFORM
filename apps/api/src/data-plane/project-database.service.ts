import {
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  Inject,
} from "@nestjs/common";
import { PoolClient } from "pg";
import { DatabaseService } from "../database/database.service";
import { PlatformLogsService } from "../platform-logs/platform-logs.service";
import type {
  OrganizationRole,
  ProjectRole,
  ProjectStatus,
} from "../organizations/organization.service";
import { NeonManagementApiError } from "./neon-management-api.client";
import { PROJECT_DATABASE_PROVISIONER } from "./project-database.types";
import type { ProjectDatabaseProvisioner } from "./project-database.types";
import { ProjectDatabaseCredentialVault } from "./project-database-credential-vault";
import {
  ProjectDatabaseProvisioningInProgressError,
  ProjectDatabaseReference,
  ProjectDatabaseStatus,
  type ProvisionedProjectDatabase,
} from "./project-database.types";

interface ProjectAccessRow {
  project_status: ProjectStatus;
  organization_role: OrganizationRole;
  project_role: ProjectRole | null;
}

interface ProjectDatabaseRow extends ProjectDatabaseReference {
  status: ProjectDatabaseStatus;
}

export interface ProjectDatabaseCredentials {
  projectId: string;
  databaseName: string;
  status: "active";
  gateway: "ready" | "not_configured";
}

export interface ProjectDatabaseStatusSummary {
  projectId: string;
  projectStatus: ProjectStatus;
  databaseStatus: ProjectDatabaseStatus | null;
  gateway: "ready" | "not_configured" | "unavailable";
}

@Injectable()
export class ProjectDatabaseService {
  private readonly logger = new Logger(ProjectDatabaseService.name);

  constructor(
    private readonly database: DatabaseService,
    @Inject(PROJECT_DATABASE_PROVISIONER)
    private readonly provisioner: ProjectDatabaseProvisioner,
    private readonly credentialVault: ProjectDatabaseCredentialVault,
    private readonly platformLogs: PlatformLogsService,
  ) {}

  private async recordDatabaseEvent(
    actorId: string,
    organizationId: string,
    projectId: string,
    event: string,
    category: "operational" | "audit",
    statusCode: number,
    error?: unknown,
    durationMs = 0,
  ): Promise<void> {
    const errorCode = error instanceof NeonManagementApiError
      ? (error.providerCode ?? `NEON_HTTP_${error.statusCode}`).slice(0, 80)
      : error instanceof HttpException
        ? `HTTP_${error.getStatus()}`
        : error instanceof Error
          ? error.name.slice(0, 80)
          : error ? "UnknownError" : null;
    try {
      await this.platformLogs.record({
        actorId, organizationId, projectId,
        level: statusCode >= 500 ? "error" : statusCode >= 400 ? "warning" : "info",
        category, event, method: "POST",
        route: "/v1/organizations/:organizationId/projects/:projectId/database",
        statusCode, durationMs: Math.max(0, Math.trunc(durationMs)), errorCode,
      });
    } catch {
      this.logger.warn("Persistent database operation log write failed");
    }
  }

  async getProjectDatabaseStatus(
    userId: string,
    organizationId: string,
    projectId: string,
  ): Promise<ProjectDatabaseStatusSummary> {
    return this.database.transaction(async (client) => {
      const result = await client.query<{
        project_status: ProjectStatus;
        organization_role: OrganizationRole;
        project_role: ProjectRole | null;
        database_status: ProjectDatabaseStatus | null;
        has_encrypted_credential: boolean;
      }>(
        `SELECT p.status AS project_status,
                om.role AS organization_role,
                pm.role AS project_role,
                d.status AS database_status,
                d.credential_ciphertext IS NOT NULL AS has_encrypted_credential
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
         WHERE p.organization_id = $1 AND p.id = $2`,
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

      return {
        projectId,
        projectStatus: row.project_status,
        databaseStatus: row.database_status,
        gateway: !this.provisioner.isConfigured || !this.credentialVault.isConfigured
          ? "not_configured"
          : row.database_status === "active" && row.has_encrypted_credential
            ? "ready"
            : "unavailable",
      };
    });
  }

  async provisionProjectDatabase(
    userId: string,
    organizationId: string,
    projectId: string,
  ): Promise<ProjectDatabaseCredentials> {
    if (!this.provisioner.isConfigured) {
      throw new ServiceUnavailableException(
        "Data-plane PostgreSQL provisioning is not configured",
      );
    }
    if (!this.credentialVault.isConfigured) {
      throw new ServiceUnavailableException(
        "Project database provisioning requires DATA_PLANE_CREDENTIALS_KEY so runtime credentials can remain server-side",
      );
    }
    const reference = this.provisioner.getReference(projectId);
    await this.reserveProvisioning(userId, organizationId, reference);
    const operationStartedAt = Date.now();
    await this.recordDatabaseEvent(userId, organizationId, projectId,
      "database.provisioning.started", "operational", 202);

    try {
      const provisioned = await this.provisioner.provision(reference, {
        beforeProvision: () =>
          this.assertProvisioningReservation(userId, organizationId, reference),
        afterProviderProjectCreated: (providerReference) =>
          this.markProviderProjectAllocated(providerReference),
        afterProvision: (database) =>
          this.markProjectDatabaseActive(database, database.runtimePassword),
      });
      await this.recordDatabaseEvent(userId, organizationId, projectId,
        "database.provisioning.completed", "operational", 200, undefined, Date.now() - operationStartedAt);
      await this.recordDatabaseEvent(userId, organizationId, projectId,
        "audit.database.provisioned", "audit", 200);
      return this.credentialsResponse(provisioned);
    } catch (error) {
      const failureStatus = error instanceof HttpException ? error.getStatus() : 503;
      await this.recordDatabaseEvent(userId, organizationId, projectId,
        "database.provisioning.failed", "operational", failureStatus, error, Date.now() - operationStartedAt);
      await this.recordDatabaseEvent(userId, organizationId, projectId,
        "audit.database.provision_failed", "audit", failureStatus, error);
      if (error instanceof ProjectDatabaseProvisioningInProgressError) {
        throw new ConflictException(
          "Project database provisioning is already in progress",
        );
      }

      await this.markProjectDatabaseFailed(projectId).catch(() => undefined);
      if (error instanceof HttpException) throw error;
      this.logger.error(
        `Project database provisioning failed for project ${projectId}`,
      );
      throw new ServiceUnavailableException(
        "The project database could not be provisioned",
        { cause: error },
      );
    }
  }

  async deleteProjectDatabase(
    userId: string,
    organizationId: string,
    projectId: string,
  ): Promise<{ projectId: string; deleted: true; projectStatus: "pending" }> {
    if (!this.provisioner.isConfigured) {
      throw new ServiceUnavailableException(
        "Data-plane PostgreSQL provisioning is not configured",
      );
    }
    const reference = await this.getStoredReference(projectId);
    await this.reserveDatabaseDeletion(
      userId,
      organizationId,
      reference,
    );
    const operationStartedAt = Date.now();
    await this.recordDatabaseEvent(userId, organizationId, projectId,
      "database.deletion.started", "operational", 202);

    try {
      await this.provisioner.destroy(reference);
    } catch (error) {
      await this.markDatabaseDeletionFailed(reference).catch(() => undefined);
      this.logger.error(
        `Project database deletion failed for project ${projectId}`,
      );
      await this.recordDatabaseEvent(userId, organizationId, projectId,
        "database.deletion.failed", "operational", 503, error, Date.now() - operationStartedAt);
      await this.recordDatabaseEvent(userId, organizationId, projectId,
        "audit.database.deletion_failed", "audit", 503, error);
      throw new ServiceUnavailableException(
        "The project database could not be deleted and remains blocked from gateway access",
        { cause: error },
      );
    }

    try {
      await this.database.transaction(async (client) => {
        const databaseResult = await client.query(
          `DELETE FROM public.dsk_project_databases
           WHERE project_id = $1 AND cluster_id = $2
             AND database_name = $3 AND runtime_role_name = $4
             AND status = 'deleting'`,
          [
            reference.projectId,
            reference.clusterId,
            reference.databaseName,
            reference.runtimeRoleName,
          ],
        );
        if (databaseResult.rowCount !== 1) {
          throw new Error(
            "Project database metadata changed during deletion",
          );
        }

        const projectResult = await client.query(
          `UPDATE public.dsk_projects
           SET status = 'pending'
           WHERE id = $1 AND organization_id = $2 AND status = 'deleting'`,
          [reference.projectId, organizationId],
        );
        if (projectResult.rowCount !== 1) {
          throw new Error("Project metadata changed during database deletion");
        }
      });
    } catch (error) {
      this.logger.error(
        `Project database metadata cleanup failed for project ${projectId}`,
      );
      throw new ServiceUnavailableException(
        "PostgreSQL resources were removed, but project metadata cleanup failed; retry the deletion to reconcile it",
        { cause: error },
      );
    }

    await this.recordDatabaseEvent(userId, organizationId, projectId,
      "database.deletion.completed", "operational", 200, undefined, Date.now() - operationStartedAt);
    await this.recordDatabaseEvent(userId, organizationId, projectId,
      "audit.database.deleted", "audit", 200);
    return { projectId: reference.projectId, deleted: true, projectStatus: "pending" };
  }

  async rotateProjectDatabaseCredentials(
    userId: string,
    organizationId: string,
    projectId: string,
  ): Promise<ProjectDatabaseCredentials> {
    if (!this.provisioner.isConfigured) {
      throw new ServiceUnavailableException(
        "Data-plane PostgreSQL provisioning is not configured",
      );
    }
    if (!this.credentialVault.isConfigured) {
      throw new ServiceUnavailableException(
        "Credential rotation requires DATA_PLANE_CREDENTIALS_KEY so the new runtime credential can remain server-side",
      );
    }
    const reference = await this.getStoredReference(projectId);
    await this.reserveCredentialRotation(userId, organizationId, reference);
    const operationStartedAt = Date.now();
    await this.recordDatabaseEvent(userId, organizationId, projectId,
      "database.credentials_rotation.started", "operational", 202);

    let credentialPersistenceFailed = false;
    try {
      const provisioned = await this.provisioner.rotateCredentials(
        reference,
        async (database) => {
          try {
            await this.markCredentialRotationComplete(
              reference,
              database.runtimePassword,
            );
          } catch (error) {
            credentialPersistenceFailed = true;
            throw error;
          }
        },
      );
      await this.recordDatabaseEvent(userId, organizationId, projectId,
        "database.credentials_rotation.completed", "operational", 200, undefined, Date.now() - operationStartedAt);
      await this.recordDatabaseEvent(userId, organizationId, projectId,
        "audit.database.credentials_rotated", "audit", 200);
      return this.credentialsResponse(provisioned);
    } catch (error) {
      const failureStatus = error instanceof HttpException ? error.getStatus() : 503;
      await this.recordDatabaseEvent(userId, organizationId, projectId,
        "database.credentials_rotation.failed", "operational", failureStatus, error, Date.now() - operationStartedAt);
      await this.recordDatabaseEvent(userId, organizationId, projectId,
        "audit.database.credentials_rotation_failed", "audit", failureStatus, error);
      const recoverStatus = credentialPersistenceFailed
        ? this.markCredentialRotationFailed(reference)
        : this.resetCredentialRotation(reference);
      await recoverStatus.catch(() => undefined);
      if (error instanceof ProjectDatabaseProvisioningInProgressError) {
        throw new ConflictException(
          "Project database maintenance is already in progress",
        );
      }
      if (error instanceof HttpException) throw error;

      this.logger.error(
        `Project database credential rotation failed for project ${projectId}`,
      );
      throw new ServiceUnavailableException(
        "Project database credentials could not be rotated",
        { cause: error },
      );
    }
  }

  private async getStoredReference(projectId: string): Promise<ProjectDatabaseReference> {
    const stored = await this.database.transaction(async (client) => {
      const result = await client.query<{
        clusterId: string;
        databaseName: string;
        runtimeRoleName: string;
        provider: "postgres" | "neon";
        neonProjectId: string | null;
        neonBranchId: string | null;
        ownerRoleName: string | null;
      }>(
        `SELECT cluster_id AS "clusterId", database_name AS "databaseName",
                runtime_role_name AS "runtimeRoleName", provider,
                neon_project_id AS "neonProjectId",
                neon_branch_id AS "neonBranchId",
                owner_role_name AS "ownerRoleName"
         FROM public.dsk_project_databases WHERE project_id = $1`,
        [projectId],
      );
      return result.rows[0];
    });
    if (!stored) throw new NotFoundException("Project database not found");
    const configured = this.provisioner.getReference(projectId);
    if (
      configured.clusterId !== stored.clusterId ||
      (configured.provider ?? "postgres") !== stored.provider ||
      configured.databaseName !== stored.databaseName ||
      configured.runtimeRoleName !== stored.runtimeRoleName
    ) {
      throw new ServiceUnavailableException(
        "The configured database provider does not match the stored project resource",
      );
    }
    return {
      ...configured,
      ...(stored.provider === "neon"
        ? {
            provider: "neon" as const,
            ...(stored.neonProjectId ? { neonProjectId: stored.neonProjectId } : {}),
            ...(stored.neonBranchId ? { neonBranchId: stored.neonBranchId } : {}),
            ...(stored.ownerRoleName ? { ownerRoleName: stored.ownerRoleName } : {}),
          }
        : {}),
    };
  }

  private async reserveProvisioning(
    userId: string,
    organizationId: string,
    reference: ProjectDatabaseReference,
  ): Promise<void> {
    await this.database.transaction(async (client) => {
      const access = await this.requireProjectAdmin(
        client,
        userId,
        organizationId,
        reference.projectId,
        true,
      );
      if (
        !["pending", "provisioning", "failed"].includes(access.project_status)
      ) {
        throw new ConflictException(
          "This project cannot be provisioned in its current state",
        );
      }

      const existing = await client.query<ProjectDatabaseRow>(
        `SELECT project_id::text AS "projectId", cluster_id AS "clusterId",
                database_name AS "databaseName",
                runtime_role_name AS "runtimeRoleName", status
         FROM public.dsk_project_databases
         WHERE project_id = $1
         FOR UPDATE`,
        [reference.projectId],
      );
      const current = existing.rows[0];
      if (current?.status === "active") {
        throw new ConflictException(
          "This project already has a database; rotate its credentials instead",
        );
      }
      if (current?.status === "rotating" || current?.status === "deleting") {
        throw new ConflictException(
          "The project database is undergoing another operation",
        );
      }
      if (
        current &&
        (current.clusterId !== reference.clusterId ||
          current.databaseName !== reference.databaseName ||
          current.runtimeRoleName !== reference.runtimeRoleName)
      ) {
        throw new ConflictException(
          "The existing database resource does not match the configured cluster",
        );
      }

      if (current) {
        await client.query(
          `UPDATE public.dsk_project_databases
           SET status = 'provisioning', provider = $2,
               cluster_id = $3, database_name = $4, runtime_role_name = $5
           WHERE project_id = $1`,
          [reference.projectId, reference.provider ?? "postgres", reference.clusterId,
            reference.databaseName, reference.runtimeRoleName],
        );
      } else {
        await client.query(
          `INSERT INTO public.dsk_project_databases (
             project_id, cluster_id, database_name, runtime_role_name, provider, status
           ) VALUES ($1, $2, $3, $4, $5, 'provisioning')`,
          [
            reference.projectId,
            reference.clusterId,
            reference.databaseName,
            reference.runtimeRoleName,
            reference.provider ?? "postgres",
          ],
        );
      }
      await client.query(
        `UPDATE public.dsk_projects
         SET status = 'provisioning'
         WHERE id = $1 AND organization_id = $2`,
        [reference.projectId, organizationId],
      );
    });
  }

  private async reserveDatabaseDeletion(
    userId: string,
    organizationId: string,
    reference: ProjectDatabaseReference,
  ): Promise<void> {
    await this.database.transaction(async (client) => {
      const access = await this.requireProjectAdmin(
        client,
        userId,
        organizationId,
        reference.projectId,
        true,
      );
      if (access.project_status === "provisioning") {
        throw new ConflictException(
          "Wait for project database provisioning to finish before deleting it",
        );
      }

      const existing = await client.query<ProjectDatabaseRow>(
        `SELECT project_id::text AS "projectId", cluster_id AS "clusterId",
                database_name AS "databaseName",
                runtime_role_name AS "runtimeRoleName", status
         FROM public.dsk_project_databases
         WHERE project_id = $1
         FOR UPDATE`,
        [reference.projectId],
      );
      const current = existing.rows[0];
      this.assertReferenceMatches(current, reference);
      if (current.status === "provisioning" || current.status === "rotating") {
        throw new ConflictException(
          "Wait for the project database operation to finish before deleting it",
        );
      }

      await client.query(
        `UPDATE public.dsk_project_databases
         SET status = 'deleting'
         WHERE project_id = $1 AND cluster_id = $2
           AND status IN ('active', 'failed', 'deleting')`,
        [reference.projectId, reference.clusterId],
      );
      await client.query(
        `UPDATE public.dsk_projects
         SET status = 'deleting'
         WHERE id = $1 AND organization_id = $2
           AND status <> 'provisioning'`,
        [reference.projectId, organizationId],
      );
    });
  }

  private async markDatabaseDeletionFailed(
    reference: ProjectDatabaseReference,
  ): Promise<void> {
    await this.database.transaction(async (client) => {
      await client.query(
        `UPDATE public.dsk_project_databases
         SET status = 'failed'
         WHERE project_id = $1 AND cluster_id = $2
           AND status = 'deleting'`,
        [reference.projectId, reference.clusterId],
      );
      await client.query(
        `UPDATE public.dsk_projects
         SET status = 'failed'
         WHERE id = $1 AND status = 'deleting'`,
        [reference.projectId],
      );
    });
  }

  private async reserveCredentialRotation(
    userId: string,
    organizationId: string,
    reference: ProjectDatabaseReference,
  ): Promise<void> {
    await this.database.transaction(async (client) => {
      const access = await this.requireProjectAdmin(
        client,
        userId,
        organizationId,
        reference.projectId,
        true,
      );
      if (access.project_status !== "active") {
        throw new ConflictException(
          "Only an active project can have its database credentials rotated",
        );
      }
      const existing = await client.query<ProjectDatabaseRow>(
        `SELECT project_id::text AS "projectId", cluster_id AS "clusterId",
                database_name AS "databaseName",
                runtime_role_name AS "runtimeRoleName", status
         FROM public.dsk_project_databases
         WHERE project_id = $1
         FOR UPDATE`,
        [reference.projectId],
      );
      const current = existing.rows[0];
      this.assertReferenceMatches(current, reference);
      if (current.status !== "active" && current.status !== "failed") {
        throw new ConflictException(
          "Only an active or recoverable project database can have its credentials rotated",
        );
      }

      await client.query(
        `UPDATE public.dsk_project_databases
         SET status = 'rotating'
         WHERE project_id = $1 AND status IN ('active', 'failed')`,
        [reference.projectId],
      );
    });
  }

  private async assertProvisioningReservation(
    userId: string,
    organizationId: string,
    reference: ProjectDatabaseReference,
  ): Promise<void> {
    await this.database.transaction(async (client) => {
      const access = await this.requireProjectAdmin(
        client,
        userId,
        organizationId,
        reference.projectId,
        true,
      );
      if (access.project_status !== "provisioning") {
        throw new ConflictException(
          "The project left the provisioning state before its database was ready",
        );
      }
      const result = await client.query<ProjectDatabaseRow>(
        `SELECT project_id::text AS "projectId", cluster_id AS "clusterId",
                database_name AS "databaseName",
                runtime_role_name AS "runtimeRoleName", status
         FROM public.dsk_project_databases
         WHERE project_id = $1
         FOR UPDATE`,
        [reference.projectId],
      );
      const current = result.rows[0];
      this.assertReferenceMatches(current, reference);
      if (current.status !== "provisioning") {
        throw new ConflictException(
          "The project database is no longer waiting for provisioning",
        );
      }
    });
  }

  private async markProviderProjectAllocated(
    reference: ProjectDatabaseReference,
  ): Promise<void> {
    if (
      reference.provider !== "neon" ||
      !reference.neonProjectId ||
      !reference.neonBranchId ||
      !reference.ownerRoleName
    ) {
      throw new Error("Neon allocation metadata is incomplete");
    }
    await this.database.transaction(async (client) => {
      const result = await client.query(
        `UPDATE public.dsk_project_databases
         SET neon_project_id = $2,
             neon_branch_id = $3,
             owner_role_name = $4
         WHERE project_id = $1 AND provider = 'neon'
           AND status = 'provisioning' AND neon_project_id IS NULL`,
        [
          reference.projectId,
          reference.neonProjectId,
          reference.neonBranchId,
          reference.ownerRoleName,
        ],
      );
      if (result.rowCount !== 1) {
        throw new Error("Neon project allocation metadata could not be persisted");
      }
    });
  }

  private async markProjectDatabaseActive(
    reference: ProjectDatabaseReference,
    runtimePassword: string,
  ): Promise<void> {
    const encryptedCredential = this.credentialVault.isConfigured
      ? this.credentialVault.encrypt(reference.projectId, runtimePassword)
      : null;

    await this.database.transaction(async (client) => {
      const databaseResult = await client.query(
        `UPDATE public.dsk_project_databases
         SET status = 'active',
             provider = $5,
             neon_project_id = $6,
             neon_branch_id = $7,
             owner_role_name = $8,
             credential_ciphertext = $9,
             credential_nonce = $10,
             credential_auth_tag = $11,
             credential_key_version = $12,
             credential_encrypted_at = CASE WHEN $9::bytea IS NULL THEN NULL ELSE now() END
         WHERE project_id = $1 AND cluster_id = $2
           AND database_name = $3 AND runtime_role_name = $4
           AND status IN ('provisioning', 'rotating')`,
        [
          reference.projectId,
          reference.clusterId,
          reference.databaseName,
          reference.runtimeRoleName,
          reference.provider ?? "postgres",
          reference.neonProjectId ?? null,
          reference.neonBranchId ?? null,
          reference.ownerRoleName ?? null,
          encryptedCredential?.ciphertext ?? null,
          encryptedCredential?.nonce ?? null,
          encryptedCredential?.authenticationTag ?? null,
          encryptedCredential?.version ?? null,
        ],
      );
      if (databaseResult.rowCount !== 1) {
        throw new Error(
          "Project database metadata changed during provisioning",
        );
      }

      const projectResult = await client.query(
        `UPDATE public.dsk_projects
         SET status = 'active'
         WHERE id = $1 AND status = 'provisioning'`,
        [reference.projectId],
      );
      if (projectResult.rowCount !== 1) {
        throw new Error(
          "Project metadata changed during database provisioning",
        );
      }
    });
  }

  private async markCredentialRotationComplete(
    reference: ProjectDatabaseReference,
    runtimePassword: string,
  ): Promise<void> {
    const encryptedCredential = this.credentialVault.isConfigured
      ? this.credentialVault.encrypt(reference.projectId, runtimePassword)
      : null;

    await this.database.transaction(async (client) => {
      const databaseResult = await client.query(
        `UPDATE public.dsk_project_databases
         SET status = 'active',
             credential_ciphertext = $5,
             credential_nonce = $6,
             credential_auth_tag = $7,
             credential_key_version = $8,
             credential_encrypted_at = CASE WHEN $5::bytea IS NULL THEN NULL ELSE now() END
         WHERE project_id = $1 AND cluster_id = $2
           AND database_name = $3 AND runtime_role_name = $4
           AND status = 'rotating'`,
        [
          reference.projectId,
          reference.clusterId,
          reference.databaseName,
          reference.runtimeRoleName,
          encryptedCredential?.ciphertext ?? null,
          encryptedCredential?.nonce ?? null,
          encryptedCredential?.authenticationTag ?? null,
          encryptedCredential?.version ?? null,
        ],
      );
      if (databaseResult.rowCount !== 1) {
        throw new Error("Project database changed during credential rotation");
      }

      const project = await client.query(
        `SELECT 1 FROM public.dsk_projects
         WHERE id = $1 AND status = 'active'`,
        [reference.projectId],
      );
      if (project.rowCount !== 1) {
        throw new Error("Project is not active after credential rotation");
      }
    });
  }

  private async resetCredentialRotation(
    reference: ProjectDatabaseReference,
  ): Promise<void> {
    await this.database.transaction(async (client) => {
      await client.query(
        `UPDATE public.dsk_project_databases
         SET status = 'active'
         WHERE project_id = $1 AND cluster_id = $2
           AND status = 'rotating'`,
        [reference.projectId, reference.clusterId],
      );
    });
  }

  private async markCredentialRotationFailed(
    reference: ProjectDatabaseReference,
  ): Promise<void> {
    await this.database.transaction(async (client) => {
      await client.query(
        `UPDATE public.dsk_project_databases
         SET status = 'failed'
         WHERE project_id = $1 AND cluster_id = $2
           AND status = 'rotating'`,
        [reference.projectId, reference.clusterId],
      );
    });
  }

  private async markProjectDatabaseFailed(projectId: string): Promise<void> {
    await this.database.transaction(async (client) => {
      await client.query(
        `UPDATE public.dsk_project_databases
         SET status = 'failed'
         WHERE project_id = $1 AND status = 'provisioning'`,
        [projectId],
      );
      await client.query(
        `UPDATE public.dsk_projects
         SET status = 'failed'
         WHERE id = $1 AND status = 'provisioning'`,
        [projectId],
      );
    });
  }

  private async requireProjectAdmin(
    client: PoolClient,
    userId: string,
    organizationId: string,
    projectId: string,
    lockProject = false,
  ): Promise<ProjectAccessRow> {
    const result = await client.query<ProjectAccessRow>(
      `SELECT p.status AS project_status,
              om.role AS organization_role,
              pm.role AS project_role
       FROM public.dsk_projects AS p
       JOIN public.dsk_organization_members AS om
         ON om.organization_id = p.organization_id
       LEFT JOIN public.dsk_project_members AS pm
         ON pm.organization_id = p.organization_id
        AND pm.project_id = p.id
        AND pm.user_id = om.user_id
       WHERE p.organization_id = $1
         AND p.id = $2
         AND om.user_id = $3${lockProject ? " FOR UPDATE OF p" : ""}`,
      [organizationId, projectId, userId],
    );
    const project = result.rows[0];
    if (!project) {
      throw new NotFoundException("Project not found");
    }
    if (
      project.organization_role !== "owner" &&
      project.organization_role !== "admin" &&
      project.project_role !== "admin"
    ) {
      throw new ForbiddenException(
        "Project administrator access is required for database operations",
      );
    }
    return project;
  }

  private assertReferenceMatches(
    current: ProjectDatabaseRow | undefined,
    reference: ProjectDatabaseReference,
  ): asserts current is ProjectDatabaseRow {
    if (!current) {
      throw new NotFoundException("Project database not found");
    }
    if (
      current.clusterId !== reference.clusterId ||
      current.databaseName !== reference.databaseName ||
      current.runtimeRoleName !== reference.runtimeRoleName
    ) {
      throw new ConflictException(
        "The project database resource does not match the configured cluster",
      );
    }
  }

  private credentialsResponse(
    provisioned: ProvisionedProjectDatabase,
  ): ProjectDatabaseCredentials {
    return {
      projectId: provisioned.projectId,
      databaseName: provisioned.databaseName,
      status: "active",
      gateway: this.credentialVault.isConfigured ? "ready" : "not_configured",
    };
  }
}

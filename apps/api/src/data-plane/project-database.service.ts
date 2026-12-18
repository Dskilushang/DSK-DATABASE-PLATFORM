import {
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { PoolClient } from "pg";
import { DatabaseService } from "../database/database.service";
import type {
  OrganizationRole,
  ProjectRole,
  ProjectStatus,
} from "../organizations/organization.service";
import { PostgresProjectProvisioner } from "./postgres-project-provisioner";
import {
  ProjectDatabaseProvisioningInProgressError,
  ProjectDatabaseReference,
  ProjectDatabaseStatus,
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
  connectionString: string;
  notice: string;
}

const ONE_TIME_CREDENTIAL_NOTICE =
  "Store this connection string securely. DSK does not store the password; rotate it if lost.";

@Injectable()
export class ProjectDatabaseService {
  private readonly logger = new Logger(ProjectDatabaseService.name);

  constructor(
    private readonly database: DatabaseService,
    private readonly provisioner: PostgresProjectProvisioner,
  ) {}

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
    const reference = this.provisioner.getReference(projectId);
    await this.reserveProvisioning(userId, organizationId, reference);

    try {
      const provisioned = await this.provisioner.provision(reference, {
        beforeProvision: () =>
          this.assertProvisioningReservation(userId, organizationId, reference),
        afterProvision: () => this.markProjectDatabaseActive(reference),
      });
      return this.credentialsResponse(provisioned);
    } catch (error) {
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
    const reference = this.provisioner.getReference(projectId);
    await this.reserveCredentialRotation(userId, organizationId, reference);

    try {
      const provisioned = await this.provisioner.rotateCredentials(
        reference,
        () => this.markCredentialRotationComplete(reference),
      );
      return this.credentialsResponse(provisioned);
    } catch (error) {
      await this.resetCredentialRotation(reference).catch(() => undefined);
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
           SET status = 'provisioning'
           WHERE project_id = $1`,
          [reference.projectId],
        );
      } else {
        await client.query(
          `INSERT INTO public.dsk_project_databases (
             project_id, cluster_id, database_name, runtime_role_name, status
           ) VALUES ($1, $2, $3, $4, 'provisioning')`,
          [
            reference.projectId,
            reference.clusterId,
            reference.databaseName,
            reference.runtimeRoleName,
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
      if (current.status !== "active") {
        throw new ConflictException(
          "Only an active project database can have its credentials rotated",
        );
      }

      await client.query(
        `UPDATE public.dsk_project_databases
         SET status = 'rotating'
         WHERE project_id = $1 AND status = 'active'`,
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

  private async markProjectDatabaseActive(
    reference: ProjectDatabaseReference,
  ): Promise<void> {
    await this.database.transaction(async (client) => {
      const databaseResult = await client.query(
        `UPDATE public.dsk_project_databases
         SET status = 'active'
         WHERE project_id = $1 AND cluster_id = $2
           AND database_name = $3 AND runtime_role_name = $4
           AND status IN ('provisioning', 'rotating')`,
        [
          reference.projectId,
          reference.clusterId,
          reference.databaseName,
          reference.runtimeRoleName,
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
  ): Promise<void> {
    await this.database.transaction(async (client) => {
      const databaseResult = await client.query(
        `UPDATE public.dsk_project_databases
         SET status = 'active'
         WHERE project_id = $1 AND cluster_id = $2
           AND database_name = $3 AND runtime_role_name = $4
           AND status = 'rotating'`,
        [
          reference.projectId,
          reference.clusterId,
          reference.databaseName,
          reference.runtimeRoleName,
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

  private credentialsResponse(provisioned: {
    projectId: string;
    databaseName: string;
    connectionString: string;
  }): ProjectDatabaseCredentials {
    return {
      projectId: provisioned.projectId,
      databaseName: provisioned.databaseName,
      status: "active",
      connectionString: provisioned.connectionString,
      notice: ONE_TIME_CREDENTIAL_NOTICE,
    };
  }
}

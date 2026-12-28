import {
  ConflictException,
  ForbiddenException,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common";
import { PoolClient } from "pg";
import { DatabaseService } from "../database/database.service";
import { ProjectDatabaseReference } from "./project-database.types";
import { PostgresProjectProvisioner } from "./postgres-project-provisioner";
import { ProjectDatabaseService } from "./project-database.service";

const PROJECT_ID = "123e4567-e89b-42d3-a456-426614174000";
const ORGANIZATION_ID = "223e4567-e89b-42d3-a456-426614174000";
const USER_ID = "323e4567-e89b-42d3-a456-426614174000";
const REFERENCE: ProjectDatabaseReference = {
  projectId: PROJECT_ID,
  clusterId: "local-dev",
  databaseName: "dsk_123e4567e89b42d3a456426614174000",
  runtimeRoleName: "dsk_app_123e4567e89b42d3a456426614174000",
};

interface MutableDatabaseState {
  projectStatus: string;
  organizationRole: string;
  projectRole: string | null;
  resourceStatus: string | null;
  credentialStored: boolean;
  provider: "postgres" | "neon";
  neonProjectId: string | null;
  neonBranchId: string | null;
  ownerRoleName: string | null;
}

function createHarness(initial: Partial<MutableDatabaseState> = {}) {
  const state: MutableDatabaseState = {
    projectStatus: "pending",
    organizationRole: "owner",
    projectRole: null,
    resourceStatus: null,
    credentialStored: false,
    provider: "postgres",
    neonProjectId: null,
    neonBranchId: null,
    ownerRoleName: null,
    ...initial,
  };

  const query = jest.fn(async (sql: string) => {
    const statement = sql.replace(/\s+/g, " ").trim();

    if (statement.includes("has_encrypted_credential")) {
      return {
        rows: [
          {
            project_status: state.projectStatus,
            organization_role: state.organizationRole,
            project_role: state.projectRole,
            database_status: state.resourceStatus,
            has_encrypted_credential: state.credentialStored,
          },
        ],
        rowCount: 1,
      };
    }

    if (statement.includes('SELECT cluster_id AS "clusterId"') && statement.includes("FROM public.dsk_project_databases")) {
      return {
        rows: state.resourceStatus === null ? [] : [{
          clusterId: state.provider === "neon" ? "neon" : REFERENCE.clusterId,
          databaseName: REFERENCE.databaseName,
          runtimeRoleName: REFERENCE.runtimeRoleName,
          provider: state.provider,
          neonProjectId: state.neonProjectId,
          neonBranchId: state.neonBranchId,
          ownerRoleName: state.ownerRoleName,
        }],
        rowCount: state.resourceStatus === null ? 0 : 1,
      };
    }

    if (statement.includes("FROM public.dsk_projects AS p")) {
      return {
        rows: [
          {
            project_status: state.projectStatus,
            organization_role: state.organizationRole,
            project_role: state.projectRole,
          },
        ],
        rowCount: 1,
      };
    }

    if (
      statement.includes("FROM public.dsk_project_databases") &&
      statement.includes("FOR UPDATE")
    ) {
      return {
        rows:
          state.resourceStatus === null
            ? []
            : [
                {
                  projectId: PROJECT_ID,
                  clusterId: state.provider === "neon" ? "neon" : REFERENCE.clusterId,
                  databaseName: REFERENCE.databaseName,
                  runtimeRoleName: REFERENCE.runtimeRoleName,
                  status: state.resourceStatus,
                },
              ],
        rowCount: state.resourceStatus === null ? 0 : 1,
      };
    }

    if (statement.startsWith("INSERT INTO public.dsk_project_databases")) {
      state.resourceStatus = "provisioning";
      return { rows: [], rowCount: 1 };
    }

    if (statement.startsWith("UPDATE public.dsk_project_databases")) {
      const status = statement.match(/SET status = '([^']+)'/)?.[1];
      if (status) state.resourceStatus = status;
      if (statement.includes("SET neon_project_id = $2")) {
        state.provider = "neon";
        state.neonProjectId = "neon-project-12345678";
        state.neonBranchId = "br-main-123456";
        state.ownerRoleName = "dsk_owner_123e4567e89b42d3a456426614174000";
      }
      return { rows: [], rowCount: 1 };
    }

    if (statement.startsWith("DELETE FROM public.dsk_project_databases")) {
      const rowCount = state.resourceStatus === null ? 0 : 1;
      state.resourceStatus = null;
      return { rows: [], rowCount };
    }

    if (statement.startsWith("UPDATE public.dsk_projects")) {
      const status = statement.match(/SET status = '([^']+)'/)?.[1];
      if (status) state.projectStatus = status;
      return { rows: [], rowCount: 1 };
    }

    if (statement.includes("SELECT 1 FROM public.dsk_projects")) {
      return {
        rows: state.projectStatus === "active" ? [{ "?column?": 1 }] : [],
        rowCount: state.projectStatus === "active" ? 1 : 0,
      };
    }

    throw new Error(`Unexpected SQL in test harness: ${statement}`);
  });

  const client = { query } as unknown as PoolClient;
  const database = {
    transaction: jest.fn(
      async <T>(operation: (transactionClient: PoolClient) => Promise<T>) =>
        operation(client),
    ),
  } as unknown as DatabaseService;
  const provisionerMock = {
    isConfigured: true,
    getReference: jest.fn(() => REFERENCE),
    provision: jest.fn(),
    rotateCredentials: jest.fn(),
    destroy: jest.fn(),
  };
  const credentialVaultMock = {
    isConfigured: true,
    encrypt: jest.fn(() => ({
      version: 1,
      nonce: Buffer.alloc(12, 1),
      ciphertext: Buffer.from("encrypted"),
      authenticationTag: Buffer.alloc(16, 2),
    })),
  };
  const platformLogsMock = { record: jest.fn().mockResolvedValue(undefined) };
  const service = new ProjectDatabaseService(
    database,
    provisionerMock as unknown as PostgresProjectProvisioner,
    credentialVaultMock as never,
    platformLogsMock as never,
  );

  return { database, platformLogsMock, provisionerMock, credentialVaultMock, query, service, state };
}

describe("ProjectDatabaseService", () => {
  it("provisions an isolated database without returning runtime credentials", async () => {
    const { provisionerMock, service, state } = createHarness();
    provisionerMock.provision.mockImplementation(
      async (
        reference: ProjectDatabaseReference,
        hooks: {
          beforeProvision?: () => Promise<void>;
          afterProvision?: (database: {
            projectId: string;
            runtimePassword: string;
          }) => Promise<void>;
        },
      ) => {
        const database = { ...reference, runtimePassword: "one-time-secret" };
        await hooks.beforeProvision?.();
        await hooks.afterProvision?.(database);
        return database;
      },
    );

    await expect(
      service.provisionProjectDatabase(USER_ID, ORGANIZATION_ID, PROJECT_ID),
    ).resolves.toEqual({
      projectId: PROJECT_ID,
      databaseName: REFERENCE.databaseName,
      status: "active",
      gateway: "ready",
    });
    expect(state.resourceStatus).toBe("active");
    expect(state.projectStatus).toBe("active");
    expect(provisionerMock.provision).toHaveBeenCalledTimes(1);
  });

  it("persists Neon provider identifiers before activating the encrypted runtime URI", async () => {
    const { provisionerMock, service, query, state } = createHarness();
    const neonReference: ProjectDatabaseReference = {
      ...REFERENCE,
      clusterId: "neon",
      provider: "neon",
      ownerRoleName: "dsk_owner_123e4567e89b42d3a456426614174000",
    };
    provisionerMock.getReference.mockReturnValue(neonReference);
    state.provider = "neon";
    provisionerMock.provision.mockImplementation(
      async (
        reference: ProjectDatabaseReference,
        hooks: {
          beforeProvision?: () => Promise<void>;
          afterProviderProjectCreated?: (allocated: ProjectDatabaseReference) => Promise<void>;
          afterProvision?: (database: ProjectDatabaseReference & { runtimePassword: string }) => Promise<void>;
        },
      ) => {
        await hooks.beforeProvision?.();
        const allocated = {
          ...reference,
          neonProjectId: "neon-project-12345678",
          neonBranchId: "br-main-12345678",
        };
        await hooks.afterProviderProjectCreated?.(allocated);
        const provisioned = {
          ...allocated,
          runtimePassword: "postgresql://dsk_app:encrypted-runtime@ep-pooler.example.neon.tech/db",
        };
        await hooks.afterProvision?.(provisioned);
        return provisioned;
      },
    );

    await expect(
      service.provisionProjectDatabase(USER_ID, ORGANIZATION_ID, PROJECT_ID),
    ).resolves.toMatchObject({ status: "active", gateway: "ready" });

    expect(state.resourceStatus).toBe("active");
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("SET neon_project_id = $2"),
      [
        PROJECT_ID,
        "neon-project-12345678",
        "br-main-12345678",
        neonReference.ownerRoleName,
      ],
    );
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("credential_ciphertext = $9"),
      expect.arrayContaining([
        PROJECT_ID,
        "neon",
        neonReference.databaseName,
        neonReference.runtimeRoleName,
        "neon",
        "neon-project-12345678",
        "br-main-12345678",
        neonReference.ownerRoleName,
      ]),
    );
  });

  it("rejects database provisioning for a non-admin project member", async () => {
    const { provisionerMock, service } = createHarness({
      organizationRole: "member",
      projectRole: "viewer",
    });

    await expect(
      service.provisionProjectDatabase(USER_ID, ORGANIZATION_ID, PROJECT_ID),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(provisionerMock.provision).not.toHaveBeenCalled();
  });

  it("does not create a second database for a project that is already active", async () => {
    const { provisionerMock, service } = createHarness({
      projectStatus: "active",
      resourceStatus: "active",
    });

    await expect(
      service.provisionProjectDatabase(USER_ID, ORGANIZATION_ID, PROJECT_ID),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(provisionerMock.provision).not.toHaveBeenCalled();
  });

  it("marks failed provisioning attempts for a safe retry", async () => {
    const { provisionerMock, service, state } = createHarness();
    const loggerError = jest
      .spyOn(Logger.prototype, "error")
      .mockImplementation(() => undefined);
    provisionerMock.provision.mockRejectedValue(new Error("private DB error"));

    await expect(
      service.provisionProjectDatabase(USER_ID, ORGANIZATION_ID, PROJECT_ID),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(state.resourceStatus).toBe("failed");
    expect(state.projectStatus).toBe("failed");
    expect(loggerError).toHaveBeenCalledWith(
      `Project database provisioning failed for project ${PROJECT_ID}`,
    );
    loggerError.mockRestore();
  });

  it("returns safe project database status without names or credential material", async () => {
    const { service } = createHarness({
      projectStatus: "active",
      organizationRole: "owner",
      resourceStatus: "active",
      credentialStored: true,
    });

    await expect(
      service.getProjectDatabaseStatus(USER_ID, ORGANIZATION_ID, PROJECT_ID),
    ).resolves.toEqual({
      projectId: PROJECT_ID,
      projectStatus: "active",
      databaseStatus: "active",
      gateway: "ready",
    });
  });

  it("does not report a ready gateway when the data-plane cluster is unconfigured", async () => {
    const { provisionerMock, service } = createHarness({
      projectStatus: "active",
      resourceStatus: "active",
      credentialStored: true,
    });
    Object.defineProperty(provisionerMock, "isConfigured", { value: false });

    await expect(
      service.getProjectDatabaseStatus(USER_ID, ORGANIZATION_ID, PROJECT_ID),
    ).resolves.toMatchObject({ gateway: "not_configured" });
  });

  it("hides database status from organization members without a project grant", async () => {
    const { service } = createHarness({
      projectStatus: "active",
      organizationRole: "member",
      projectRole: null,
      resourceStatus: "active",
      credentialStored: true,
    });

    await expect(
      service.getProjectDatabaseStatus(USER_ID, ORGANIZATION_ID, PROJECT_ID),
    ).rejects.toMatchObject({ status: 404 });
  });

  it("rotates credentials only for an active project database", async () => {
    const { provisionerMock, service, state } = createHarness({
      projectStatus: "active",
      resourceStatus: "active",
    });
    provisionerMock.rotateCredentials.mockImplementation(
      async (
        reference: ProjectDatabaseReference,
        afterRotation?: (database: {
          projectId: string;
          runtimePassword: string;
        }) => Promise<void>,
      ) => {
        const database = { ...reference, runtimePassword: "rotated-secret" };
        await afterRotation?.(database);
        return database;
      },
    );

    await expect(
      service.rotateProjectDatabaseCredentials(
        USER_ID,
        ORGANIZATION_ID,
        PROJECT_ID,
      ),
    ).resolves.toEqual({
      projectId: PROJECT_ID,
      databaseName: REFERENCE.databaseName,
      status: "active",
      gateway: "ready",
    });
    expect(state.resourceStatus).toBe("active");
    expect(state.projectStatus).toBe("active");
    expect(provisionerMock.rotateCredentials).toHaveBeenCalledTimes(1);
  });

  it("destroys a project database and returns the project to a reprovisionable state", async () => {
    const { provisionerMock, service, state } = createHarness({
      projectStatus: "active",
      resourceStatus: "active",
      credentialStored: true,
    });

    await expect(
      service.deleteProjectDatabase(USER_ID, ORGANIZATION_ID, PROJECT_ID),
    ).resolves.toEqual({
      projectId: PROJECT_ID,
      deleted: true,
      projectStatus: "pending",
    });
    expect(provisionerMock.destroy).toHaveBeenCalledWith(REFERENCE);
    expect(state.resourceStatus).toBeNull();
    expect(state.projectStatus).toBe("pending");
  });

  it("does not delete a project database for a non-admin member", async () => {
    const { provisionerMock, service } = createHarness({
      projectStatus: "active",
      organizationRole: "member",
      projectRole: "viewer",
      resourceStatus: "active",
    });

    await expect(
      service.deleteProjectDatabase(USER_ID, ORGANIZATION_ID, PROJECT_ID),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(provisionerMock.destroy).not.toHaveBeenCalled();
  });

  it("marks failed resource cleanup as blocked and retryable", async () => {
    const { provisionerMock, service, state } = createHarness({
      projectStatus: "active",
      resourceStatus: "active",
    });
    const loggerError = jest
      .spyOn(Logger.prototype, "error")
      .mockImplementation(() => undefined);
    provisionerMock.destroy.mockRejectedValue(new Error("private PostgreSQL error"));

    await expect(
      service.deleteProjectDatabase(USER_ID, ORGANIZATION_ID, PROJECT_ID),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(state.resourceStatus).toBe("failed");
    expect(state.projectStatus).toBe("failed");
    expect(loggerError).toHaveBeenCalledWith(
      `Project database deletion failed for project ${PROJECT_ID}`,
    );
    loggerError.mockRestore();
  });

  it("requires the credential encryption key before provisioning", async () => {
    const { credentialVaultMock, database, provisionerMock, service } = createHarness();
    Object.defineProperty(credentialVaultMock, "isConfigured", {
      value: false,
    });

    await expect(
      service.provisionProjectDatabase(USER_ID, ORGANIZATION_ID, PROJECT_ID),
    ).rejects.toMatchObject({ status: 503 });
    expect(database.transaction).not.toHaveBeenCalled();
    expect(provisionerMock.provision).not.toHaveBeenCalled();
  });

  it("fails closed when project database provisioning is not configured", async () => {
    const { database, provisionerMock, service } = createHarness();
    Object.defineProperty(provisionerMock, "isConfigured", {
      value: false,
    });

    await expect(
      service.provisionProjectDatabase(USER_ID, ORGANIZATION_ID, PROJECT_ID),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(database.transaction).not.toHaveBeenCalled();
  });
});

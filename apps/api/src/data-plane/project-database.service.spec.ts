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
}

function createHarness(initial: Partial<MutableDatabaseState> = {}) {
  const state: MutableDatabaseState = {
    projectStatus: "pending",
    organizationRole: "owner",
    projectRole: null,
    resourceStatus: null,
    ...initial,
  };

  const query = jest.fn(async (sql: string) => {
    const statement = sql.replace(/\s+/g, " ").trim();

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
                  clusterId: REFERENCE.clusterId,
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
      return { rows: [], rowCount: 1 };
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
  };
  const service = new ProjectDatabaseService(
    database,
    provisionerMock as unknown as PostgresProjectProvisioner,
  );

  return { database, provisionerMock, query, service, state };
}

describe("ProjectDatabaseService", () => {
  it("returns a one-time connection string after provisioning an isolated database", async () => {
    const { provisionerMock, service, state } = createHarness();
    provisionerMock.provision.mockImplementation(
      async (
        reference: ProjectDatabaseReference,
        hooks: {
          beforeProvision?: () => Promise<void>;
          afterProvision?: () => Promise<void>;
        },
      ) => {
        await hooks.beforeProvision?.();
        await hooks.afterProvision?.();
        return {
          ...reference,
          connectionString:
            "postgresql://dsk_app:one-time-secret@localhost/dsk_project",
        };
      },
    );

    await expect(
      service.provisionProjectDatabase(USER_ID, ORGANIZATION_ID, PROJECT_ID),
    ).resolves.toEqual({
      projectId: PROJECT_ID,
      databaseName: REFERENCE.databaseName,
      status: "active",
      connectionString:
        "postgresql://dsk_app:one-time-secret@localhost/dsk_project",
      notice:
        "Store this connection string securely. DSK does not store the password; rotate it if lost.",
    });
    expect(state.resourceStatus).toBe("active");
    expect(state.projectStatus).toBe("active");
    expect(provisionerMock.provision).toHaveBeenCalledTimes(1);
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

  it("rotates credentials only for an active project database", async () => {
    const { provisionerMock, service, state } = createHarness({
      projectStatus: "active",
      resourceStatus: "active",
    });
    provisionerMock.rotateCredentials.mockImplementation(
      async (
        reference: ProjectDatabaseReference,
        afterRotation?: () => Promise<void>,
      ) => {
        await afterRotation?.();
        return {
          ...reference,
          connectionString:
            "postgresql://dsk_app:rotated-secret@localhost/dsk_project",
        };
      },
    );

    await expect(
      service.rotateProjectDatabaseCredentials(
        USER_ID,
        ORGANIZATION_ID,
        PROJECT_ID,
      ),
    ).resolves.toMatchObject({
      projectId: PROJECT_ID,
      status: "active",
      connectionString:
        "postgresql://dsk_app:rotated-secret@localhost/dsk_project",
    });
    expect(state.resourceStatus).toBe("active");
    expect(state.projectStatus).toBe("active");
    expect(provisionerMock.rotateCredentials).toHaveBeenCalledTimes(1);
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

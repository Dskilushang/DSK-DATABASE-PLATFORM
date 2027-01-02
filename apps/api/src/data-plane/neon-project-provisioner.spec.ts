import { Client } from "pg";
import { NeonManagementApiClient } from "./neon-management-api.client";
import { NeonProjectProvisioner } from "./neon-project-provisioner";

const PROJECT_ID = "123e4567-e89b-42d3-a456-426614174000";
const NEON_PROJECT_ID = "dskproj-12345678";
const NEON_BRANCH_ID = "mainbranch-123456";
const REFERENCE = {
  projectId: PROJECT_ID,
  clusterId: "neon",
  provider: "neon" as const,
  databaseName: "dsk_123e4567e89b42d3a456426614174000",
  runtimeRoleName: "dsk_app_123e4567e89b42d3a456426614174000",
  ownerRoleName: "dsk_owner_123e4567e89b42d3a456426614174000",
};

describe("NeonProjectProvisioner", () => {
  const neon = {
    isConfigured: true,
    createProject: jest.fn(),
    getConnectionUri: jest.fn(),
    getProject: jest.fn(),
    deleteProject: jest.fn(),
  };
  let provisioner: NeonProjectProvisioner;
  let connect: jest.SpyInstance;
  let query: jest.SpyInstance;
  let end: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    neon.deleteProject.mockResolvedValue(undefined);
    provisioner = new NeonProjectProvisioner(
      neon as unknown as NeonManagementApiClient,
    );
    connect = jest.spyOn(Client.prototype, "connect").mockImplementation(async () => undefined as never);
    query = jest.spyOn(Client.prototype, "query").mockResolvedValue({
      rows: [{ comment: `dsk-managed-project:${PROJECT_ID}` }],
      rowCount: 1,
    } as never);
    end = jest.spyOn(Client.prototype, "end").mockImplementation(async () => undefined as never);
  });

  afterEach(() => {
    connect.mockRestore();
    query.mockRestore();
    end.mockRestore();
  });

  it("creates an isolated Neon project and persists only its runtime URI through the hook", async () => {
    neon.createProject.mockResolvedValue({
      projectId: NEON_PROJECT_ID,
      branchId: NEON_BRANCH_ID,
      operationIds: ["operation-123456"],
    });
    neon.getConnectionUri
      .mockResolvedValueOnce("postgresql://owner:secret@ep.example.neon.tech/db")
      .mockResolvedValueOnce("postgresql://runtime:secret@ep-pooler.example.neon.tech/db");
    const afterProvision = jest.fn();

    const result = await provisioner.provision(REFERENCE, { afterProvision });

    expect(result.neonProjectId).toBe(NEON_PROJECT_ID);
    expect(result.neonBranchId).toBe(NEON_BRANCH_ID);
    expect(result.runtimePassword).toContain("ep-pooler");
    expect(afterProvision).toHaveBeenCalledWith(result);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("NOSUPERUSER NOCREATEDB NOCREATEROLE"),
    );
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("COMMENT ON ROLE"),
    );
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("REVOKE CONNECT, TEMPORARY ON DATABASE"),
    );
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("FROM PUBLIC"),
    );
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("GRANT CONNECT, TEMPORARY ON DATABASE"),
    );
    expect(result.runtimePassword).not.toContain("owner:secret");
  });

  it("compensates the Neon project if metadata persistence fails", async () => {
    neon.createProject.mockResolvedValue({
      projectId: NEON_PROJECT_ID,
      branchId: NEON_BRANCH_ID,
      operationIds: ["operation-123456"],
    });
    neon.getConnectionUri
      .mockResolvedValueOnce("postgresql://owner:secret@ep.example.neon.tech/db")
      .mockResolvedValueOnce("postgresql://runtime:secret@ep-pooler.example.neon.tech/db");
    await expect(
      provisioner.provision(REFERENCE, {
        afterProvision: async () => {
          throw new Error("metadata persistence failed");
        },
      }),
    ).rejects.toThrow("metadata persistence failed");
    expect(neon.deleteProject).toHaveBeenCalledWith(NEON_PROJECT_ID);
  });

  it("rotates only a DSK-managed runtime role and returns its new URI", async () => {
    const persisted = {
      ...REFERENCE,
      neonProjectId: NEON_PROJECT_ID,
      neonBranchId: NEON_BRANCH_ID,
    };
    neon.getConnectionUri
      .mockResolvedValueOnce("postgresql://owner:secret@ep.example.neon.tech/db")
      .mockResolvedValueOnce("postgresql://runtime:newsecret@ep-pooler.example.neon.tech/db");
    const result = await provisioner.rotateCredentials(persisted);
    expect(result.runtimePassword).toContain(REFERENCE.runtimeRoleName);
    expect(result.runtimePassword).not.toContain("owner:secret");
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("ALTER ROLE"),
    );
  });

  it("refuses to delete a Neon project whose provider identity does not match DSK metadata", async () => {
    neon.getProject.mockResolvedValue({
      project: { id: NEON_PROJECT_ID, name: "someone-elses-project" },
    });
    await expect(
      provisioner.destroy({
        ...REFERENCE,
        neonProjectId: NEON_PROJECT_ID,
        neonBranchId: NEON_BRANCH_ID,
      }),
    ).rejects.toThrow("Refusing to delete a Neon project not owned by DSK");
    expect(neon.deleteProject).not.toHaveBeenCalled();
  });
});

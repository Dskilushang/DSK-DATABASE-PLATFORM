import { ConfigService } from "@nestjs/config";
import { NeonManagementApiClient } from "./neon-management-api.client";

const CONFIG = {
  NEON_API_KEY: "napi_test-key-that-is-not-real",
  NEON_ORG_ID: "org-example-12345678",
  NEON_REGION_ID: "aws-eu-central-1",
};

function createClient(values: Record<string, string> = CONFIG) {
  return new NeonManagementApiClient({
    get: (key: string) => values[key],
  } as unknown as ConfigService);
}

function response(body: unknown, status = 200): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("NeonManagementApiClient", () => {
  afterEach(() => jest.restoreAllMocks());

  it("fails closed unless all Neon account settings are present", async () => {
    expect(createClient({ NEON_API_KEY: CONFIG.NEON_API_KEY }).isConfigured).toBe(false);
    await expect(createClient({ NEON_API_KEY: CONFIG.NEON_API_KEY }).getProject("project-12345678"))
      .rejects.toThrow("requires NEON_API_KEY, NEON_ORG_ID and NEON_REGION_ID");
  });

  it("creates one named PostgreSQL 17 project with bounded free-tier compute defaults", async () => {
    const fetchMock = jest.spyOn(global, "fetch")
      .mockResolvedValueOnce(response({
        project: { id: "neon-project-12345678" },
        branch: { id: "br-main-12345678" },
        operations: [{ id: "op-create-12345678" }],
        connection_uris: [{ connection_uri: "postgresql://must-not-be-returned" }],
      }))
      .mockResolvedValueOnce(response({
        operations: [{ id: "op-create-12345678", status: "finished" }],
      }));

    const result = await createClient().createProject(
      "123e4567-e89b-42d3-a456-426614174000",
      "dsk_123e4567e89b42d3a456426614174000",
      "dsk_owner_123e4567e89b42d3a456426614174000",
    );

    expect(result).toEqual({
      projectId: "neon-project-12345678",
      branchId: "br-main-12345678",
      operationIds: ["op-create-12345678"],
    });
    const createCall = fetchMock.mock.calls[0];
    if (!createCall) throw new Error("Expected a Neon create-project request");
    const [url, init] = createCall;
    expect(url).toBe("https://console.neon.tech/api/v2/projects");
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("Authorization")).toBe(
      `Bearer ${CONFIG.NEON_API_KEY}`,
    );
    const body = JSON.parse(String(init?.body));
    expect(body.project).not.toHaveProperty("default_endpoint_settings.suspend_timeout_seconds");
    expect(body.project).toMatchObject({
      org_id: CONFIG.NEON_ORG_ID,
      region_id: CONFIG.NEON_REGION_ID,
      pg_version: 17,
      store_passwords: true,
      default_endpoint_settings: {
        autoscaling_limit_min_cu: 0.25,
        autoscaling_limit_max_cu: 0.25,
      },
      branch: {
        name: "main",
        database_name: "dsk_123e4567e89b42d3a456426614174000",
        role_name: "dsk_owner_123e4567e89b42d3a456426614174000",
      },
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(result)).not.toContain("must-not-be-returned");
  });


  it("exposes the Neon project identity before waiting for asynchronous operations", async () => {
    const fetchMock = jest.spyOn(global, "fetch")
      .mockResolvedValueOnce(response({
        project: { id: "neon-project-12345678" },
        branch: { id: "br-main-12345678" },
        operations: [{ id: "op-create-12345678" }],
      }))
      .mockResolvedValueOnce(response({
        operations: [{ id: "op-create-12345678", status: "finished" }],
      }));
    const onCreated = jest.fn(async () => undefined);

    await createClient().createProject(
      "123e4567-e89b-42d3-a456-426614174000",
      "dsk_123e4567e89b42d3a456426614174000",
      "dsk_owner_123e4567e89b42d3a456426614174000",
      onCreated,
    );

    expect(onCreated).toHaveBeenCalledWith({
      projectId: "neon-project-12345678",
      branchId: "br-main-12345678",
      operationIds: ["op-create-12345678"],
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("compensates a Neon project when early metadata persistence fails", async () => {
    const fetchMock = jest.spyOn(global, "fetch")
      .mockResolvedValueOnce(response({
        project: { id: "neon-project-12345678" },
        branch: { id: "br-main-12345678" },
        operations: [{ id: "op-create-12345678" }],
      }))
      .mockResolvedValueOnce(response({}, 204));

    await expect(createClient().createProject(
      "123e4567-e89b-42d3-a456-426614174000",
      "dsk_123e4567e89b42d3a456426614174000",
      "dsk_owner_123e4567e89b42d3a456426614174000",
      async () => {
        throw new Error("metadata persistence failed");
      },
    )).rejects.toThrow("metadata persistence failed");

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]?.[1]?.method).toBe("DELETE");
  });

  it("waits for every returned Neon operation before declaring provisioning ready", async () => {
    const fetchMock = jest.spyOn(global, "fetch")
      .mockResolvedValueOnce(response({ operations: [
        { id: "op-create-12345678", status: "running" },
        { id: "op-compute-12345678", status: "finished" },
      ] }))
      .mockResolvedValueOnce(response({ operations: [
        { id: "op-create-12345678", status: "finished" },
        { id: "op-compute-12345678", status: "finished" },
      ] }));

    await expect(createClient().waitForOperations(
      "neon-project-12345678",
      ["op-create-12345678", "op-compute-12345678"],
      { timeoutMs: 1_000, pollIntervalMs: 0 },
    )).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("accepts skipped operations as successful terminal states", async () => {
    const fetchMock = jest.spyOn(global, "fetch").mockResolvedValue(response({
      operations: [{ id: "op-create-12345678", status: "skipped" }],
    }));
    await expect(createClient().waitForOperations(
      "neon-project-12345678",
      ["op-create-12345678"],
      { timeoutMs: 1_000, pollIntervalMs: 0 },
    )).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("fails closed when a Neon provisioning operation fails", async () => {
    jest.spyOn(global, "fetch").mockResolvedValue(response({
      operations: [{ id: "op-create-12345678", status: "failed" }],
    }));
    await expect(createClient().waitForOperations(
      "neon-project-12345678",
      ["op-create-12345678"],
      { timeoutMs: 1_000, pollIntervalMs: 0 },
    )).rejects.toThrow("A Neon project provisioning operation failed");
  });

  it("rejects an empty operation list instead of treating an untracked project as ready", async () => {
    const fetchMock = jest.spyOn(global, "fetch");
    await expect(createClient().waitForOperations("neon-project-12345678", []))
      .rejects.toThrow("Neon operation identifiers are invalid");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("requests a connection URI for the exact branch, database, role and pooling mode", async () => {
    const fetchMock = jest.spyOn(global, "fetch").mockResolvedValue(
      response({ uri: "postgresql://dsk_app:secret@ep.example.neon.tech/dsk_db?sslmode=require" }),
    );

    const uri = await createClient().getConnectionUri({
      projectId: "neon-project-12345678",
      branchId: "br-main-12345678",
      databaseName: "dsk_12345678901234567890123456789012",
      roleName: "dsk_app_12345678901234567890123456789012",
      pooled: true,
    });

    expect(uri).toContain("postgresql://dsk_app:");
    const connectionCall = fetchMock.mock.calls[0];
    if (!connectionCall) throw new Error("Expected a Neon connection URI request");
    const requestedUrl = new URL(String(connectionCall[0]));
    expect(requestedUrl.pathname).toBe(
      "/api/v2/projects/neon-project-12345678/connection_uri",
    );
    expect(requestedUrl.searchParams.get("branch_id")).toBe("br-main-12345678");
    expect(requestedUrl.searchParams.get("database_name")).toBe(
      "dsk_12345678901234567890123456789012",
    );
    expect(requestedUrl.searchParams.get("role_name")).toBe(
      "dsk_app_12345678901234567890123456789012",
    );
    expect(requestedUrl.searchParams.get("pooled")).toBe("true");
  });

  it("deletes only the explicitly supplied Neon project", async () => {
    const fetchMock = jest.spyOn(global, "fetch").mockResolvedValue(response({}, 204));

    await expect(createClient().deleteProject("neon-project-12345678")).resolves.toBeUndefined();

    const deleteCall = fetchMock.mock.calls[0];
    if (!deleteCall) throw new Error("Expected a Neon delete-project request");
    expect(deleteCall[0]).toBe(
      "https://console.neon.tech/api/v2/projects/neon-project-12345678",
    );
    expect(deleteCall[1]?.method).toBe("DELETE");
  });

  it("does not leak provider response bodies or secrets in API errors", async () => {
    jest.spyOn(global, "fetch").mockResolvedValue(
      response({ message: "private connection URI postgresql://owner:secret@host/db" }, 403),
    );

    await expect(createClient().getProject("neon-project-12345678")).rejects.toThrow(
      "Neon Management API request failed with HTTP 403",
    );
  });

  it("rejects unsafe resource identifiers before making provider requests", async () => {
    const fetchMock = jest.spyOn(global, "fetch");
    await expect(createClient().createProject("../other", "db", "owner")).rejects.toThrow(
      "resource identifiers are invalid",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

import { ConfigService } from "@nestjs/config";
import { NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import { Client } from "pg";
import { DatabaseService } from "../database/database.service";
import { PostgresProjectProvisioner } from "./postgres-project-provisioner";
import { ProjectDatabaseCredentialVault } from "./project-database-credential-vault";
import { ProjectDatabaseGatewayService } from "./project-database-gateway.service";

interface MockCursorResult {
  fields: Array<{ name: string; dataTypeID: number }>;
  command: string | null;
  rowCount: number | null;
  rows: Array<Record<string, unknown>>;
}

jest.mock("pg", () => ({ Client: jest.fn() }));
jest.mock("pg-cursor", () => {
  type MockListener = (...args: unknown[]) => void;
  return class CursorMock {
    private readonly listeners = new Map<string, Set<MockListener>>();
    text: string;
    values: unknown[];
    state: string;
    _result: MockCursorResult;
    readCalls: number[];
    mockRows: Array<Record<string, unknown>>;
    mockError: Error | null;
    mockCommand: string;
    mockRowCount: number;
    closed: boolean;

    on(event: string, listener: MockListener) {
      const listeners = this.listeners.get(event) ?? new Set<MockListener>();
      listeners.add(listener);
      this.listeners.set(event, listeners);
      return this;
    }
    once(event: string, listener: MockListener) {
      const wrapped: MockListener = (...args) => {
        this.removeListener(event, wrapped);
        listener(...args);
      };
      return this.on(event, wrapped);
    }
    removeListener(event: string, listener: MockListener) {
      this.listeners.get(event)?.delete(listener);
      return this;
    }
    emit(event: string, ...args: unknown[]) {
      for (const listener of [...(this.listeners.get(event) ?? [])]) {
        listener(...args);
      }
      return this.listeners.has(event);
    }
    constructor(text: string, values: unknown[] = []) {
      this.text = text;
      this.values = values;
      this.state = "initialized";
      this._result = { fields: [], command: null, rowCount: null, rows: [] };
      this.readCalls = [];
      this.mockRows = [];
      this.mockError = null;
      this.mockCommand = "SELECT";
      this.mockRowCount = 0;
      this.closed = false;
    }
    configure({ fields, rows, command, error }: {
      fields: Array<{ name: string; dataTypeID: number }>;
      rows: Array<Record<string, unknown>>;
      command: string;
      error?: Error | undefined;
    }) {
      this._result.fields = fields;
      this.mockRows = [...rows];
      this.mockCommand = command;
      this.mockRowCount = rows.length;
      this.mockError = error ?? null;
    }
    submit() {
      if (this.mockError) {
        this.state = "error";
        this.emit("error", this.mockError);
        return;
      }
      this.handleRowDescription({ fields: this._result.fields });
    }
    handleRowDescription(message: { fields: Array<{ name: string; dataTypeID: number }> }) {
      this._result.fields = message.fields;
      this.state = "idle";
    }
    _ifNoData() {
      this.state = "idle";
    }
    read(
      maxRows: number,
      callback: (error: Error | undefined, rows: Array<Record<string, unknown>>, result: MockCursorResult) => void,
    ) {
      this.readCalls.push(maxRows);
      if (this.mockError) {
        this.state = "error";
        callback(this.mockError, [], this._result);
        return;
      }
      const rows = this.mockRows.splice(0, maxRows);
      this._result.rows = rows;
      if (rows.length > 0) {
        this.state = "idle";
        callback(undefined, rows, this._result);
        return;
      }
      this.state = "done";
      this._result.command = this.mockCommand;
      this._result.rowCount = this.mockRowCount;
      this.emit("end");
      callback(undefined, [], this._result);
    }
    close(callback?: () => void) {
      this.closed = true;
      this.state = "done";
      const completion = Promise.resolve();
      if (callback) {
        completion.then(() => callback());
        return undefined;
      }
      return completion;
    }
  };
});

interface CursorMockView {
  text: string;
  values: unknown[];
  state: string;
  readCalls: number[];
  closed: boolean;
  configure(options: {
    fields: Array<{ name: string; dataTypeID: number }>;
    rows: Array<Record<string, unknown>>;
    command: string;
    error?: Error | undefined;
  }): void;
  submit(): void;
}

const PROJECT_ID = "123e4567-e89b-42d3-a456-426614174000";
const ORGANIZATION_ID = "223e4567-e89b-42d3-a456-426614174000";
const USER_ID = "323e4567-e89b-42d3-a456-426614174000";
const REFERENCE = {
  projectId: PROJECT_ID,
  clusterId: "local-dev",
  databaseName: "dsk_123e4567e89b42d3a456426614174000",
  runtimeRoleName: "dsk_app_123e4567e89b42d3a456426614174000",
};

function createHarness(options: {
  membership?: Record<string, unknown> | null;
  dailyLimit?: number;
  decryptFails?: boolean;
  queryFailsWith?: string;
  resultFieldCount?: number;
  resultRows?: Array<Record<string, unknown>>;
} = {}) {
  const membership = options.membership === undefined
    ? {
        project_status: "active",
        organization_role: "owner",
        project_role: "admin",
        database_status: "active",
        cluster_id: REFERENCE.clusterId,
        database_name: REFERENCE.databaseName,
        runtime_role_name: REFERENCE.runtimeRoleName,
        credential_ciphertext: Buffer.from("encrypted"),
        credential_nonce: Buffer.alloc(12, 1),
        credential_auth_tag: Buffer.alloc(16, 2),
        credential_key_version: 1,
      }
    : options.membership;

  let requestsUsed = 0;
  const controlPlaneQuery = jest.fn(async (sql: string) => {
    const statement = sql.replace(/\s+/g, " ").trim();
    if (statement.includes("FROM public.dsk_projects AS p")) {
      return {
        rows: membership ? [membership] : [],
        rowCount: membership ? 1 : 0,
      };
    }
    if (statement.startsWith("INSERT INTO public.dsk_project_query_usage")) {
      if (requestsUsed >= (options.dailyLimit ?? 10)) {
        return { rows: [], rowCount: 0 };
      }
      requestsUsed += 1;
      return {
        rows: [{ period_start: "2026-12-20", request_count: requestsUsed }],
        rowCount: 1,
      };
    }
    if (statement.startsWith("UPDATE public.dsk_project_query_usage")) {
      return { rows: [], rowCount: 1 };
    }
    throw new Error(`Unexpected control-plane SQL: ${statement}`);
  });

  const controlPlaneClient = { query: controlPlaneQuery };
  const database = {
    transaction: jest.fn(
      async <T>(operation: (client: never) => Promise<T>) =>
        operation(controlPlaneClient as never),
    ),
  } as unknown as DatabaseService;

  const projectClientQuery = jest.fn(async (query: string | CursorMockView) => {
    if (typeof query === "string") {
      return { rows: [], fields: [], rowCount: 0, command: "BEGIN" };
    }
    const fields = options.resultFieldCount === undefined
      ? [
          { name: "id", dataTypeID: 23 },
          { name: "label", dataTypeID: 25 },
        ]
      : Array.from({ length: options.resultFieldCount }, (_, index) => ({
          name: `column_${index + 1}`,
          dataTypeID: 23,
        }));
    let queryError: Error | undefined;
    if (options.queryFailsWith) {
      queryError = new Error("simulated PostgreSQL error") as Error & {
        code: string;
      };
      (queryError as Error & { code: string }).code = options.queryFailsWith;
    }
    query.configure({
      fields,
      rows: options.resultRows ?? [{ id: 1, label: "real-query-result" }],
      command: "SELECT",
      error: queryError,
    });
    query.submit();
    return query;
  });
  const projectClient = {
    connect: jest.fn(async () => undefined),
    query: projectClientQuery,
    end: jest.fn(async () => undefined),
  };
  (Client as unknown as jest.Mock).mockImplementation(() => projectClient);

  const provisioner = {
    isConfigured: true,
    getReference: jest.fn(() => REFERENCE),
    createRuntimeConnectionString: jest.fn(
      () => `postgresql://runtime:temporary-secret@db.example.test/${REFERENCE.databaseName}`,
    ),
  } as unknown as PostgresProjectProvisioner;
  const credentialVault = {
    isConfigured: true,
    decrypt: jest.fn(() => {
      if (options.decryptFails) throw new Error("authentication tag mismatch");
      return "decrypted-runtime-password";
    }),
  } as unknown as ProjectDatabaseCredentialVault;
  const config = {
    getOrThrow: jest.fn(() => options.dailyLimit ?? 10),
  } as unknown as ConfigService;

  return {
    controlPlaneQuery,
    credentialVault,
    database,
    projectClient,
    projectClientQuery,
    provisioner,
    service: new ProjectDatabaseGatewayService(
      database,
      provisioner,
      credentialVault,
      config,
    ),
  };
}

describe("ProjectDatabaseGatewayService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("executes one prepared statement on the isolated runtime account and returns bounded metadata", async () => {
    const { projectClient, projectClientQuery, provisioner, service } = createHarness();
    const result = await service.executeSql(
      USER_ID,
      ORGANIZATION_ID,
      PROJECT_ID,
      "SELECT id, label FROM records WHERE id = $1",
      [17],
    );

    expect(result).toMatchObject({
      projectId: PROJECT_ID,
      command: "SELECT",
      rowCount: 1,
      columns: [
        { name: "id", dataTypeId: 23 },
        { name: "label", dataTypeId: 25 },
      ],
      rows: [{ id: 1, label: "real-query-result" }],
      rowsTruncated: false,
      readOnly: false,
      usage: { requestsUsed: 1, dailyLimit: 10, remaining: 9 },
    });
    expect(provisioner.createRuntimeConnectionString).toHaveBeenCalledWith(
      REFERENCE,
      "decrypted-runtime-password",
    );
    expect(projectClient.connect).toHaveBeenCalledTimes(1);
    const cursorQuery = projectClientQuery.mock.calls.find(
      ([query]) => typeof query !== "string",
    )?.[0] as CursorMockView | undefined;
    expect(cursorQuery).toMatchObject({
      text: "SELECT id, label FROM records WHERE id = $1",
      values: [17],
    });
    expect(cursorQuery?.readCalls).toEqual([1, 1]);
    expect(JSON.stringify(result)).not.toContain("temporary-secret");
  });

  it("rejects SQL results with more than 100 columns", async () => {
    const { projectClientQuery, service } = createHarness({ resultFieldCount: 101 });

    await expect(
      service.executeSql(USER_ID, ORGANIZATION_ID, PROJECT_ID, "SELECT * FROM wide_table"),
    ).rejects.toMatchObject({ status: 400 });
    expect(projectClientQuery).toHaveBeenCalledWith("ROLLBACK");
    const cursorQuery = projectClientQuery.mock.calls.find(
      ([query]) => typeof query !== "string",
    )?.[0] as CursorMockView | undefined;
    expect(cursorQuery?.readCalls).toEqual([]);
    expect(cursorQuery?.closed).toBe(true);
  });

  it("fetches result rows one at a time and stops after the response row cap", async () => {
    const resultRows = Array.from({ length: 502 }, (_, id) => ({ id }));
    const { projectClientQuery, service } = createHarness({ resultRows });

    const result = await service.executeSql(
      USER_ID,
      ORGANIZATION_ID,
      PROJECT_ID,
      "SELECT id FROM large_table ORDER BY id",
    );

    expect(result.rows).toHaveLength(500);
    expect(result.rowCount).toBe(500);
    expect(result.rowsTruncated).toBe(true);
    const cursorQuery = projectClientQuery.mock.calls.find(
      ([query]) => typeof query !== "string",
    )?.[0] as CursorMockView | undefined;
    expect(cursorQuery?.readCalls.every((count) => count === 1)).toBe(true);
    expect(cursorQuery?.readCalls).toHaveLength(501);
    expect(cursorQuery?.closed).toBe(true);
  });

  it("rejects an oversized row while fetching instead of serializing the full result set", async () => {
    const { projectClientQuery, service } = createHarness({
      resultRows: [{ value: "x".repeat(1_000_001) }],
    });

    const result = await service.executeSql(
      USER_ID,
      ORGANIZATION_ID,
      PROJECT_ID,
      "SELECT large_value FROM large_table",
    );

    expect(result.rows).toEqual([]);
    expect(result.rowsTruncated).toBe(true);
    const cursorQuery = projectClientQuery.mock.calls.find(
      ([query]) => typeof query !== "string",
    )?.[0] as CursorMockView | undefined;
    expect(cursorQuery?.readCalls).toEqual([1]);
    expect(cursorQuery?.closed).toBe(true);
  });

  it("starts a read-only transaction for project viewers", async () => {
    const { projectClientQuery, service } = createHarness({
      membership: {
        project_status: "active",
        organization_role: "member",
        project_role: "viewer",
        database_status: "active",
        cluster_id: REFERENCE.clusterId,
        database_name: REFERENCE.databaseName,
        runtime_role_name: REFERENCE.runtimeRoleName,
        credential_ciphertext: Buffer.from("encrypted"),
        credential_nonce: Buffer.alloc(12, 1),
        credential_auth_tag: Buffer.alloc(16, 2),
        credential_key_version: 1,
      },
    });

    const result = await service.executeSql(
      USER_ID,
      ORGANIZATION_ID,
      PROJECT_ID,
      "SELECT 1",
    );

    expect(result.readOnly).toBe(true);
    expect(projectClientQuery).toHaveBeenCalledWith("BEGIN READ ONLY");
  });

  it("hides projects from users without organization membership", async () => {
    const { projectClient, service } = createHarness({ membership: null });

    await expect(
      service.executeSql(USER_ID, ORGANIZATION_ID, PROJECT_ID, "SELECT 1"),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(projectClient.connect).not.toHaveBeenCalled();
  });

  it("does not execute when the stored credential cannot be authenticated", async () => {
    const { projectClient, service } = createHarness({ decryptFails: true });

    await expect(
      service.executeSql(USER_ID, ORGANIZATION_ID, PROJECT_ID, "SELECT 1"),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(projectClient.connect).not.toHaveBeenCalled();
  });

  it("rejects object parameters rather than interpolating values into SQL", async () => {
    const { projectClient, service } = createHarness();

    await expect(
      service.executeSql(
        USER_ID,
        ORGANIZATION_ID,
        PROJECT_ID,
        "SELECT $1",
        [{ malicious: "'; DROP TABLE users; --" }],
      ),
    ).rejects.toMatchObject({ status: 400 });
    expect(projectClient.connect).not.toHaveBeenCalled();
  });

  it("enforces the atomic per-project daily request quota", async () => {
    const { controlPlaneQuery, projectClient, service } = createHarness({ dailyLimit: 1 });

    await service.executeSql(USER_ID, ORGANIZATION_ID, PROJECT_ID, "SELECT 1");
    await expect(
      service.executeSql(USER_ID, ORGANIZATION_ID, PROJECT_ID, "SELECT 2"),
    ).rejects.toMatchObject({ status: 429 });

    expect(
      controlPlaneQuery.mock.calls.filter(([sql]) =>
        sql.includes("INSERT INTO public.dsk_project_query_usage"),
      ),
    ).toHaveLength(2);
    expect(projectClient.connect).toHaveBeenCalledTimes(1);
  });

  it("rolls back promptly when PostgreSQL rejects a cursor query before describing fields", async () => {
    const { projectClientQuery, service } = createHarness({ queryFailsWith: "25006" });

    await expect(
      service.executeSql(USER_ID, ORGANIZATION_ID, PROJECT_ID, "INSERT INTO records VALUES (1)"),
    ).rejects.toMatchObject({ status: 403 });
    expect(projectClientQuery).toHaveBeenCalledWith("ROLLBACK");
  });
});

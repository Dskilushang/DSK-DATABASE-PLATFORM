import { Pool } from "pg";
import { DatabaseService } from "./database.service";

describe("DatabaseService", () => {
  it("checks connectivity with a lightweight query", async () => {
    const query = jest.fn().mockResolvedValue({ rows: [{ "?column?": 1 }] });
    const on = jest.fn();
    const end = jest.fn().mockResolvedValue(undefined);
    const pool = { query, on, end } as unknown as Pool;
    const service = new DatabaseService(pool);

    await service.ping();

    expect(query).toHaveBeenCalledWith("SELECT 1");
    expect(on).toHaveBeenCalledWith("error", expect.any(Function));
  });

  it("commits a successful transaction and always releases its client", async () => {
    const client = {
      query: jest.fn().mockResolvedValue({ rows: [] }),
      release: jest.fn(),
    };
    const pool = {
      connect: jest.fn().mockResolvedValue(client),
      query: jest.fn(),
      on: jest.fn(),
      end: jest.fn(),
    } as unknown as Pool;
    const service = new DatabaseService(pool);

    const result = await service.transaction(async (transactionClient) => {
      await transactionClient.query("SELECT 42");
      return "committed";
    });

    expect(result).toBe("committed");
    expect(client.query.mock.calls.map(([query]) => query)).toEqual([
      "BEGIN",
      "SELECT 42",
      "COMMIT",
    ]);
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it("rolls back a failed transaction and releases its client", async () => {
    const client = {
      query: jest.fn().mockResolvedValue({ rows: [] }),
      release: jest.fn(),
    };
    const pool = {
      connect: jest.fn().mockResolvedValue(client),
      query: jest.fn(),
      on: jest.fn(),
      end: jest.fn(),
    } as unknown as Pool;
    const service = new DatabaseService(pool);
    const failure = new Error("transaction failed");

    await expect(
      service.transaction(async () => {
        throw failure;
      }),
    ).rejects.toBe(failure);

    expect(client.query.mock.calls.map(([query]) => query)).toEqual([
      "BEGIN",
      "ROLLBACK",
    ]);
    expect(client.release).toHaveBeenCalledTimes(1);
  });

  it("discards a client when rollback fails without masking the original error", async () => {
    const failure = new Error("operation failed");
    const rollbackFailure = new Error("connection lost during rollback");
    const client = {
      query: jest
        .fn()
        .mockResolvedValueOnce({ rows: [] })
        .mockRejectedValueOnce(rollbackFailure),
      release: jest.fn(),
    };
    const pool = {
      connect: jest.fn().mockResolvedValue(client),
      query: jest.fn(),
      on: jest.fn(),
      end: jest.fn(),
    } as unknown as Pool;
    const service = new DatabaseService(pool);

    await expect(
      service.transaction(async () => {
        throw failure;
      }),
    ).rejects.toBe(failure);

    expect(client.release).toHaveBeenCalledWith(rollbackFailure);
  });

  it("closes the connection pool on application shutdown", async () => {
    const pool = {
      query: jest.fn(),
      on: jest.fn(),
      end: jest.fn().mockResolvedValue(undefined),
    } as unknown as Pool;
    const service = new DatabaseService(pool);

    await service.onApplicationShutdown();

    expect(pool.end).toHaveBeenCalledTimes(1);
  });
});

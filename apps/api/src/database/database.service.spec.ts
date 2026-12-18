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

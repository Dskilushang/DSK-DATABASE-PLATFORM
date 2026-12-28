import { ServiceUnavailableException } from "@nestjs/common";
import { HealthController } from "./health.controller";
import { DatabaseService } from "../database/database.service";

describe("HealthController", () => {
  const ping = jest.fn<Promise<void>, []>();
  let controller: HealthController;

  beforeEach(() => {
    ping.mockReset();
    ping.mockResolvedValue(undefined);
    controller = new HealthController({ ping } as unknown as DatabaseService);
  });

  it("returns liveness without probing the database", () => {
    const response = controller.getLiveness();

    expect(response.status).toBe("ok");
    expect(response.service).toBe("dsk-database-platform-api");
    expect(ping).not.toHaveBeenCalled();
  });

  it("reports ready when PostgreSQL responds", async () => {
    const response = await controller.getReadiness();

    expect(response.status).toBe("ok");
    expect(response.checks.database).toBe("ok");
    expect(ping).toHaveBeenCalledTimes(1);
  });

  it("returns HTTP 503 when PostgreSQL is unavailable", async () => {
    ping.mockRejectedValueOnce(new Error("connection refused"));
    const error = await controller
      .getReadiness()
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ServiceUnavailableException);
    if (error instanceof ServiceUnavailableException) {
      expect(error.getStatus()).toBe(503);
      expect(error.getResponse()).toMatchObject({
        status: "error",
        checks: { database: "unavailable" },
      });
    }
  });
});

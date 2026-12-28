import { Controller, Get, ServiceUnavailableException } from "@nestjs/common";
import { DatabaseService } from "../database/database.service";

const SERVICE_NAME = "dsk-database-platform-api";

@Controller("health")
export class HealthController {
  constructor(private readonly database: DatabaseService) {}

  /** Liveness only: confirms that the API process can respond. */
  @Get()
  getLiveness(): { status: "ok"; service: string; timestamp: string } {
    return {
      status: "ok",
      service: SERVICE_NAME,
      timestamp: new Date().toISOString(),
    };
  }

  /** Readiness: confirms the API can reach its control-plane database. */
  @Get("ready")
  async getReadiness(): Promise<{
    status: "ok";
    service: string;
    timestamp: string;
    checks: { database: "ok" };
  }> {
    try {
      await this.database.ping();
    } catch {
      throw new ServiceUnavailableException({
        status: "error",
        service: SERVICE_NAME,
        timestamp: new Date().toISOString(),
        checks: { database: "unavailable" },
      });
    }

    return {
      status: "ok",
      service: SERVICE_NAME,
      timestamp: new Date().toISOString(),
      checks: { database: "ok" },
    };
  }
}

import {
  Inject,
  Injectable,
  Logger,
  OnApplicationShutdown,
} from "@nestjs/common";
import { Pool, PoolClient } from "pg";
import { DATABASE_POOL } from "./database.constants";

@Injectable()
export class DatabaseService implements OnApplicationShutdown {
  private readonly logger = new Logger(DatabaseService.name);
  private shutdownStarted = false;

  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {
    this.pool.on("error", (error: Error) => {
      this.logger.error("An idle PostgreSQL connection failed", error.stack);
    });
  }

  async transaction<T>(
    operation: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    const client = await this.pool.connect();
    let releaseError: Error | undefined;
    try {
      await client.query("BEGIN");
      const result = await operation(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        releaseError =
          rollbackError instanceof Error
            ? rollbackError
            : new Error("PostgreSQL transaction rollback failed");
      }
      throw error;
    } finally {
      client.release(releaseError);
    }
  }

  async ping(): Promise<void> {
    await this.pool.query("SELECT 1");
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.shutdownStarted) return;
    this.shutdownStarted = true;
    await this.pool.end();
  }
}

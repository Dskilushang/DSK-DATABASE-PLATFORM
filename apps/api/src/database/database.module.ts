import { Module } from "@nestjs/common";
import { Pool } from "pg";
import service from "../service.mjs";
import { DATABASE_POOL } from "./database.constants";
import { DatabaseService } from "./database.service";

@Module({
  providers: [
    {
      provide: DATABASE_POOL,
      useFactory: (): Pool => {
        const { db } = service.load();
        return new Pool({
          connectionString: db.url,
          connectionTimeoutMillis: 3_000,
          idleTimeoutMillis: 30_000,
          max: 10,
        });
      },
    },
    DatabaseService,
  ],
  exports: [DatabaseService],
})
export class DatabaseModule {}

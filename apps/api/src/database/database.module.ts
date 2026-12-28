import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Pool } from "pg";
import service from "../service.mjs";
import { DATABASE_POOL } from "./database.constants";
import { DatabaseService } from "./database.service";

@Module({
  providers: [
    {
      provide: DATABASE_POOL,
      inject: [ConfigService],
      useFactory: (config: ConfigService): Pool => {
        const connectionString = config.get<string>("COMPOSER_DB_URL")
          ? service.load().db.url
          : config.getOrThrow<string>("DATABASE_URL");
        return new Pool({
          connectionString,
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

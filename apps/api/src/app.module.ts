import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { validateEnvironment } from "./config/env.validation";
import { AuthModule } from "./auth/auth.module";
import service from "./service.mjs";
import { DatabaseModule } from "./database/database.module";
import { PlatformAdminModule } from "./platform-admin/platform-admin.module";
import { OrganizationsModule } from "./organizations/organizations.module";
import { DataPlaneModule } from "./data-plane/data-plane.module";
import { HealthController } from "./health/health.controller";
import { PlatformLogsModule } from "./platform-logs/platform-logs.module";
import { ApplicationsModule } from "./applications/applications.module";

@Module({
  imports: [
    ConfigModule.forRoot({
      envFilePath: [".env", "../../.env"],
      isGlobal: true,
      validate: (environment) =>
        validateEnvironment({
          ...environment,
          DATABASE_URL:
            typeof environment.COMPOSER_DB_URL === "string" &&
            environment.COMPOSER_DB_URL.length > 0
              ? service.load().db.url
              : environment.DATABASE_URL,
        }),
    }),
    DatabaseModule,
    AuthModule,
    PlatformAdminModule,
    OrganizationsModule,
    DataPlaneModule,
    PlatformLogsModule,
    ApplicationsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}

import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { validateEnvironment } from "./config/env.validation";
import { AuthModule } from "./auth/auth.module";
import { DatabaseModule } from "./database/database.module";
import { PlatformAdminModule } from "./platform-admin/platform-admin.module";
import { OrganizationsModule } from "./organizations/organizations.module";
import { DataPlaneModule } from "./data-plane/data-plane.module";
import { HealthController } from "./health/health.controller";

@Module({
  imports: [
    ConfigModule.forRoot({
      envFilePath: [".env", "../../.env"],
      isGlobal: true,
      validate: validateEnvironment,
    }),
    DatabaseModule,
    AuthModule,
    PlatformAdminModule,
    OrganizationsModule,
    DataPlaneModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}

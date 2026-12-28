import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { AuthModule } from "../auth/auth.module";
import { DatabaseModule } from "../database/database.module";
import { PlatformLogsModule } from "../platform-logs/platform-logs.module";
import { ProjectDatabaseController } from "./project-database.controller";
import { ProjectDatabaseGatewayController } from "./project-database-gateway.controller";
import { ProjectDatabaseGatewayService } from "./project-database-gateway.service";
import { ProjectDatabaseCredentialVault } from "./project-database-credential-vault";
import { ProjectDatabaseService } from "./project-database.service";
import { PostgresProjectProvisioner } from "./postgres-project-provisioner";
import { NeonManagementApiClient } from "./neon-management-api.client";
import { NeonProjectProvisioner } from "./neon-project-provisioner";
import { PROJECT_DATABASE_PROVISIONER } from "./project-database.types";

@Module({
  imports: [AuthModule, DatabaseModule, PlatformLogsModule],
  controllers: [ProjectDatabaseController, ProjectDatabaseGatewayController],
  providers: [
    ProjectDatabaseService,
    ProjectDatabaseGatewayService,
    ProjectDatabaseCredentialVault,
    PostgresProjectProvisioner,
    NeonManagementApiClient,
    NeonProjectProvisioner,
    {
      provide: PROJECT_DATABASE_PROVISIONER,
      useFactory: (
        config: ConfigService,
        postgres: PostgresProjectProvisioner,
        neon: NeonProjectProvisioner,
      ) => config.get<string>("NEON_API_KEY") ? neon : postgres,
      inject: [ConfigService, PostgresProjectProvisioner, NeonProjectProvisioner],
    },
  ],
  exports: [
    ProjectDatabaseService,
    ProjectDatabaseGatewayService,
    ProjectDatabaseCredentialVault,
    PROJECT_DATABASE_PROVISIONER,
  ],
})
export class DataPlaneModule {}

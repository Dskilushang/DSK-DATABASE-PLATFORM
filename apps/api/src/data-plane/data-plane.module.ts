import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { DatabaseModule } from "../database/database.module";
import { ProjectDatabaseController } from "./project-database.controller";
import { ProjectDatabaseGatewayController } from "./project-database-gateway.controller";
import { ProjectDatabaseGatewayService } from "./project-database-gateway.service";
import { ProjectDatabaseCredentialVault } from "./project-database-credential-vault";
import { ProjectDatabaseService } from "./project-database.service";
import { PostgresProjectProvisioner } from "./postgres-project-provisioner";

@Module({
  imports: [AuthModule, DatabaseModule],
  controllers: [ProjectDatabaseController, ProjectDatabaseGatewayController],
  providers: [
    ProjectDatabaseService,
    ProjectDatabaseGatewayService,
    ProjectDatabaseCredentialVault,
    PostgresProjectProvisioner,
  ],
  exports: [
    ProjectDatabaseService,
    ProjectDatabaseGatewayService,
    ProjectDatabaseCredentialVault,
    PostgresProjectProvisioner,
  ],
})
export class DataPlaneModule {}

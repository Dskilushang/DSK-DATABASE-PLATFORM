import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { DatabaseModule } from "../database/database.module";
import { ProjectDatabaseController } from "./project-database.controller";
import { ProjectDatabaseService } from "./project-database.service";
import { PostgresProjectProvisioner } from "./postgres-project-provisioner";

@Module({
  imports: [AuthModule, DatabaseModule],
  controllers: [ProjectDatabaseController],
  providers: [ProjectDatabaseService, PostgresProjectProvisioner],
  exports: [ProjectDatabaseService, PostgresProjectProvisioner],
})
export class DataPlaneModule {}

import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { DatabaseModule } from "../database/database.module";
import { ApplicationsController } from "./applications.controller";
import { ApplicationsService } from "./applications.service";
@Module({
  imports:[AuthModule,DatabaseModule],
  controllers:[ApplicationsController],
  providers:[ApplicationsService],
  exports:[ApplicationsService],
})
export class ApplicationsModule {}

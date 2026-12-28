import { Module } from "@nestjs/common";
import { APP_INTERCEPTOR } from "@nestjs/core";
import { AuthModule } from "../auth/auth.module";
import { DatabaseModule } from "../database/database.module";
import { PlatformLogsController } from "./platform-logs.controller";
import { PlatformLogsService } from "./platform-logs.service";
import { PlatformRequestLoggingInterceptor } from "./platform-request-logging.interceptor";

@Module({
  imports: [AuthModule, DatabaseModule],
  controllers: [PlatformLogsController],
  providers: [
    PlatformLogsService,
    { provide: APP_INTERCEPTOR, useClass: PlatformRequestLoggingInterceptor },
  ],
  exports: [PlatformLogsService],
})
export class PlatformLogsModule {}

import { Controller, DefaultValuePipe, Get, ParseIntPipe, Query, Req, UseGuards } from "@nestjs/common";
import { DskAuthenticatedRequest } from "../auth/auth.types";
import { DskAuthGuard } from "../auth/dsk-auth.guard";
import { PlatformLogsService, PlatformLogCategory, PlatformLogLevel } from "./platform-logs.service";

@Controller("monitoring/logs")
@UseGuards(DskAuthGuard)
export class PlatformLogsController {
  constructor(private readonly logs: PlatformLogsService) {}

  @Get()
  list(
    @Req() request: DskAuthenticatedRequest,
    @Query("limit", new DefaultValuePipe(100), ParseIntPipe) limit: number,
    @Query("level") level?: string,
    @Query("category") category?: string,
  ) {
    const safeLevel = ["info", "warning", "error"].includes(level ?? "") ? level as PlatformLogLevel : undefined;
    const safeCategory = ["technical", "audit", "operational"].includes(category ?? "") ? category as PlatformLogCategory : undefined;
    return this.logs.listForActor(request.dskPrincipal.id, {
      limit: Math.min(200, Math.max(1, limit)), level: safeLevel, category: safeCategory,
    });
  }
}

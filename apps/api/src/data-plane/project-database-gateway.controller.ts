import {
  Body,
  Controller,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { DskAuthenticatedRequest } from "../auth/auth.types";
import { DskAuthGuard } from "../auth/dsk-auth.guard";
import { ProjectSqlQueryDto } from "./project-sql-query.dto";
import { ProjectDatabaseGatewayService } from "./project-database-gateway.service";

@Controller("organizations/:organizationId/projects/:projectId/database")
@UseGuards(DskAuthGuard)
export class ProjectDatabaseGatewayController {
  constructor(private readonly gateway: ProjectDatabaseGatewayService) {}

  @Post("query")
  @Header("Cache-Control", "no-store")
  executeSql(
    @Req() request: DskAuthenticatedRequest,
    @Param("organizationId", new ParseUUIDPipe({ version: "4" }))
    organizationId: string,
    @Param("projectId", new ParseUUIDPipe({ version: "4" })) projectId: string,
    @Body() body: ProjectSqlQueryDto,
  ) {
    return this.gateway.executeSql(
      request.dskPrincipal.id,
      organizationId,
      projectId,
      body.sql,
      body.parameters,
    );
  }
}

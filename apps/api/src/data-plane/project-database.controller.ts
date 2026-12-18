import {
  Controller,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { DskAuthenticatedRequest } from "../auth/auth.types";
import { SupabaseAuthGuard } from "../auth/supabase-auth.guard";
import { ProjectDatabaseService } from "./project-database.service";

@Controller("organizations/:organizationId/projects/:projectId/database")
@UseGuards(SupabaseAuthGuard)
export class ProjectDatabaseController {
  constructor(private readonly databases: ProjectDatabaseService) {}

  @Post()
  @Header("Cache-Control", "no-store")
  provisionProjectDatabase(
    @Req() request: DskAuthenticatedRequest,
    @Param("organizationId", new ParseUUIDPipe({ version: "4" }))
    organizationId: string,
    @Param("projectId", new ParseUUIDPipe({ version: "4" })) projectId: string,
  ) {
    return this.databases.provisionProjectDatabase(
      request.dskPrincipal.id,
      organizationId,
      projectId,
    );
  }

  @Post("credentials/rotate")
  @Header("Cache-Control", "no-store")
  rotateProjectDatabaseCredentials(
    @Req() request: DskAuthenticatedRequest,
    @Param("organizationId", new ParseUUIDPipe({ version: "4" }))
    organizationId: string,
    @Param("projectId", new ParseUUIDPipe({ version: "4" })) projectId: string,
  ) {
    return this.databases.rotateProjectDatabaseCredentials(
      request.dskPrincipal.id,
      organizationId,
      projectId,
    );
  }
}

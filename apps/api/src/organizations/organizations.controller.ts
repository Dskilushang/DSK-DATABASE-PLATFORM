import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { DskAuthenticatedRequest } from "../auth/auth.types";
import { DskAuthGuard } from "../auth/dsk-auth.guard";
import { CreateOrganizationDto, CreateProjectDto } from "./organization.dto";
import { OrganizationService } from "./organization.service";

@Controller("organizations")
@UseGuards(DskAuthGuard)
export class OrganizationsController {
  constructor(private readonly organizations: OrganizationService) {}

  @Post()
  @Header("Cache-Control", "no-store")
  createOrganization(
    @Req() request: DskAuthenticatedRequest,
    @Body() body: CreateOrganizationDto,
  ) {
    return this.organizations.createOrganization(request.dskPrincipal.id, body);
  }

  @Get()
  @Header("Cache-Control", "no-store")
  listOrganizations(@Req() request: DskAuthenticatedRequest) {
    return this.organizations.listOrganizations(request.dskPrincipal.id);
  }

  @Get(":organizationId/members")
  @Header("Cache-Control", "no-store")
  listOrganizationMembers(
    @Req() request: DskAuthenticatedRequest,
    @Param("organizationId", new ParseUUIDPipe({ version: "4" }))
    organizationId: string,
  ) {
    return this.organizations.listOrganizationMembers(
      request.dskPrincipal.id,
      organizationId,
    );
  }

  @Post(":organizationId/projects")
  @Header("Cache-Control", "no-store")
  createProject(
    @Req() request: DskAuthenticatedRequest,
    @Param("organizationId", new ParseUUIDPipe({ version: "4" }))
    organizationId: string,
    @Body() body: CreateProjectDto,
  ) {
    return this.organizations.createProject(
      request.dskPrincipal.id,
      organizationId,
      body,
    );
  }

  @Get(":organizationId/projects")
  @Header("Cache-Control", "no-store")
  listProjects(
    @Req() request: DskAuthenticatedRequest,
    @Param("organizationId", new ParseUUIDPipe({ version: "4" }))
    organizationId: string,
  ) {
    return this.organizations.listProjects(
      request.dskPrincipal.id,
      organizationId,
    );
  }
}

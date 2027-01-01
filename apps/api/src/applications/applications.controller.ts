import {
  Body, Controller, Delete, Get, Header, Param, ParseUUIDPipe, Post, Query, Req, UseGuards,
} from "@nestjs/common";
import { DskAuthenticatedRequest } from "../auth/auth.types";
import { DskAuthGuard } from "../auth/dsk-auth.guard";
import { AddApplicationMemberDto, CreateApplicationDto } from "./applications.dto";
import { ApplicationsService } from "./applications.service";

@Controller("applications")
@UseGuards(DskAuthGuard)
@Header("Cache-Control","no-store")
export class ApplicationsController {
  constructor(private readonly applications: ApplicationsService) {}
  @Post()
  create(@Req() req: DskAuthenticatedRequest,@Body() body: CreateApplicationDto) {
    return this.applications.create(req.dskPrincipal.id,body);
  }
  @Get()
  list(@Req() req: DskAuthenticatedRequest) { return this.applications.list(req.dskPrincipal.id); }
  @Get(":applicationId")
  get(@Req() req: DskAuthenticatedRequest,@Param("applicationId",new ParseUUIDPipe({version:"4"})) id: string) {
    return this.applications.get(req.dskPrincipal.id,id);
  }
  @Get(":applicationId/roles")
  roles(@Req() req: DskAuthenticatedRequest,@Param("applicationId",new ParseUUIDPipe({version:"4"})) id: string) {
    return this.applications.roles(req.dskPrincipal.id,id);
  }
  @Get(":applicationId/members")
  members(@Req() req: DskAuthenticatedRequest,@Param("applicationId",new ParseUUIDPipe({version:"4"})) id: string) {
    return this.applications.members(req.dskPrincipal.id,id);
  }
  @Post(":applicationId/members")
  addMember(@Req() req: DskAuthenticatedRequest,@Param("applicationId",new ParseUUIDPipe({version:"4"})) id: string,@Body() body: AddApplicationMemberDto) {
    return this.applications.addMember(req.dskPrincipal.id,id,body.userId,body.role);
  }
  @Delete(":applicationId/members/:userId")
  removeMember(@Req() req: DskAuthenticatedRequest,@Param("applicationId",new ParseUUIDPipe({version:"4"})) id: string,@Param("userId",new ParseUUIDPipe({version:"4"})) userId: string) {
    return this.applications.removeMember(req.dskPrincipal.id,id,userId);
  }
  @Get(":applicationId/permissions/check")
  checkPermission(@Req() req: DskAuthenticatedRequest,@Param("applicationId",new ParseUUIDPipe({version:"4"})) id: string,@Query("permission") permission?: string) {
    return this.applications.checkPermission(req.dskPrincipal.id,id,permission ?? "");
  }
  @Get(":applicationId/audit")
  audit(@Req() req: DskAuthenticatedRequest,@Param("applicationId",new ParseUUIDPipe({version:"4"})) id: string,@Query("limit") limit?: string) {
    const parsed=limit === undefined ? 50 : Number(limit);
    return this.applications.auditLogs(req.dskPrincipal.id,id,Number.isInteger(parsed)&&parsed>=1&&parsed<=100?parsed:50);
  }
}

import {
  Body, Controller, Delete, Get, Header, Param, ParseUUIDPipe, Post, Query, Req, UseGuards,
} from "@nestjs/common";
import { DskAuthenticatedRequest } from "../auth/auth.types";
import { DskAuthGuard } from "../auth/dsk-auth.guard";
import { AddApplicationMemberDto, CreateApplicationDto } from "./applications.dto";
import { ApplicationsService } from "./applications.service";

@Controller("applications")
@UseGuards(DskAuthGuard)
export class ApplicationsController {
  constructor(private readonly applications: ApplicationsService) {}
  @Post()
  @Header("Cache-Control","no-store")
  create(@Req() req: DskAuthenticatedRequest,@Body() body: CreateApplicationDto) {
    return this.applications.create(req.dskPrincipal.id,body);
  }
  @Get()
  @Header("Cache-Control","no-store")
  list(@Req() req: DskAuthenticatedRequest) { return this.applications.list(req.dskPrincipal.id); }
  @Get(":applicationId")
  @Header("Cache-Control","no-store")
  get(@Req() req: DskAuthenticatedRequest,@Param("applicationId",new ParseUUIDPipe({version:"4"})) id: string) {
    return this.applications.get(req.dskPrincipal.id,id);
  }
  @Get(":applicationId/roles")
  @Header("Cache-Control","no-store")
  roles(@Req() req: DskAuthenticatedRequest,@Param("applicationId",new ParseUUIDPipe({version:"4"})) id: string) {
    return this.applications.roles(req.dskPrincipal.id,id);
  }
  @Get(":applicationId/members")
  @Header("Cache-Control","no-store")
  members(@Req() req: DskAuthenticatedRequest,@Param("applicationId",new ParseUUIDPipe({version:"4"})) id: string) {
    return this.applications.members(req.dskPrincipal.id,id);
  }
  @Post(":applicationId/members")
  @Header("Cache-Control","no-store")
  addMember(@Req() req: DskAuthenticatedRequest,@Param("applicationId",new ParseUUIDPipe({version:"4"})) id: string,@Body() body: AddApplicationMemberDto) {
    return this.applications.addMember(req.dskPrincipal.id,id,body.userId,body.role);
  }
  @Delete(":applicationId/members/:userId")
  @Header("Cache-Control","no-store")
  removeMember(@Req() req: DskAuthenticatedRequest,@Param("applicationId",new ParseUUIDPipe({version:"4"})) id: string,@Param("userId",new ParseUUIDPipe({version:"4"})) userId: string) {
    return this.applications.removeMember(req.dskPrincipal.id,id,userId);
  }
  @Get(":applicationId/permissions/check")
  @Header("Cache-Control","no-store")
  checkPermission(@Req() req: DskAuthenticatedRequest,@Param("applicationId",new ParseUUIDPipe({version:"4"})) id: string,@Query("permission") permission?: string) {
    return this.applications.checkPermission(req.dskPrincipal.id,id,permission ?? "");
  }
  @Get(":applicationId/audit")
  @Header("Cache-Control","no-store")
  audit(@Req() req: DskAuthenticatedRequest,@Param("applicationId",new ParseUUIDPipe({version:"4"})) id: string,@Query("limit") limit?: string) {
    const parsed=limit === undefined ? 50 : Number(limit);
    return this.applications.auditLogs(req.dskPrincipal.id,id,Number.isInteger(parsed)&&parsed>=1&&parsed<=100?parsed:50);
  }
}

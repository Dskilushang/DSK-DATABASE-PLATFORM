import {
  Controller,
  Get,
  Header,
  Headers,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { DskAuthenticatedRequest } from "../auth/auth.types";
import { SupabaseAuthGuard } from "../auth/supabase-auth.guard";
import { PlatformAdminService } from "./platform-admin.service";

@Controller("platform")
@UseGuards(SupabaseAuthGuard)
export class PlatformAdminController {
  constructor(private readonly platformAdmins: PlatformAdminService) {}

  @Get("me")
  @Header("Cache-Control", "no-store")
  async getCurrentPlatformAccess(@Req() request: DskAuthenticatedRequest) {
    return {
      userId: request.dskPrincipal.id,
      role: await this.platformAdmins.getRole(request.dskPrincipal.id),
    };
  }

  @Post("bootstrap/owner")
  @Header("Cache-Control", "no-store")
  claimInitialOwner(
    @Req() request: DskAuthenticatedRequest,
    @Headers("x-dsk-owner-bootstrap-token") bootstrapToken?: string,
  ) {
    return this.platformAdmins.claimInitialOwner(
      request.dskPrincipal,
      bootstrapToken,
    );
  }
}

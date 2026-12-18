import { Controller, Get, Header, Req, UseGuards } from "@nestjs/common";
import { DskAuthenticatedRequest, DskPrincipal } from "./auth.types";
import { SupabaseAuthGuard } from "./supabase-auth.guard";

@Controller("auth")
@UseGuards(SupabaseAuthGuard)
export class AuthController {
  @Get("me")
  @Header("Cache-Control", "no-store")
  getCurrentPrincipal(@Req() request: DskAuthenticatedRequest): DskPrincipal {
    return request.dskPrincipal;
  }
}

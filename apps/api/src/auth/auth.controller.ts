import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { DskAuthGuard } from "./dsk-auth.guard";
import {
  VerifyEmailDto,
  EmailDto,
  LinkNativeIdentityDto,
  LinkSupabaseIdentityDto,
  LoginDto,
  RefreshSessionDto,
  RegisterDto,
  ResetPasswordDto,
} from "./auth.dto";
import { DskAuthenticatedRequest, DskPrincipal } from "./auth.types";
import { AuthService } from "./auth.service";
import { NativeAuthService } from "./native-auth.service";

@Controller("auth")
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly nativeAuth: NativeAuthService,
  ) {}

  @Post("register")
  @HttpCode(HttpStatus.ACCEPTED)
  @Header("Cache-Control", "no-store")
  register(@Body() body: RegisterDto) {
    return this.nativeAuth.register(body.email, body.password);
  }

  @Post("login")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  login(@Body() body: LoginDto) {
    return this.nativeAuth.login(body.email, body.password);
  }

  @Post("refresh")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  refresh(@Body() body: RefreshSessionDto) {
    return this.nativeAuth.refresh(body.refreshToken);
  }

  @Post("email/verify")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  verifyEmail(@Body() body: VerifyEmailDto) {
    return this.nativeAuth.verifyEmail(body.token, body.password);
  }

  @Post("email/verification/resend")
  @HttpCode(HttpStatus.ACCEPTED)
  @Header("Cache-Control", "no-store")
  resendVerification(@Body() body: EmailDto) {
    return this.nativeAuth.requestEmailVerification(body.email);
  }

  @Post("password-recovery")
  @HttpCode(HttpStatus.ACCEPTED)
  @Header("Cache-Control", "no-store")
  requestPasswordRecovery(@Body() body: EmailDto) {
    return this.nativeAuth.requestPasswordRecovery(body.email);
  }

  @Post("password-recovery/confirm")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  confirmPasswordRecovery(@Body() body: ResetPasswordDto) {
    return this.nativeAuth.resetPassword(body.token, body.newPassword);
  }

  @Get("me")
  @UseGuards(DskAuthGuard)
  @Header("Cache-Control", "no-store")
  getCurrentPrincipal(@Req() request: DskAuthenticatedRequest): DskPrincipal {
    return request.dskPrincipal;
  }

  @Post("logout")
  @UseGuards(DskAuthGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @Header("Cache-Control", "no-store")
  async logout(@Req() request: DskAuthenticatedRequest): Promise<void> {
    if (
      request.dskPrincipal.authProvider !== "native" ||
      !request.dskPrincipal.sessionId
    ) {
      throw new BadRequestException(
        "Only a native DSK session can be revoked here; sign out of an external identity provider directly",
      );
    }
    await this.nativeAuth.logout(request.dskPrincipal.sessionId);
  }

  @Post("logout-all")
  @UseGuards(DskAuthGuard)
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  logoutAll(@Req() request: DskAuthenticatedRequest) {
    return this.nativeAuth.logoutAll(request.dskPrincipal.id);
  }

  @Get("identities")
  @UseGuards(DskAuthGuard)
  @Header("Cache-Control", "no-store")
  listIdentities(@Req() request: DskAuthenticatedRequest) {
    return this.nativeAuth.listIdentities(request.dskPrincipal.id);
  }

  @Post("identities/native")
  @UseGuards(DskAuthGuard)
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  linkNativeIdentity(
    @Req() request: DskAuthenticatedRequest,
    @Body() body: LinkNativeIdentityDto,
  ) {
    return this.nativeAuth.linkNativeIdentity(
      request.dskPrincipal.id,
      body.email,
      body.password,
      request.dskPrincipal.email,
      request.dskPrincipal.emailVerifiedAt,
    );
  }

  @Post("identities/supabase")
  @UseGuards(DskAuthGuard)
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  linkSupabaseIdentity(
    @Req() request: DskAuthenticatedRequest,
    @Body() body: LinkSupabaseIdentityDto,
  ) {
    return this.auth.linkSupabaseIdentity(
      request.dskPrincipal.id,
      body.accessToken,
    );
  }

  @Delete("identities/:identityId")
  @UseGuards(DskAuthGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @Header("Cache-Control", "no-store")
  async unlinkIdentity(
    @Req() request: DskAuthenticatedRequest,
    @Param("identityId", new ParseUUIDPipe({ version: "4" }))
    identityId: string,
  ): Promise<void> {
    await this.nativeAuth.unlinkIdentity(request.dskPrincipal.id, identityId);
  }
}

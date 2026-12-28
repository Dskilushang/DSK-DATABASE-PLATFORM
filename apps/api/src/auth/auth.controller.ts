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
  Res,
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import type { Request, Response } from "express";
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
import {
  DskAuthSession,
  DskAuthenticatedRequest,
  DskPrincipal,
} from "./auth.types";
import { AuthService } from "./auth.service";
import { NativeAuthService } from "./native-auth.service";

const REFRESH_COOKIE_NAME = "dsk_refresh";
const REFRESH_COOKIE_PATH = "/api/v1/auth";
const REFRESH_COOKIE_MAX_AGE = 30 * 24 * 60 * 60 * 1000;

function refreshCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: REFRESH_COOKIE_PATH,
  };
}

function setRefreshCookie(response: Response, refreshToken: string): void {
  response.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    ...refreshCookieOptions(),
    maxAge: REFRESH_COOKIE_MAX_AGE,
  });
}

function clearRefreshCookie(response: Response): void {
  response.clearCookie(REFRESH_COOKIE_NAME, refreshCookieOptions());
}

function readRefreshCookie(request: Request): string | null {
  const cookieHeader = request.headers.cookie;
  if (!cookieHeader) return null;

  for (const item of cookieHeader.split(";")) {
    const separator = item.indexOf("=");
    if (separator < 0) continue;
    if (item.slice(0, separator).trim() !== REFRESH_COOKIE_NAME) continue;
    return item.slice(separator + 1).trim() || null;
  }
  return null;
}

function publicSession(session: DskAuthSession): Omit<DskAuthSession, "refreshToken"> {
  return {
    user: session.user,
    tokenType: session.tokenType,
    accessToken: session.accessToken,
    accessTokenExpiresAt: session.accessTokenExpiresAt,
    refreshTokenExpiresAt: session.refreshTokenExpiresAt,
  };
}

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

  @Post("browser/login")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  async browserLogin(
    @Body() body: LoginDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    const session = await this.nativeAuth.login(body.email, body.password);
    setRefreshCookie(response, session.refreshToken);
    return publicSession(session);
  }

  // Body-based refresh remains available for API clients.
  @Post("refresh")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  refresh(@Body() body: RefreshSessionDto) {
    return this.nativeAuth.refresh(body.refreshToken);
  }

  @Post("session/refresh")
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  async refreshBrowserSession(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const refreshToken = readRefreshCookie(request);
    if (!refreshToken) {
      throw new UnauthorizedException("No DSK refresh session is available");
    }

    try {
      const session = await this.nativeAuth.refresh(refreshToken);
      setRefreshCookie(response, session.refreshToken);
      return publicSession(session);
    } catch (error) {
      clearRefreshCookie(response);
      throw error;
    }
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
  async logout(
    @Req() request: DskAuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    if (
      request.dskPrincipal.authProvider !== "native" ||
      !request.dskPrincipal.sessionId
    ) {
      throw new BadRequestException(
        "Only a native DSK session can be revoked here; sign out of an external identity provider directly",
      );
    }
    await this.nativeAuth.logout(request.dskPrincipal.sessionId);
    clearRefreshCookie(response);
  }

  @Post("logout-all")
  @UseGuards(DskAuthGuard)
  @HttpCode(HttpStatus.OK)
  @Header("Cache-Control", "no-store")
  async logoutAll(
    @Req() request: DskAuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.nativeAuth.logoutAll(request.dskPrincipal.id);
    clearRefreshCookie(response);
    return result;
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

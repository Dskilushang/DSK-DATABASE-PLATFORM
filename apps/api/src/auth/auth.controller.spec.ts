import { BadRequestException, UnauthorizedException } from "@nestjs/common";
import type { Request, Response } from "express";
import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";
import { DskAuthenticatedRequest } from "./auth.types";
import { NativeAuthService } from "./native-auth.service";

const userId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const sessionId = "11111111-2222-4333-8444-555555555555";

function request(
  authProvider: "native" | "supabase",
  currentSessionId?: string,
) {
  return {
    dskPrincipal: {
      id: userId,
      email: "person@example.test",
      emailVerifiedAt: "2026-12-17T12:00:00.000Z",
      authProvider,
      ...(currentSessionId ? { sessionId: currentSessionId } : {}),
    },
  } as DskAuthenticatedRequest;
}

function response() {
  return {
    cookie: jest.fn(),
    clearCookie: jest.fn(),
  } as unknown as Response;
}

describe("AuthController", () => {
  it("sets the refresh token as HttpOnly cookie and omits it from browser-login JSON", async () => {
    const login = jest.fn().mockResolvedValue({
      user: { id: userId, email: "person@example.test", emailVerifiedAt: "2026-12-17T12:00:00.000Z" },
      tokenType: "Bearer",
      accessToken: "dsk_at_access",
      accessTokenExpiresAt: "2026-12-17T12:15:00.000Z",
      refreshToken: "dsk_rt_refresh",
      refreshTokenExpiresAt: "2027-01-16T12:00:00.000Z",
    });
    const controller = new AuthController(
      {} as AuthService,
      { login } as unknown as NativeAuthService,
    );
    const res = response();

    const result = await controller.browserLogin(
      { email: "person@example.test", password: "password" } as never,
      res,
    );

    expect(result).not.toHaveProperty("refreshToken");
    expect(res.cookie).toHaveBeenCalledWith(
      "dsk_refresh",
      "dsk_rt_refresh",
      expect.objectContaining({
        httpOnly: true,
        sameSite: "lax",
        path: "/api/v1/auth",
        maxAge: 30 * 24 * 60 * 60 * 1000,
      }),
    );
  });

  it("restores and rotates a browser session from its HttpOnly cookie", async () => {
    const refresh = jest.fn().mockResolvedValue({
      user: { id: userId, email: "person@example.test", emailVerifiedAt: "2026-12-17T12:00:00.000Z" },
      tokenType: "Bearer",
      accessToken: "dsk_at_new",
      accessTokenExpiresAt: "2026-12-17T12:15:00.000Z",
      refreshToken: "dsk_rt_rotated",
      refreshTokenExpiresAt: "2027-01-16T12:00:00.000Z",
    });
    const controller = new AuthController(
      {} as AuthService,
      { refresh } as unknown as NativeAuthService,
    );
    const req = {
      headers: { cookie: "other=value; dsk_refresh=dsk_rt_old" },
    } as Request;
    const res = response();

    const result = await controller.refreshBrowserSession(req, res);

    expect(refresh).toHaveBeenCalledWith("dsk_rt_old");
    expect(result).toMatchObject({ accessToken: "dsk_at_new" });
    expect(result).not.toHaveProperty("refreshToken");
    expect(res.cookie).toHaveBeenCalledWith(
      "dsk_refresh",
      "dsk_rt_rotated",
      expect.any(Object),
    );
  });

  it("rejects browser session restoration when the refresh cookie is absent", async () => {
    const refresh = jest.fn();
    const controller = new AuthController(
      {} as AuthService,
      { refresh } as unknown as NativeAuthService,
    );

    await expect(
      controller.refreshBrowserSession({ headers: {} } as Request, response()),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("revokes the authenticated native session and clears its refresh cookie on logout", async () => {
    const logout = jest.fn().mockResolvedValue(undefined);
    const controller = new AuthController(
      {} as AuthService,
      { logout } as unknown as NativeAuthService,
    );
    const res = response();

    await expect(
      controller.logout(request("native", sessionId), res),
    ).resolves.toBe(undefined);

    expect(logout).toHaveBeenCalledWith(sessionId);
    expect(res.clearCookie).toHaveBeenCalledWith(
      "dsk_refresh",
      expect.objectContaining({ path: "/api/v1/auth", httpOnly: true }),
    );
  });

  it("does not claim to revoke an external provider session", async () => {
    const logout = jest.fn();
    const controller = new AuthController(
      {} as AuthService,
      { logout } as unknown as NativeAuthService,
    );

    await expect(
      controller.logout(request("supabase"), response()),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(logout).not.toHaveBeenCalled();
  });
});

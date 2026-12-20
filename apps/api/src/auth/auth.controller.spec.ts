import { BadRequestException } from "@nestjs/common";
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

describe("AuthController", () => {
  it("revokes the authenticated native session on logout", async () => {
    const logout = jest.fn().mockResolvedValue(undefined);
    const controller = new AuthController(
      {} as AuthService,
      { logout } as unknown as NativeAuthService,
    );

    await expect(controller.logout(request("native", sessionId))).resolves.toBe(
      undefined,
    );
    expect(logout).toHaveBeenCalledWith(sessionId);
  });

  it("does not claim to revoke an external provider session", async () => {
    const logout = jest.fn();
    const controller = new AuthController(
      {} as AuthService,
      { logout } as unknown as NativeAuthService,
    );

    await expect(controller.logout(request("supabase"))).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(logout).not.toHaveBeenCalled();
  });
});

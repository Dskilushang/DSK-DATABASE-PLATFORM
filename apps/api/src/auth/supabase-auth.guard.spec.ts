import { ExecutionContext, UnauthorizedException } from "@nestjs/common";
import { AuthService } from "./auth.service";
import { DskAuthenticatedRequest } from "./auth.types";
import { SupabaseAuthGuard } from "./supabase-auth.guard";

const principal = {
  id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
  email: "person@example.test",
  emailVerifiedAt: "2026-12-17T12:30:00.000Z",
};

function createContext(request: Partial<DskAuthenticatedRequest>) {
  return {
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

describe("SupabaseAuthGuard", () => {
  it("validates a bearer token and attaches the stable DSK principal", async () => {
    const request = { get: jest.fn().mockReturnValue("Bearer access-token") };
    const authenticateAccessToken = jest.fn().mockResolvedValue(principal);
    const guard = new SupabaseAuthGuard({
      authenticateAccessToken,
    } as unknown as AuthService);

    await expect(guard.canActivate(createContext(request))).resolves.toBe(true);
    expect(authenticateAccessToken).toHaveBeenCalledWith("access-token");
    expect(request).toHaveProperty("dskPrincipal", principal);
  });

  it.each([undefined, "Basic access-token", "Bearer", "Bearer a b"])(
    "rejects a missing or malformed authorization header (%s)",
    async (authorization) => {
      const request = { get: jest.fn().mockReturnValue(authorization) };
      const authenticateAccessToken = jest.fn();
      const guard = new SupabaseAuthGuard({
        authenticateAccessToken,
      } as unknown as AuthService);

      await expect(
        guard.canActivate(createContext(request)),
      ).rejects.toBeInstanceOf(UnauthorizedException);
      expect(authenticateAccessToken).not.toHaveBeenCalled();
    },
  );
});

import { ExecutionContext, UnauthorizedException } from "@nestjs/common";
import { AuthService } from "./auth.service";
import { DskAuthenticatedRequest, DskPrincipal } from "./auth.types";
import { DskAuthGuard } from "./dsk-auth.guard";

const principal: DskPrincipal = {
  id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
  email: "person@example.test",
  emailVerifiedAt: "2026-12-17T12:30:00.000Z",
  authProvider: "native",
  sessionId: "11111111-2222-4333-8444-555555555555",
};

function createContext(request: Partial<DskAuthenticatedRequest>) {
  return {
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

describe("DskAuthGuard", () => {
  it("validates a DSK bearer token and attaches the principal", async () => {
    const request = { get: jest.fn().mockReturnValue("Bearer dsk_at_token") };
    const authenticateAccessToken = jest.fn().mockResolvedValue(principal);
    const guard = new DskAuthGuard({
      authenticateAccessToken,
    } as unknown as AuthService);

    await expect(guard.canActivate(createContext(request))).resolves.toBe(true);
    expect(authenticateAccessToken).toHaveBeenCalledWith("dsk_at_token");
    expect(request).toHaveProperty("dskPrincipal", principal);
  });

  it.each([undefined, "Basic token", "Bearer", "Bearer token extra"])(
    "rejects a missing or malformed authorization header (%s)",
    async (authorization) => {
      const request = { get: jest.fn().mockReturnValue(authorization) };
      const authenticateAccessToken = jest.fn();
      const guard = new DskAuthGuard({
        authenticateAccessToken,
      } as unknown as AuthService);

      await expect(
        guard.canActivate(createContext(request)),
      ).rejects.toBeInstanceOf(UnauthorizedException);
      expect(authenticateAccessToken).not.toHaveBeenCalled();
    },
  );
});

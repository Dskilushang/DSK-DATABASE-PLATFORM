import {
  ExecutionContext,
  ForbiddenException,
  UnauthorizedException,
} from "@nestjs/common";
import { DskAuthenticatedRequest } from "../auth/auth.types";
import { PlatformAdminService } from "./platform-admin.service";
import { PlatformAdminGuard } from "./platform-admin.guard";

const requestPrincipal = {
  id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
  email: "owner@example.test",
  emailVerifiedAt: "2026-12-17T12:30:00.000Z",
};

function createContext(request: Partial<DskAuthenticatedRequest>) {
  return {
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

describe("PlatformAdminGuard", () => {
  it.each(["owner", "admin"] as const)("allows a platform %s", async (role) => {
    const getRole = jest.fn().mockResolvedValue(role);
    const guard = new PlatformAdminGuard({
      getRole,
    } as unknown as PlatformAdminService);
    const request = { dskPrincipal: requestPrincipal };

    await expect(guard.canActivate(createContext(request))).resolves.toBe(true);
    expect(getRole).toHaveBeenCalledWith(requestPrincipal.id);
  });

  it("rejects an authenticated user without a platform role", async () => {
    const getRole = jest.fn().mockResolvedValue(null);
    const guard = new PlatformAdminGuard({
      getRole,
    } as unknown as PlatformAdminService);
    const request = { dskPrincipal: requestPrincipal };

    await expect(
      guard.canActivate(createContext(request)),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("rejects a request without an authenticated principal", async () => {
    const getRole = jest.fn();
    const guard = new PlatformAdminGuard({
      getRole,
    } as unknown as PlatformAdminService);

    await expect(guard.canActivate(createContext({}))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(getRole).not.toHaveBeenCalled();
  });
});

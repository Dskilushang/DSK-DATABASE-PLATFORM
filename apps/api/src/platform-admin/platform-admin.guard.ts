import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { DskAuthenticatedRequest } from "../auth/auth.types";
import { PlatformAdminService } from "./platform-admin.service";

@Injectable()
export class PlatformAdminGuard implements CanActivate {
  constructor(private readonly platformAdmins: PlatformAdminService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<DskAuthenticatedRequest>();
    const principal = request.dskPrincipal;
    if (!principal?.id) {
      throw new UnauthorizedException(
        "An authenticated DSK principal is required",
      );
    }

    const role = await this.platformAdmins.getRole(principal.id);
    if (role !== "owner" && role !== "admin") {
      throw new ForbiddenException("Platform administrator access is required");
    }
    return true;
  }
}

import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { AuthService } from "./auth.service";
import { DskAuthenticatedRequest } from "./auth.types";

@Injectable()
export class SupabaseAuthGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<DskAuthenticatedRequest>();
    const authorization = request.get("authorization");
    const accessToken =
      typeof authorization === "string"
        ? /^Bearer\s+(\S+)$/i.exec(authorization)?.[1]
        : undefined;

    if (!accessToken) {
      throw new UnauthorizedException(
        "A valid Authorization: Bearer <token> header is required",
      );
    }

    request.dskPrincipal = await this.auth.authenticateAccessToken(accessToken);
    return true;
  }
}

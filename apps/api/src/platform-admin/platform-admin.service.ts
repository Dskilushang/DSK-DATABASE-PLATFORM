import { createHash, timingSafeEqual } from "node:crypto";
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PoolClient } from "pg";
import { DatabaseService } from "../database/database.service";
import { DskPrincipal } from "../auth/auth.types";

export const OWNER_BOOTSTRAP_DISABLED_MESSAGE =
  "Owner bootstrap is disabled; configure PLATFORM_OWNER_BOOTSTRAP_SECRET temporarily";

export type PlatformRole = "owner" | "admin";

function secretMatches(
  expected: string,
  provided: string | undefined,
): boolean {
  const candidate =
    typeof provided === "string" && provided.length <= 1024 ? provided : "";
  const expectedDigest = createHash("sha256").update(expected).digest();
  const providedDigest = createHash("sha256").update(candidate).digest();
  return timingSafeEqual(expectedDigest, providedDigest);
}

@Injectable()
export class PlatformAdminService {
  constructor(
    private readonly config: ConfigService,
    private readonly database: DatabaseService,
  ) {}

  async claimInitialOwner(
    principal: DskPrincipal,
    providedSecret: string | undefined,
  ): Promise<{ userId: string; role: "owner" }> {
    const expectedSecret = this.config.get<string>(
      "PLATFORM_OWNER_BOOTSTRAP_SECRET",
    );
    if (!expectedSecret) {
      throw new ServiceUnavailableException(OWNER_BOOTSTRAP_DISABLED_MESSAGE);
    }
    if (!secretMatches(expectedSecret, providedSecret)) {
      throw new ForbiddenException("Invalid owner bootstrap token");
    }
    if (!principal.email || !principal.emailVerifiedAt) {
      throw new ForbiddenException(
        "The initial platform owner must have a verified email address",
      );
    }

    return this.database.transaction(async (client) => {
      await client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        ["dsk-platform-owner-bootstrap"],
      );

      const existingOwner = await client.query<{ user_id: string }>(
        `SELECT user_id::text AS user_id
         FROM public.dsk_platform_members
         WHERE role = 'owner'
         FOR UPDATE`,
      );
      if (existingOwner.rows[0]) {
        throw new ConflictException(
          "The platform owner is already initialized",
        );
      }

      await client.query(
        `INSERT INTO public.dsk_platform_members (
           user_id, role, granted_by_user_id
         )
         VALUES ($1, 'owner', NULL)`,
        [principal.id],
      );

      return { userId: principal.id, role: "owner" };
    });
  }

  async getRole(userId: string): Promise<PlatformRole | null> {
    return this.database.transaction(async (client: PoolClient) => {
      const result = await client.query<{ role: PlatformRole }>(
        `SELECT role
         FROM public.dsk_platform_members
         WHERE user_id = $1`,
        [userId],
      );
      return result.rows[0]?.role ?? null;
    });
  }
}

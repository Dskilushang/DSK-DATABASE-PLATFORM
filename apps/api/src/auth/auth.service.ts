import {
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { PoolClient } from "pg";
import { DatabaseService } from "../database/database.service";
import {
  AUTH_DISABLED_MESSAGE,
  SupabaseAuthenticatedUser,
  SupabaseAuthClient,
} from "./supabase-auth.client";
import { DskPrincipal } from "./auth.types";

const SUPABASE_PROVIDER = "supabase";
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface IdentityRecord {
  user_id: string;
  status: "active" | "suspended";
  email: string | null;
  email_verified_at: Date | null;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly supabaseAuth: SupabaseAuthClient,
    private readonly database: DatabaseService,
  ) {}

  async authenticateAccessToken(accessToken: string): Promise<DskPrincipal> {
    if (!this.supabaseAuth.isConfigured) {
      throw new ServiceUnavailableException(AUTH_DISABLED_MESSAGE);
    }

    let externalUser: SupabaseAuthenticatedUser | null;
    try {
      externalUser = await this.supabaseAuth.getAuthenticatedUser(accessToken);
    } catch {
      throw new ServiceUnavailableException(
        "Supabase Auth could not be reached",
      );
    }
    if (!externalUser) {
      throw new UnauthorizedException("Invalid or expired bearer token");
    }

    const profile = this.validateExternalUser(externalUser);
    return this.database.transaction(async (client) => {
      const user = await this.resolveDskUser(client, profile);
      return {
        id: user.user_id,
        email: profile.email,
        emailVerifiedAt: profile.emailVerifiedAt,
      };
    });
  }

  private validateExternalUser(externalUser: SupabaseAuthenticatedUser): {
    subject: string;
    email: string | null;
    emailVerifiedAt: string | null;
  } {
    if (
      typeof externalUser.id !== "string" ||
      !UUID_PATTERN.test(externalUser.id)
    ) {
      throw new UnauthorizedException("Supabase returned an invalid user id");
    }

    let email: string | null = null;
    if (externalUser.email !== null) {
      if (typeof externalUser.email !== "string") {
        throw new UnauthorizedException(
          "Supabase returned an invalid user profile",
        );
      }
      email = externalUser.email.trim();
      if (email.length === 0 || email.length > 320) {
        throw new UnauthorizedException(
          "Supabase returned an invalid user profile",
        );
      }
    }

    let emailVerifiedAt: string | null = null;
    if (externalUser.email_confirmed_at !== null) {
      if (
        email === null ||
        typeof externalUser.email_confirmed_at !== "string"
      ) {
        throw new UnauthorizedException(
          "Supabase returned an invalid user profile",
        );
      }
      const verifiedAt = new Date(externalUser.email_confirmed_at);
      if (Number.isNaN(verifiedAt.getTime())) {
        throw new UnauthorizedException(
          "Supabase returned an invalid user profile",
        );
      }
      emailVerifiedAt = verifiedAt.toISOString();
    }

    return {
      subject: externalUser.id.toLowerCase(),
      email,
      emailVerifiedAt,
    };
  }

  private async resolveDskUser(
    client: PoolClient,
    profile: {
      subject: string;
      email: string | null;
      emailVerifiedAt: string | null;
    },
  ): Promise<IdentityRecord> {
    const existing = await this.findIdentity(client, profile.subject);
    if (existing) return this.reuseIdentity(client, existing, profile);

    // Only first-use requests need serialization. Ordinary requests for an
    // existing account share-lock its status row and avoid rewriting metadata.
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
      [`${SUPABASE_PROVIDER}:${profile.subject}`],
    );

    const concurrentIdentity = await this.findIdentity(client, profile.subject);
    if (concurrentIdentity) {
      return this.reuseIdentity(client, concurrentIdentity, profile);
    }

    const createdUser = await client.query<{ id: string }>(
      "INSERT INTO public.dsk_users DEFAULT VALUES RETURNING id::text AS id",
    );
    const candidateUser = createdUser.rows[0];
    if (!candidateUser) {
      throw new Error("PostgreSQL did not return the new DSK user id");
    }

    await client.query(
      `INSERT INTO public.dsk_user_identities (
         user_id, provider, provider_subject, email, email_verified_at
       )
       VALUES ($1, $2, $3, $4, $5)`,
      [
        candidateUser.id,
        SUPABASE_PROVIDER,
        profile.subject,
        profile.email,
        profile.emailVerifiedAt,
      ],
    );

    return {
      user_id: candidateUser.id,
      status: "active",
      email: profile.email,
      email_verified_at: profile.emailVerifiedAt
        ? new Date(profile.emailVerifiedAt)
        : null,
    };
  }

  private async findIdentity(
    client: PoolClient,
    subject: string,
  ): Promise<IdentityRecord | null> {
    const result = await client.query<IdentityRecord>(
      `SELECT u.id::text AS user_id, u.status, i.email, i.email_verified_at
       FROM public.dsk_user_identities AS i
       JOIN public.dsk_users AS u ON u.id = i.user_id
       WHERE i.provider = $1 AND i.provider_subject = $2
       FOR SHARE OF u`,
      [SUPABASE_PROVIDER, subject],
    );
    return result.rows[0] ?? null;
  }

  private async reuseIdentity(
    client: PoolClient,
    identity: IdentityRecord,
    profile: {
      subject: string;
      email: string | null;
      emailVerifiedAt: string | null;
    },
  ): Promise<IdentityRecord> {
    this.ensureActive(identity);
    await this.updateIdentityMetadata(client, identity, profile);
    return identity;
  }

  private async updateIdentityMetadata(
    client: PoolClient,
    identity: IdentityRecord,
    profile: {
      subject: string;
      email: string | null;
      emailVerifiedAt: string | null;
    },
  ): Promise<void> {
    const currentVerifiedAt = identity.email_verified_at?.toISOString() ?? null;
    if (
      identity.email === profile.email &&
      currentVerifiedAt === profile.emailVerifiedAt
    ) {
      return;
    }

    await client.query(
      `UPDATE public.dsk_user_identities
       SET email = $3, email_verified_at = $4
       WHERE provider = $1 AND provider_subject = $2`,
      [
        SUPABASE_PROVIDER,
        profile.subject,
        profile.email,
        profile.emailVerifiedAt,
      ],
    );
  }

  private ensureActive(identity: IdentityRecord): void {
    if (identity.status !== "active") {
      throw new ForbiddenException("This DSK account is suspended");
    }
  }
}

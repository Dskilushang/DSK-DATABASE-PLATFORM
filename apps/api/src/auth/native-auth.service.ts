import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { PoolClient } from "pg";
import { DatabaseService } from "../database/database.service";
import {
  createDskToken,
  hashDskToken,
  hashRateLimitSubject,
  isValidDskToken,
} from "./auth-token";
import { AccountMailer } from "./account-mailer";
import { DskAuthSession, DskIdentitySummary, DskPrincipal } from "./auth.types";
import { PasswordHasher } from "./password-hasher";

const NATIVE_PROVIDER = "native";
const ACCESS_TOKEN_TTL = "15 minutes";
const REFRESH_TOKEN_TTL = "30 days";
const ACTION_TOKEN_TTL = "30 minutes";
const LOGIN_RATE_WINDOW = "15 minutes";
const EMAIL_ACTION_RATE_WINDOW = "1 hour";
const MAX_LOGIN_FAILURES = 10;
const MAX_EMAIL_ACTIONS = 3;
const GENERIC_EMAIL_ACTION_MESSAGE =
  "If the account is eligible, instructions will be sent to that address.";

interface NativeIdentityRow {
  id: string;
  user_id: string;
  status: "active" | "suspended";
  identity_status: "active" | "revoked";
  email: string;
  email_verified_at: Date | null;
  password_hash: string | null;
}

interface SessionRow {
  id: string;
  access_expires_at: Date | string;
  refresh_expires_at: Date | string;
}

interface RefreshTokenRow {
  id: string;
  session_id: string;
  user_id: string;
  user_status: "active" | "suspended";
  identity_status: "active" | "revoked";
  email: string;
  email_verified_at: Date | null;
  session_revoked_at: Date | null;
  refresh_expires_at: Date | string;
  token_used_at: Date | null;
  token_revoked_at: Date | null;
  token_expired: boolean;
  session_expired: boolean;
}

interface IdentityProfile {
  provider: string;
  subject: string;
  email: string | null;
  emailVerifiedAt: string | null;
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function asIso(value: Date | string): string {
  return value instanceof Date
    ? value.toISOString()
    : new Date(value).toISOString();
}

function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  return (error as { code?: unknown }).code === "23505";
}

function mapIdentity(row: {
  id: string;
  provider: string;
  email: string | null;
  email_verified_at: Date | null;
  created_at: Date;
}): DskIdentitySummary {
  return {
    id: row.id,
    provider: row.provider,
    email: row.email,
    emailVerifiedAt: row.email_verified_at?.toISOString() ?? null,
    createdAt: row.created_at.toISOString(),
  };
}

@Injectable()
export class NativeAuthService {
  constructor(
    private readonly database: DatabaseService,
    private readonly passwords: PasswordHasher,
    private readonly mailer: AccountMailer,
  ) {}

  async register(
    emailInput: string,
    password: string,
  ): Promise<{ message: string }> {
    const email = normalizeEmail(emailInput);
    this.assertEmail(email);
    this.assertPassword(password);

    if (!(await this.recordEmailAction(email, "verification"))) {
      return { message: GENERIC_EMAIL_ACTION_MESSAGE };
    }
    if (!this.mailer.isConfigured) {
      throw new ServiceUnavailableException(
        "Native account email delivery is not configured",
      );
    }

    const passwordHash = await this.passwords.hash(password);
    const verificationToken = createDskToken("verify");
    let shouldSend = false;

    try {
      shouldSend = await this.database.transaction(async (client) => {
        await client.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
          [`${NATIVE_PROVIDER}:${email}`],
        );
        const existing = await client.query<{
          id: string;
          user_id: string;
          status: "active" | "revoked";
          email_verified_at: Date | null;
        }>(
          `SELECT id::text AS id, user_id::text AS user_id,
                  status, email_verified_at
           FROM public.dsk_user_identities
           WHERE provider = $1 AND provider_subject = $2
           FOR UPDATE`,
          [NATIVE_PROVIDER, email],
        );
        const identity = existing.rows[0];

        if (identity) {
          if (identity.status === "revoked" || identity.email_verified_at) {
            return false;
          }
          await this.insertActionToken(
            client,
            identity.id,
            "verify_email",
            verificationToken,
          );
          return true;
        }

        const user = await client.query<{ id: string }>(
          "INSERT INTO public.dsk_users DEFAULT VALUES RETURNING id::text AS id",
        );
        const userId = user.rows[0]?.id;
        if (!userId)
          throw new Error("PostgreSQL did not return the new DSK user");

        const insertedIdentity = await client.query<{ id: string }>(
          `INSERT INTO public.dsk_user_identities (
             user_id, provider, provider_subject, email
           ) VALUES ($1, $2, $3, $3)
           RETURNING id::text AS id`,
          [userId, NATIVE_PROVIDER, email],
        );
        const identityId = insertedIdentity.rows[0]?.id;
        if (!identityId) {
          throw new Error("PostgreSQL did not return the native identity");
        }

        await client.query(
          `INSERT INTO public.dsk_user_password_credentials (user_id, password_hash)
           VALUES ($1, $2)`,
          [userId, passwordHash],
        );
        await this.insertActionToken(
          client,
          identityId,
          "verify_email",
          verificationToken,
        );
        return true;
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      return { message: GENERIC_EMAIL_ACTION_MESSAGE };
    }

    if (shouldSend) {
      try {
        await this.mailer.sendEmailVerification(email, verificationToken);
      } catch {
        // Do not expose whether an address was newly registered. The user can
        // request another verification message after the mail transport recovers.
      }
    }
    return { message: GENERIC_EMAIL_ACTION_MESSAGE };
  }

  async verifyEmail(
    token: string,
    password: string,
  ): Promise<{ verified: true }> {
    if (!isValidDskToken(token, "verify")) {
      throw new BadRequestException("Verification token is invalid or expired");
    }
    this.assertPassword(password);

    const eligible = await this.database.transaction(async (client) => {
      const result = await client.query<{ valid: boolean }>(
        `SELECT EXISTS (
           SELECT 1
           FROM public.dsk_auth_action_tokens AS t
           JOIN public.dsk_user_identities AS i ON i.id = t.identity_id
           JOIN public.dsk_users AS u ON u.id = i.user_id
           JOIN public.dsk_user_password_credentials AS c ON c.user_id = u.id
           WHERE t.token_hash = $1 AND t.purpose = 'verify_email'
             AND t.consumed_at IS NULL AND t.expires_at > now()
             AND i.status = 'active' AND i.email_verified_at IS NULL
             AND u.status = 'active'
         ) AS valid`,
        [hashDskToken(token)],
      );
      return result.rows[0]?.valid === true;
    });
    if (!eligible) {
      throw new BadRequestException("Verification token is invalid or expired");
    }
    if (
      !(await this.recordRateLimitedAction(
        "verification",
        token,
        MAX_EMAIL_ACTIONS,
        EMAIL_ACTION_RATE_WINDOW,
      ))
    ) {
      throw new HttpException(
        "Too many email-verification attempts",
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const passwordHash = await this.passwords.hash(password);
    const verified = await this.database.transaction(async (client) => {
      const candidateResult = await client.query<{
        token_id: string;
        identity_id: string;
        user_id: string;
      }>(
        `SELECT t.id::text AS token_id, t.identity_id::text AS identity_id,
                i.user_id::text AS user_id
         FROM public.dsk_auth_action_tokens AS t
         JOIN public.dsk_user_identities AS i ON i.id = t.identity_id
         WHERE t.token_hash = $1 AND t.purpose = 'verify_email'`,
        [hashDskToken(token)],
      );
      const candidate = candidateResult.rows[0];
      if (!candidate) return false;

      const userResult = await client.query<{
        status: "active" | "suspended";
      }>(`SELECT status FROM public.dsk_users WHERE id = $1 FOR UPDATE`, [
        candidate.user_id,
      ]);
      if (userResult.rows[0]?.status !== "active") return false;

      const identityResult = await client.query<{
        status: "active" | "revoked";
        email_verified_at: Date | null;
      }>(
        `SELECT status, email_verified_at
         FROM public.dsk_user_identities
         WHERE id = $1 AND user_id = $2
         FOR UPDATE`,
        [candidate.identity_id, candidate.user_id],
      );
      const identity = identityResult.rows[0];
      if (
        !identity ||
        identity.status !== "active" ||
        identity.email_verified_at
      ) {
        return false;
      }

      const credentialResult = await client.query<{ user_id: string }>(
        `SELECT user_id::text AS user_id
         FROM public.dsk_user_password_credentials
         WHERE user_id = $1
         FOR UPDATE`,
        [candidate.user_id],
      );
      if (!credentialResult.rows[0]) return false;

      const tokenResult = await client.query<{
        consumed_at: Date | null;
        not_expired: boolean;
      }>(
        `SELECT consumed_at, expires_at > now() AS not_expired
         FROM public.dsk_auth_action_tokens
         WHERE id = $1 AND identity_id = $2 AND purpose = 'verify_email'
         FOR UPDATE`,
        [candidate.token_id, candidate.identity_id],
      );
      const action = tokenResult.rows[0];
      if (!action || action.consumed_at || !action.not_expired) return false;

      const identityUpdate = await client.query(
        `UPDATE public.dsk_user_identities
         SET email_verified_at = now()
         WHERE id = $1 AND status = 'active' AND email_verified_at IS NULL`,
        [candidate.identity_id],
      );
      if (identityUpdate.rowCount !== 1) return false;

      const credentialUpdate = await client.query(
        `UPDATE public.dsk_user_password_credentials
         SET password_hash = $2, password_changed_at = now()
         WHERE user_id = $1`,
        [candidate.user_id, passwordHash],
      );
      if (credentialUpdate.rowCount !== 1) {
        throw new Error(
          "PostgreSQL did not update the native password credential",
        );
      }

      const tokenUpdate = await client.query(
        `UPDATE public.dsk_auth_action_tokens
         SET consumed_at = now()
         WHERE id = $1 AND consumed_at IS NULL`,
        [candidate.token_id],
      );
      if (tokenUpdate.rowCount !== 1) {
        throw new Error("PostgreSQL did not consume the verification token");
      }
      return true;
    });

    if (!verified) {
      throw new BadRequestException("Verification token is invalid or expired");
    }
    return { verified: true };
  }

  async requestEmailVerification(
    emailInput: string,
  ): Promise<{ message: string }> {
    const email = normalizeEmail(emailInput);
    this.assertEmail(email);
    if (!(await this.recordEmailAction(email, "verification"))) {
      return { message: GENERIC_EMAIL_ACTION_MESSAGE };
    }
    if (!this.mailer.isConfigured) {
      throw new ServiceUnavailableException(
        "Native account email delivery is not configured",
      );
    }

    const token = createDskToken("verify");
    const identityId = await this.database.transaction(async (client) => {
      const candidateResult = await client.query<{
        id: string;
        user_id: string;
      }>(
        `SELECT id::text AS id, user_id::text AS user_id
         FROM public.dsk_user_identities
         WHERE provider = $1 AND provider_subject = $2`,
        [NATIVE_PROVIDER, email],
      );
      const candidate = candidateResult.rows[0];
      if (!candidate) return null;

      const userResult = await client.query<{
        status: "active" | "suspended";
      }>(`SELECT status FROM public.dsk_users WHERE id = $1 FOR UPDATE`, [
        candidate.user_id,
      ]);
      if (userResult.rows[0]?.status !== "active") return null;

      const identityResult = await client.query<{
        id: string;
        status: "active" | "revoked";
        email_verified_at: Date | null;
      }>(
        `SELECT id::text AS id, status, email_verified_at
         FROM public.dsk_user_identities
         WHERE id = $1 AND user_id = $2
         FOR UPDATE`,
        [candidate.id, candidate.user_id],
      );
      const identity = identityResult.rows[0];
      if (
        !identity ||
        identity.status !== "active" ||
        identity.email_verified_at
      ) {
        return null;
      }
      await this.insertActionToken(client, identity.id, "verify_email", token);
      return identity.id;
    });

    if (identityId) {
      try {
        await this.mailer.sendEmailVerification(email, token);
      } catch {
        // Responses are deliberately indistinguishable for unknown addresses.
      }
    }
    return { message: GENERIC_EMAIL_ACTION_MESSAGE };
  }

  async login(emailInput: string, password: string): Promise<DskAuthSession> {
    const email = normalizeEmail(emailInput);
    this.assertEmail(email);
    if (await this.isRateLimited("login", email)) {
      throw new HttpException(
        "Too many sign-in attempts",
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const result = await this.database.transaction(async (client) =>
      client.query<NativeIdentityRow>(
        `SELECT i.id::text AS id, i.user_id::text AS user_id,
                u.status, i.status AS identity_status, i.email,
                i.email_verified_at, c.password_hash
         FROM public.dsk_user_identities AS i
         JOIN public.dsk_users AS u ON u.id = i.user_id
         LEFT JOIN public.dsk_user_password_credentials AS c
           ON c.user_id = u.id
         WHERE i.provider = $1 AND i.provider_subject = $2`,
        [NATIVE_PROVIDER, email],
      ),
    );
    const identity = result.rows[0];
    const passwordMatches = await this.passwords.verifyOrDummy(
      password,
      identity?.password_hash ?? null,
    );

    if (
      !identity ||
      !passwordMatches ||
      identity.status !== "active" ||
      identity.identity_status !== "active" ||
      !identity.email_verified_at
    ) {
      const limited = await this.recordLoginFailure(email);
      if (limited) {
        throw new HttpException(
          "Too many sign-in attempts",
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      throw new UnauthorizedException("Invalid email or password");
    }

    const accessToken = createDskToken("access");
    const refreshToken = createDskToken("refresh");
    const session = await this.database.transaction(async (client) => {
      const user = await client.query<{
        status: "active" | "suspended";
      }>(`SELECT status FROM public.dsk_users WHERE id = $1 FOR SHARE`, [
        identity.user_id,
      ]);
      if (user.rows[0]?.status !== "active") return null;

      const current = await client.query<{
        id: string;
        user_id: string;
        identity_status: "active" | "revoked";
        email: string;
        email_verified_at: Date | null;
      }>(
        `SELECT id::text AS id, user_id::text AS user_id,
                status AS identity_status, email, email_verified_at
         FROM public.dsk_user_identities
         WHERE id = $1 AND user_id = $2
         FOR SHARE`,
        [identity.id, identity.user_id],
      );
      const currentIdentity = current.rows[0];
      if (
        !currentIdentity ||
        currentIdentity.identity_status !== "active" ||
        !currentIdentity.email_verified_at
      ) {
        return null;
      }

      const credential = await client.query<{ password_hash: string }>(
        `SELECT password_hash
         FROM public.dsk_user_password_credentials
         WHERE user_id = $1
         FOR SHARE`,
        [identity.user_id],
      );
      if (credential.rows[0]?.password_hash !== identity.password_hash) {
        return null;
      }

      return this.insertSession(
        client,
        currentIdentity.user_id,
        currentIdentity.email,
        currentIdentity.email_verified_at,
        accessToken,
        refreshToken,
      );
    });

    if (!session) {
      const limited = await this.recordLoginFailure(email);
      if (limited) {
        throw new HttpException(
          "Too many sign-in attempts",
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      throw new UnauthorizedException("Invalid email or password");
    }

    await this.clearRateLimit("login", email);
    return session;
  }

  async refresh(refreshToken: string): Promise<DskAuthSession> {
    if (!isValidDskToken(refreshToken, "refresh")) {
      throw new UnauthorizedException("Refresh token is invalid or expired");
    }

    const accessToken = createDskToken("access");
    const nextRefreshToken = createDskToken("refresh");
    const refreshed = await this.database.transaction(async (client) => {
      const candidateResult = await client.query<{
        id: string;
        session_id: string;
      }>(
        `SELECT id::text AS id, session_id::text AS session_id
         FROM public.dsk_session_refresh_tokens
         WHERE token_hash = $1`,
        [hashDskToken(refreshToken)],
      );
      const candidate = candidateResult.rows[0];
      if (!candidate) return null;

      // Session rows are locked before refresh-token rows throughout the auth
      // service, including logout and identity unlinking.
      const sessionResult = await client.query<{
        id: string;
        user_id: string;
        revoked_at: Date | null;
        refresh_expires_at: Date | string;
        session_expired: boolean;
      }>(
        `SELECT id::text AS id, user_id::text AS user_id, revoked_at,
                refresh_expires_at, refresh_expires_at <= now() AS session_expired
         FROM public.dsk_sessions
         WHERE id = $1
         FOR UPDATE`,
        [candidate.session_id],
      );
      const session = sessionResult.rows[0];
      if (!session) return null;

      const tokenResult = await client.query<{
        id: string;
        session_id: string;
        used_at: Date | null;
        revoked_at: Date | null;
        token_expired: boolean;
      }>(
        `SELECT id::text AS id, session_id::text AS session_id,
                used_at, revoked_at, expires_at <= now() AS token_expired
         FROM public.dsk_session_refresh_tokens
         WHERE id = $1 AND session_id = $2
         FOR UPDATE`,
        [candidate.id, candidate.session_id],
      );
      const token = tokenResult.rows[0];
      if (!token) return null;

      const identityResult = await client.query<{
        user_status: "active" | "suspended";
        identity_status: "active" | "revoked";
        email: string;
        email_verified_at: Date | null;
      }>(
        `SELECT u.status AS user_status, i.status AS identity_status,
                i.email, i.email_verified_at
         FROM public.dsk_users AS u
         JOIN public.dsk_user_identities AS i
           ON i.user_id = u.id AND i.provider = $2 AND i.status = 'active'
         WHERE u.id = $1
         ORDER BY i.created_at
         LIMIT 1`,
        [session.user_id, NATIVE_PROVIDER],
      );
      const identity = identityResult.rows[0];
      if (!identity) return null;

      const current: RefreshTokenRow = {
        id: token.id,
        session_id: session.id,
        user_id: session.user_id,
        user_status: identity.user_status,
        identity_status: identity.identity_status,
        email: identity.email,
        email_verified_at: identity.email_verified_at,
        session_revoked_at: session.revoked_at,
        refresh_expires_at: session.refresh_expires_at,
        token_used_at: token.used_at,
        token_revoked_at: token.revoked_at,
        token_expired: token.token_expired,
        session_expired: session.session_expired,
      };

      if (current.token_used_at) {
        await this.revokeSessionInTransaction(client, current.session_id);
        return null;
      }
      if (
        current.token_revoked_at ||
        current.session_revoked_at ||
        current.token_expired ||
        current.session_expired ||
        current.user_status !== "active" ||
        current.identity_status !== "active" ||
        !current.email_verified_at
      ) {
        await this.revokeSessionInTransaction(client, current.session_id);
        return null;
      }

      const tokenUpdate = await client.query(
        `UPDATE public.dsk_session_refresh_tokens
         SET used_at = now()
         WHERE id = $1 AND used_at IS NULL AND revoked_at IS NULL`,
        [current.id],
      );
      if (tokenUpdate.rowCount !== 1) {
        throw new Error("PostgreSQL did not rotate the refresh token");
      }
      const refreshedSession = await client.query<SessionRow>(
        `UPDATE public.dsk_sessions
         SET access_token_hash = $2,
             access_expires_at = now() + interval '${ACCESS_TOKEN_TTL}',
             last_used_at = now()
         WHERE id = $1 AND revoked_at IS NULL
         RETURNING id::text AS id, access_expires_at, refresh_expires_at`,
        [current.session_id, hashDskToken(accessToken)],
      );
      const updatedSession = refreshedSession.rows[0];
      if (!updatedSession) return null;

      await client.query(
        `INSERT INTO public.dsk_session_refresh_tokens (
           session_id, token_hash, expires_at
         ) VALUES ($1, $2, $3)`,
        [
          current.session_id,
          hashDskToken(nextRefreshToken),
          current.refresh_expires_at,
        ],
      );
      return this.sessionResponse(
        current.user_id,
        current.email,
        current.email_verified_at,
        accessToken,
        nextRefreshToken,
        updatedSession,
      );
    });

    if (!refreshed) {
      throw new UnauthorizedException("Refresh token is invalid or expired");
    }
    return refreshed;
  }

  async authenticateAccessToken(accessToken: string): Promise<DskPrincipal> {
    if (!isValidDskToken(accessToken, "access")) {
      throw new UnauthorizedException("Invalid or expired bearer token");
    }

    return this.database.transaction(async (client) => {
      const result = await client.query<{
        session_id: string;
        user_id: string;
        email: string;
        email_verified_at: Date;
      }>(
        `SELECT s.id::text AS session_id, u.id::text AS user_id,
                i.email, i.email_verified_at
         FROM public.dsk_sessions AS s
         JOIN public.dsk_users AS u ON u.id = s.user_id
         JOIN public.dsk_user_identities AS i
           ON i.user_id = u.id AND i.provider = $2 AND i.status = 'active'
         WHERE s.access_token_hash = $1
           AND s.access_expires_at > now()
           AND s.revoked_at IS NULL
           AND u.status = 'active'
           AND i.email_verified_at IS NOT NULL
         LIMIT 1`,
        [hashDskToken(accessToken), NATIVE_PROVIDER],
      );
      const session = result.rows[0];
      if (!session) {
        throw new UnauthorizedException("Invalid or expired bearer token");
      }
      await client.query(
        `UPDATE public.dsk_sessions
         SET last_used_at = now()
         WHERE id = $1 AND last_used_at < now() - interval '5 minutes'`,
        [session.session_id],
      );
      return {
        id: session.user_id,
        email: session.email,
        emailVerifiedAt: session.email_verified_at.toISOString(),
        authProvider: "native",
        sessionId: session.session_id,
      };
    });
  }

  async requestPasswordRecovery(
    emailInput: string,
  ): Promise<{ message: string }> {
    const email = normalizeEmail(emailInput);
    this.assertEmail(email);
    if (!(await this.recordEmailAction(email, "password_recovery"))) {
      return { message: GENERIC_EMAIL_ACTION_MESSAGE };
    }
    if (!this.mailer.isConfigured) {
      throw new ServiceUnavailableException(
        "Native account email delivery is not configured",
      );
    }

    const token = createDskToken("password");
    const identityId = await this.database.transaction(async (client) => {
      const candidateResult = await client.query<{
        id: string;
        user_id: string;
      }>(
        `SELECT id::text AS id, user_id::text AS user_id
         FROM public.dsk_user_identities
         WHERE provider = $1 AND provider_subject = $2`,
        [NATIVE_PROVIDER, email],
      );
      const candidate = candidateResult.rows[0];
      if (!candidate) return null;

      const userResult = await client.query<{
        status: "active" | "suspended";
      }>(`SELECT status FROM public.dsk_users WHERE id = $1 FOR UPDATE`, [
        candidate.user_id,
      ]);
      if (userResult.rows[0]?.status !== "active") return null;

      const identityResult = await client.query<{
        id: string;
        status: "active" | "revoked";
        email_verified_at: Date | null;
      }>(
        `SELECT id::text AS id, status, email_verified_at
         FROM public.dsk_user_identities
         WHERE id = $1 AND user_id = $2
         FOR UPDATE`,
        [candidate.id, candidate.user_id],
      );
      const identity = identityResult.rows[0];
      if (
        !identity ||
        identity.status !== "active" ||
        !identity.email_verified_at
      ) {
        return null;
      }

      const credentialResult = await client.query<{ user_id: string }>(
        `SELECT user_id::text AS user_id
         FROM public.dsk_user_password_credentials
         WHERE user_id = $1
         FOR UPDATE`,
        [candidate.user_id],
      );
      if (!credentialResult.rows[0]) return null;

      await this.insertActionToken(
        client,
        identity.id,
        "password_recovery",
        token,
      );
      return identity.id;
    });

    if (identityId) {
      try {
        await this.mailer.sendPasswordRecovery(email, token);
      } catch {
        // Keep the response identical for unknown and known email addresses.
      }
    }
    return { message: GENERIC_EMAIL_ACTION_MESSAGE };
  }

  async resetPassword(
    token: string,
    newPassword: string,
  ): Promise<{ passwordReset: true }> {
    if (!isValidDskToken(token, "password")) {
      throw new BadRequestException(
        "Password recovery token is invalid or expired",
      );
    }
    this.assertPassword(newPassword);
    const eligible = await this.database.transaction(async (client) => {
      const result = await client.query<{ valid: boolean }>(
        `SELECT EXISTS (
           SELECT 1
           FROM public.dsk_auth_action_tokens AS t
           JOIN public.dsk_user_identities AS i ON i.id = t.identity_id
           JOIN public.dsk_users AS u ON u.id = i.user_id
           JOIN public.dsk_user_password_credentials AS c ON c.user_id = u.id
           WHERE t.token_hash = $1 AND t.purpose = 'password_recovery'
             AND t.consumed_at IS NULL AND t.expires_at > now()
             AND i.status = 'active' AND u.status = 'active'
         ) AS valid`,
        [hashDskToken(token)],
      );
      return result.rows[0]?.valid === true;
    });
    if (!eligible) {
      throw new BadRequestException(
        "Password recovery token is invalid or expired",
      );
    }
    if (
      !(await this.recordRateLimitedAction(
        "password_recovery",
        token,
        MAX_EMAIL_ACTIONS,
        EMAIL_ACTION_RATE_WINDOW,
      ))
    ) {
      throw new HttpException(
        "Too many password reset attempts",
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const passwordHash = await this.passwords.hash(newPassword);

    const reset = await this.database.transaction(async (client) => {
      const candidateResult = await client.query<{
        token_id: string;
        identity_id: string;
        user_id: string;
      }>(
        `SELECT t.id::text AS token_id, t.identity_id::text AS identity_id,
                i.user_id::text AS user_id
         FROM public.dsk_auth_action_tokens AS t
         JOIN public.dsk_user_identities AS i ON i.id = t.identity_id
         WHERE t.token_hash = $1 AND t.purpose = 'password_recovery'`,
        [hashDskToken(token)],
      );
      const candidate = candidateResult.rows[0];
      if (!candidate) return null;

      const userResult = await client.query<{
        status: "active" | "suspended";
      }>(`SELECT status FROM public.dsk_users WHERE id = $1 FOR UPDATE`, [
        candidate.user_id,
      ]);
      if (userResult.rows[0]?.status !== "active") return null;

      const identityResult = await client.query<{
        status: "active" | "revoked";
        email: string;
      }>(
        `SELECT status, email
         FROM public.dsk_user_identities
         WHERE id = $1 AND user_id = $2
         FOR UPDATE`,
        [candidate.identity_id, candidate.user_id],
      );
      const identity = identityResult.rows[0];
      if (!identity || identity.status !== "active") return null;

      const credentialResult = await client.query<{ user_id: string }>(
        `SELECT user_id::text AS user_id
         FROM public.dsk_user_password_credentials
         WHERE user_id = $1
         FOR UPDATE`,
        [candidate.user_id],
      );
      if (!credentialResult.rows[0]) return null;

      const tokenResult = await client.query<{
        consumed_at: Date | null;
        not_expired: boolean;
      }>(
        `SELECT consumed_at, expires_at > now() AS not_expired
         FROM public.dsk_auth_action_tokens
         WHERE id = $1 AND identity_id = $2 AND purpose = 'password_recovery'
         FOR UPDATE`,
        [candidate.token_id, candidate.identity_id],
      );
      const action = tokenResult.rows[0];
      if (!action || action.consumed_at || !action.not_expired) return null;

      const tokenUpdate = await client.query(
        `UPDATE public.dsk_auth_action_tokens SET consumed_at = now()
         WHERE id = $1 AND consumed_at IS NULL`,
        [candidate.token_id],
      );
      if (tokenUpdate.rowCount !== 1) {
        throw new Error("PostgreSQL did not consume the password token");
      }
      const credentialUpdate = await client.query(
        `UPDATE public.dsk_user_password_credentials
         SET password_hash = $2, password_changed_at = now()
         WHERE user_id = $1`,
        [candidate.user_id, passwordHash],
      );
      if (credentialUpdate.rowCount !== 1) {
        throw new Error(
          "PostgreSQL did not update the native password credential",
        );
      }
      await this.revokeAllSessionsInTransaction(client, candidate.user_id);
      await client.query(
        `DELETE FROM public.dsk_auth_rate_limits
         WHERE action = 'login' AND subject_hash = $1`,
        [hashRateLimitSubject(normalizeEmail(identity.email))],
      );
      return true;
    });

    if (!reset) {
      throw new BadRequestException(
        "Password recovery token is invalid or expired",
      );
    }
    return { passwordReset: true };
  }

  async logout(sessionId: string | undefined): Promise<void> {
    if (!sessionId) return;
    await this.database.transaction(async (client) =>
      this.revokeSessionInTransaction(client, sessionId),
    );
  }

  async logoutAll(userId: string): Promise<{ revoked: true }> {
    await this.database.transaction(async (client) =>
      this.revokeAllSessionsInTransaction(client, userId),
    );
    return { revoked: true };
  }

  async listIdentities(userId: string): Promise<DskIdentitySummary[]> {
    return this.database.transaction(async (client) => {
      const result = await client.query<{
        id: string;
        provider: string;
        email: string | null;
        email_verified_at: Date | null;
        created_at: Date;
      }>(
        `SELECT id::text AS id, provider, email, email_verified_at, created_at
         FROM public.dsk_user_identities
         WHERE user_id = $1 AND status = 'active'
         ORDER BY created_at, id`,
        [userId],
      );
      return result.rows.map(mapIdentity);
    });
  }

  async linkNativeIdentity(
    userId: string,
    emailInput: string,
    password: string,
    verifiedPrincipalEmail: string | null,
    emailVerifiedAt: string | null,
  ): Promise<DskIdentitySummary> {
    const email = normalizeEmail(emailInput);
    this.assertEmail(email);
    this.assertPassword(password);
    if (
      !verifiedPrincipalEmail ||
      !emailVerifiedAt ||
      normalizeEmail(verifiedPrincipalEmail) !== email
    ) {
      throw new ForbiddenException(
        "Linking a native password requires proof of control of that verified email address",
      );
    }
    const passwordHash = await this.passwords.hash(password);

    return this.database.transaction(async (client) => {
      const user = await client.query<{ status: "active" | "suspended" }>(
        `SELECT status FROM public.dsk_users WHERE id = $1 FOR UPDATE`,
        [userId],
      );
      if (user.rows[0]?.status !== "active") {
        throw new ForbiddenException("This DSK account cannot link identities");
      }

      await client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [`${NATIVE_PROVIDER}:${email}`],
      );
      const subjectIdentity = await client.query<{
        id: string;
        user_id: string;
        status: "active" | "revoked";
        provider: string;
        email: string | null;
        email_verified_at: Date | null;
        created_at: Date;
      }>(
        `SELECT id::text AS id, user_id::text AS user_id, status,
                provider, email, email_verified_at, created_at
         FROM public.dsk_user_identities
         WHERE provider = $1 AND provider_subject = $2
         FOR UPDATE`,
        [NATIVE_PROVIDER, email],
      );
      let identity = subjectIdentity.rows[0];
      if (identity && identity.user_id !== userId) {
        throw new ConflictException(
          "That native identity is already linked to another DSK account",
        );
      }
      if (identity?.status === "active") {
        throw new ConflictException(
          "A native password is already linked to this account",
        );
      }

      const credential = await client.query(
        `SELECT 1 FROM public.dsk_user_password_credentials WHERE user_id = $1`,
        [userId],
      );
      if (credential.rowCount) {
        throw new ConflictException(
          "A native password is already linked to this account",
        );
      }

      if (identity) {
        await client.query(
          `UPDATE public.dsk_user_identities
           SET status = 'active', email = $3, email_verified_at = now()
           WHERE id = $1 AND user_id = $2`,
          [identity.id, userId, email],
        );
        identity = {
          ...identity,
          status: "active",
          email,
          email_verified_at: new Date(),
        };
      } else {
        const inserted = await client.query<{ id: string; created_at: Date }>(
          `INSERT INTO public.dsk_user_identities (
             user_id, provider, provider_subject, email, email_verified_at
           ) VALUES ($1, $2, $3, $3, now())
           RETURNING id::text AS id, created_at`,
          [userId, NATIVE_PROVIDER, email],
        );
        const created = inserted.rows[0];
        if (!created)
          throw new Error("PostgreSQL did not return the native identity");
        identity = {
          id: created.id,
          user_id: userId,
          status: "active",
          provider: NATIVE_PROVIDER,
          email,
          email_verified_at: new Date(),
          created_at: created.created_at,
        };
      }

      await client.query(
        `INSERT INTO public.dsk_user_password_credentials (user_id, password_hash)
         VALUES ($1, $2)`,
        [userId, passwordHash],
      );
      return mapIdentity(identity);
    });
  }

  async linkExternalIdentity(
    userId: string,
    profile: IdentityProfile,
  ): Promise<DskIdentitySummary> {
    if (!/^[a-z][a-z0-9_-]{0,31}$/.test(profile.provider)) {
      throw new BadRequestException("Identity provider is invalid");
    }
    if (!profile.subject || profile.subject.length > 255) {
      throw new BadRequestException("External identity subject is invalid");
    }

    return this.database.transaction(async (client) => {
      const user = await client.query<{ status: "active" | "suspended" }>(
        `SELECT status FROM public.dsk_users WHERE id = $1 FOR UPDATE`,
        [userId],
      );
      if (user.rows[0]?.status !== "active") {
        throw new ForbiddenException("This DSK account cannot link identities");
      }

      await client.query(
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [`${profile.provider}:${profile.subject}`],
      );
      const existing = await client.query<{
        id: string;
        user_id: string;
        status: "active" | "revoked";
        provider: string;
        email: string | null;
        email_verified_at: Date | null;
        created_at: Date;
      }>(
        `SELECT id::text AS id, user_id::text AS user_id, status,
                provider, email, email_verified_at, created_at
         FROM public.dsk_user_identities
         WHERE provider = $1 AND provider_subject = $2
         FOR UPDATE`,
        [profile.provider, profile.subject],
      );
      const identity = existing.rows[0];
      if (identity && identity.user_id !== userId) {
        throw new ConflictException(
          "That external identity is already linked to another DSK account",
        );
      }

      const verifiedAt = profile.emailVerifiedAt
        ? new Date(profile.emailVerifiedAt)
        : null;
      if (identity) {
        await client.query(
          `UPDATE public.dsk_user_identities
           SET status = 'active', email = $3, email_verified_at = $4
           WHERE id = $1 AND user_id = $2`,
          [identity.id, userId, profile.email, verifiedAt],
        );
        return mapIdentity({
          ...identity,
          email: profile.email,
          email_verified_at: verifiedAt,
        });
      }

      const inserted = await client.query<{
        id: string;
        provider: string;
        email: string | null;
        email_verified_at: Date | null;
        created_at: Date;
      }>(
        `INSERT INTO public.dsk_user_identities (
           user_id, provider, provider_subject, email, email_verified_at
         ) VALUES ($1, $2, $3, $4, $5)
         RETURNING id::text AS id, provider, email, email_verified_at, created_at`,
        [userId, profile.provider, profile.subject, profile.email, verifiedAt],
      );
      const result = inserted.rows[0];
      if (!result)
        throw new Error("PostgreSQL did not return the linked identity");
      return mapIdentity(result);
    });
  }

  async unlinkIdentity(userId: string, identityId: string): Promise<void> {
    await this.database.transaction(async (client) => {
      // Lock the account before its identities, matching both link paths so
      // concurrent mutations cannot remove the final usable sign-in method.
      const user = await client.query<{ id: string }>(
        `SELECT id::text AS id FROM public.dsk_users WHERE id = $1 FOR UPDATE`,
        [userId],
      );
      if (!user.rows[0]) throw new NotFoundException("Identity not found");

      const result = await client.query<{
        id: string;
        provider: string;
        status: "active" | "revoked";
      }>(
        `SELECT id::text AS id, provider, status
         FROM public.dsk_user_identities
         WHERE id = $1 AND user_id = $2
         FOR UPDATE`,
        [identityId, userId],
      );
      const identity = result.rows[0];
      if (!identity || identity.status !== "active") {
        throw new NotFoundException("Identity not found");
      }

      const alternative = await client.query<{ has_alternative: boolean }>(
        `SELECT (
           EXISTS (
             SELECT 1 FROM public.dsk_user_identities AS other
             WHERE other.user_id = $1 AND other.id <> $2
               AND other.status = 'active'
               AND (other.provider <> $3 OR EXISTS (
                 SELECT 1 FROM public.dsk_user_password_credentials AS c
                 WHERE c.user_id = $1
               ))
           )
         ) AS has_alternative`,
        [userId, identityId, NATIVE_PROVIDER],
      );
      if (!alternative.rows[0]?.has_alternative) {
        throw new ConflictException(
          "At least one usable sign-in identity must remain linked",
        );
      }

      await client.query(
        `UPDATE public.dsk_user_identities SET status = 'revoked'
         WHERE id = $1 AND user_id = $2`,
        [identityId, userId],
      );
      if (identity.provider === NATIVE_PROVIDER) {
        await client.query(
          `DELETE FROM public.dsk_user_password_credentials WHERE user_id = $1`,
          [userId],
        );
      }
      await client.query(
        `UPDATE public.dsk_auth_action_tokens SET consumed_at = COALESCE(consumed_at, now())
         WHERE identity_id = $1 AND consumed_at IS NULL`,
        [identityId],
      );
      await this.revokeAllSessionsInTransaction(client, userId);
    });
  }

  private async insertSession(
    client: PoolClient,
    userId: string,
    email: string,
    emailVerifiedAt: Date,
    accessToken: string,
    refreshToken: string,
  ): Promise<DskAuthSession> {
    const result = await client.query<SessionRow>(
      `INSERT INTO public.dsk_sessions (
         user_id, access_token_hash, access_expires_at, refresh_expires_at
       ) VALUES (
         $1, $2, now() + interval '${ACCESS_TOKEN_TTL}',
         now() + interval '${REFRESH_TOKEN_TTL}'
       )
       RETURNING id::text AS id, access_expires_at, refresh_expires_at`,
      [userId, hashDskToken(accessToken)],
    );
    const session = result.rows[0];
    if (!session) throw new Error("PostgreSQL did not return the DSK session");

    await client.query(
      `INSERT INTO public.dsk_session_refresh_tokens (session_id, token_hash, expires_at)
       VALUES ($1, $2, $3)`,
      [session.id, hashDskToken(refreshToken), session.refresh_expires_at],
    );
    return this.sessionResponse(
      userId,
      email,
      emailVerifiedAt,
      accessToken,
      refreshToken,
      session,
    );
  }

  private sessionResponse(
    userId: string,
    email: string,
    emailVerifiedAt: Date | string,
    accessToken: string,
    refreshToken: string,
    session: SessionRow,
  ): DskAuthSession {
    return {
      user: {
        id: userId,
        email,
        emailVerifiedAt: asIso(emailVerifiedAt),
      },
      tokenType: "Bearer",
      accessToken,
      accessTokenExpiresAt: asIso(session.access_expires_at),
      refreshToken,
      refreshTokenExpiresAt: asIso(session.refresh_expires_at),
    };
  }

  private async insertActionToken(
    client: PoolClient,
    identityId: string,
    purpose: "verify_email" | "password_recovery",
    token: string,
  ): Promise<void> {
    await client.query(
      `UPDATE public.dsk_auth_action_tokens
       SET consumed_at = now()
       WHERE identity_id = $1 AND purpose = $2 AND consumed_at IS NULL`,
      [identityId, purpose],
    );
    await client.query(
      `INSERT INTO public.dsk_auth_action_tokens (
         identity_id, purpose, token_hash, expires_at
       ) VALUES ($1, $2, $3, now() + interval '${ACTION_TOKEN_TTL}')`,
      [identityId, purpose, hashDskToken(token)],
    );
  }

  private async isRateLimited(
    action: "login",
    email: string,
  ): Promise<boolean> {
    return this.database.transaction(async (client) => {
      const result = await client.query<{ blocked: boolean }>(
        `SELECT blocked_until > now() AS blocked
         FROM public.dsk_auth_rate_limits
         WHERE action = $1 AND subject_hash = $2`,
        [action, hashRateLimitSubject(email)],
      );
      return result.rows[0]?.blocked === true;
    });
  }

  private async recordLoginFailure(email: string): Promise<boolean> {
    return !(await this.recordRateLimitedAction(
      "login",
      email,
      MAX_LOGIN_FAILURES,
      LOGIN_RATE_WINDOW,
    ));
  }

  private async recordEmailAction(
    email: string,
    action: "verification" | "password_recovery",
  ): Promise<boolean> {
    return this.recordRateLimitedAction(
      action,
      email,
      MAX_EMAIL_ACTIONS,
      EMAIL_ACTION_RATE_WINDOW,
    );
  }

  private async recordRateLimitedAction(
    action: "login" | "verification" | "password_recovery",
    subject: string,
    maxAttempts: number,
    window: string,
  ): Promise<boolean> {
    return this.database.transaction(async (client) => {
      const result = await client.query<{ allowed: boolean }>(
        `INSERT INTO public.dsk_auth_rate_limits (
           action, subject_hash, window_started_at, attempts, blocked_until, updated_at
         ) VALUES (
           $1, $2, now(), 1,
           CASE WHEN $3 <= 1 THEN now() + $4::interval ELSE NULL END,
           now()
         )
         ON CONFLICT (action, subject_hash) DO UPDATE SET
           window_started_at = CASE
             WHEN public.dsk_auth_rate_limits.window_started_at <= now() - $4::interval
               THEN now()
             ELSE public.dsk_auth_rate_limits.window_started_at
           END,
           attempts = CASE
             WHEN public.dsk_auth_rate_limits.window_started_at <= now() - $4::interval
               THEN 1
             ELSE public.dsk_auth_rate_limits.attempts + 1
           END,
           blocked_until = CASE
             WHEN public.dsk_auth_rate_limits.window_started_at <= now() - $4::interval
               THEN CASE WHEN $3 <= 1 THEN now() + $4::interval ELSE NULL END
             WHEN public.dsk_auth_rate_limits.attempts + 1 >= $3
               THEN now() + $4::interval
             ELSE NULL
           END,
           updated_at = now()
         WHERE public.dsk_auth_rate_limits.blocked_until IS NULL
            OR public.dsk_auth_rate_limits.blocked_until <= now()
         RETURNING attempts <= $3 AS allowed`,
        [action, hashRateLimitSubject(subject), maxAttempts, window],
      );
      return result.rows[0]?.allowed === true;
    });
  }

  private async clearRateLimit(action: "login", email: string): Promise<void> {
    await this.database.transaction(async (client) => {
      await client.query(
        `DELETE FROM public.dsk_auth_rate_limits
         WHERE action = $1 AND subject_hash = $2`,
        [action, hashRateLimitSubject(email)],
      );
    });
  }

  private async revokeSessionInTransaction(
    client: PoolClient,
    sessionId: string,
  ): Promise<void> {
    await client.query(
      `UPDATE public.dsk_sessions SET revoked_at = COALESCE(revoked_at, now())
       WHERE id = $1`,
      [sessionId],
    );
    await client.query(
      `UPDATE public.dsk_session_refresh_tokens
       SET revoked_at = COALESCE(revoked_at, now())
       WHERE session_id = $1 AND revoked_at IS NULL`,
      [sessionId],
    );
  }

  private async revokeAllSessionsInTransaction(
    client: PoolClient,
    userId: string,
  ): Promise<void> {
    await client.query(
      `UPDATE public.dsk_sessions SET revoked_at = COALESCE(revoked_at, now())
       WHERE user_id = $1 AND revoked_at IS NULL`,
      [userId],
    );
    await client.query(
      `UPDATE public.dsk_session_refresh_tokens AS r
       SET revoked_at = COALESCE(r.revoked_at, now())
       FROM public.dsk_sessions AS s
       WHERE r.session_id = s.id AND s.user_id = $1
         AND r.revoked_at IS NULL`,
      [userId],
    );
  }

  private assertEmail(email: string): void {
    if (
      email.length === 0 ||
      email.length > 320 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    ) {
      throw new BadRequestException("A valid email address is required");
    }
  }

  private assertPassword(password: string): void {
    if (
      typeof password !== "string" ||
      password.length < 12 ||
      password.length > 128 ||
      Buffer.byteLength(password, "utf8") > 1024
    ) {
      throw new BadRequestException(
        "Password must be 12-128 characters and no more than 1024 UTF-8 bytes",
      );
    }
  }
}

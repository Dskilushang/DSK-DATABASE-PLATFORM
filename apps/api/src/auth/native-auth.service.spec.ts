import {
  BadRequestException,
  ConflictException,
  HttpException,
  UnauthorizedException,
} from "@nestjs/common";
import { PoolClient } from "pg";
import { DatabaseService } from "../database/database.service";
import { NativeAuthService } from "./native-auth.service";
import { AccountMailer } from "./account-mailer";
import { PasswordHasher } from "./password-hasher";

const USER_ID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const IDENTITY_ID = "11111111-2222-4333-8444-555555555555";
const SESSION_ID = "bbbbbbbb-cccc-4ddd-8eee-ffffffffffff";
const EMAIL = "person@example.test";
const PASSWORD = "correct horse battery staple";
const PASSWORD_HASH = "scrypt$32768$8$1$salt$derived-key";

function createHarness(configured = true) {
  const client = { query: jest.fn(), release: jest.fn() };
  const transaction = jest.fn(
    async (operation: (transactionClient: PoolClient) => Promise<unknown>) =>
      operation(client as unknown as PoolClient),
  );
  const database = { transaction } as unknown as DatabaseService;
  const passwords = {
    hash: jest.fn().mockResolvedValue(PASSWORD_HASH),
    verify: jest.fn(),
    verifyOrDummy: jest.fn(),
  } as unknown as PasswordHasher;
  const mailer = {
    isConfigured: configured,
    sendEmailVerification: jest.fn().mockResolvedValue(undefined),
    sendPasswordRecovery: jest.fn().mockResolvedValue(undefined),
  } as unknown as AccountMailer;
  const service = new NativeAuthService(database, passwords, mailer);
  return { client, database, mailer, passwords, service, transaction };
}

describe("NativeAuthService", () => {
  it("registers a normalized native identity and emails only a one-time token", async () => {
    const { client, mailer, passwords, service } = createHarness();
    client.query
      .mockResolvedValueOnce({ rows: [{ allowed: true }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: USER_ID }] })
      .mockResolvedValueOnce({ rows: [{ id: IDENTITY_ID }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    await expect(
      service.register(" Person@Example.Test ", PASSWORD),
    ).resolves.toEqual({
      message:
        "If the account is eligible, instructions will be sent to that address.",
    });

    expect(passwords.hash).toHaveBeenCalledWith(PASSWORD);
    expect(client.query.mock.calls[3]?.[0]).toContain(
      "INSERT INTO public.dsk_users",
    );
    expect(client.query.mock.calls[4]?.[1]).toEqual([USER_ID, "native", EMAIL]);
    expect(client.query.mock.calls[5]?.[1]).toEqual([USER_ID, PASSWORD_HASH]);
    expect(mailer.sendEmailVerification).toHaveBeenCalledWith(
      EMAIL,
      expect.stringMatching(/^dsk_vf_[A-Za-z0-9_-]{43}$/),
    );
    expect(JSON.stringify(client.query.mock.calls)).not.toContain(PASSWORD);
  });

  it("returns the same registration response for an existing verified identity", async () => {
    const { client, mailer, service } = createHarness();
    client.query
      .mockResolvedValueOnce({ rows: [{ allowed: true }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [
          {
            id: IDENTITY_ID,
            user_id: USER_ID,
            status: "active",
            email_verified_at: new Date("2026-12-17T12:00:00.000Z"),
          },
        ],
      });

    await expect(service.register(EMAIL, PASSWORD)).resolves.toMatchObject({
      message: expect.stringContaining("If the account is eligible"),
    });
    expect(mailer.sendEmailVerification).not.toHaveBeenCalled();
    expect(client.query).toHaveBeenCalledTimes(3);
  });

  it("locks the account before issuing a verification token", async () => {
    const { client, mailer, service } = createHarness();
    client.query
      .mockResolvedValueOnce({ rows: [{ allowed: true }] })
      .mockResolvedValueOnce({
        rows: [{ id: IDENTITY_ID, user_id: USER_ID }],
      })
      .mockResolvedValueOnce({ rows: [{ status: "active" }] })
      .mockResolvedValueOnce({
        rows: [{ id: IDENTITY_ID, status: "active", email_verified_at: null }],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });

    await expect(
      service.requestEmailVerification(EMAIL),
    ).resolves.toMatchObject({
      message: expect.stringContaining("If the account is eligible"),
    });

    expect(client.query.mock.calls[2]?.[0]).toContain(
      "FROM public.dsk_users WHERE id = $1 FOR UPDATE",
    );
    expect(client.query.mock.calls[3]?.[0]).toContain("FOR UPDATE");
    expect(client.query.mock.calls[4]?.[0]).toContain(
      "UPDATE public.dsk_auth_action_tokens",
    );
    expect(mailer.sendEmailVerification).toHaveBeenCalledWith(
      EMAIL,
      expect.stringMatching(/^dsk_vf_[A-Za-z0-9_-]{43}$/),
    );
  });

  it("locks the account and credential before issuing a recovery token", async () => {
    const { client, mailer, service } = createHarness();
    client.query
      .mockResolvedValueOnce({ rows: [{ allowed: true }] })
      .mockResolvedValueOnce({
        rows: [{ id: IDENTITY_ID, user_id: USER_ID }],
      })
      .mockResolvedValueOnce({ rows: [{ status: "active" }] })
      .mockResolvedValueOnce({
        rows: [
          {
            id: IDENTITY_ID,
            status: "active",
            email_verified_at: new Date("2026-12-17T12:00:00.000Z"),
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ user_id: USER_ID }] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });

    await expect(service.requestPasswordRecovery(EMAIL)).resolves.toMatchObject(
      { message: expect.stringContaining("If the account is eligible") },
    );

    expect(client.query.mock.calls[2]?.[0]).toContain(
      "FROM public.dsk_users WHERE id = $1 FOR UPDATE",
    );
    expect(client.query.mock.calls[3]?.[0]).toContain("FOR UPDATE");
    expect(client.query.mock.calls[4]?.[0]).toContain(
      "FROM public.dsk_user_password_credentials",
    );
    expect(client.query.mock.calls[4]?.[0]).toContain("FOR UPDATE");
    expect(client.query.mock.calls[5]?.[0]).toContain(
      "UPDATE public.dsk_auth_action_tokens",
    );
    expect(mailer.sendPasswordRecovery).toHaveBeenCalledWith(
      EMAIL,
      expect.stringMatching(/^dsk_pw_[A-Za-z0-9_-]{43}$/),
    );
  });

  it("uses the same login error for an unknown identity and records a failed attempt", async () => {
    const { client, passwords, service } = createHarness();
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ allowed: true }] });
    (passwords.verifyOrDummy as jest.Mock).mockResolvedValue(false);

    await expect(
      service.login(EMAIL, "incorrect password"),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(passwords.verifyOrDummy).toHaveBeenCalledWith(
      "incorrect password",
      null,
    );
    expect(client.query.mock.calls[2]?.[0]).toContain(
      "INSERT INTO public.dsk_auth_rate_limits",
    );
  });

  it("locks the account, identity, and credential in order before creating a session", async () => {
    const { client, passwords, service } = createHarness();
    const verifiedAt = new Date("2026-12-17T12:00:00.000Z");
    const expiresAt = new Date("2027-01-16T12:00:00.000Z");
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [
          {
            id: IDENTITY_ID,
            user_id: USER_ID,
            status: "active",
            identity_status: "active",
            email: EMAIL,
            email_verified_at: verifiedAt,
            password_hash: PASSWORD_HASH,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ status: "active" }] })
      .mockResolvedValueOnce({
        rows: [
          {
            id: IDENTITY_ID,
            user_id: USER_ID,
            identity_status: "active",
            email: EMAIL,
            email_verified_at: verifiedAt,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ password_hash: PASSWORD_HASH }] })
      .mockResolvedValueOnce({
        rows: [
          {
            id: SESSION_ID,
            access_expires_at: new Date("2026-12-17T12:15:00.000Z"),
            refresh_expires_at: expiresAt,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });
    (passwords.verifyOrDummy as jest.Mock).mockResolvedValue(true);

    const session = await service.login(EMAIL, PASSWORD);

    expect(session.user.id).toBe(USER_ID);
    expect(client.query.mock.calls[2]?.[0]).toContain(
      "FROM public.dsk_users WHERE id = $1 FOR SHARE",
    );
    expect(client.query.mock.calls[3]?.[0]).toContain("FOR SHARE");
    expect(client.query.mock.calls[4]?.[0]).toContain("FOR SHARE");
    expect(client.query.mock.calls[3]?.[1]).toEqual([IDENTITY_ID, USER_ID]);
  });

  it("requires email verification before a password can be finalized", async () => {
    const { client, passwords, service } = createHarness();
    client.query
      .mockResolvedValueOnce({ rows: [{ valid: true }] })
      .mockResolvedValueOnce({ rows: [{ allowed: true }] })
      .mockResolvedValueOnce({
        rows: [
          {
            token_id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
            identity_id: IDENTITY_ID,
            user_id: USER_ID,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ status: "active" }] })
      .mockResolvedValueOnce({
        rows: [{ status: "active", email_verified_at: null }],
      })
      .mockResolvedValueOnce({ rows: [{ user_id: USER_ID }], rowCount: 1 })
      .mockResolvedValueOnce({
        rows: [{ consumed_at: null, not_expired: true }],
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });

    await expect(
      service.verifyEmail(`dsk_vf_${"A".repeat(43)}`, PASSWORD),
    ).resolves.toEqual({ verified: true });

    expect(passwords.hash).toHaveBeenCalledWith(PASSWORD);
    expect(client.query.mock.calls[3]?.[0]).toContain(
      "FROM public.dsk_users WHERE id = $1 FOR UPDATE",
    );
    expect(client.query.mock.calls[4]?.[0]).toContain("email_verified_at");
    expect(client.query.mock.calls[7]?.[0]).toContain("SET email_verified_at");
    expect(client.query.mock.calls[8]?.[0]).toContain(
      "UPDATE public.dsk_user_password_credentials",
    );
    expect(client.query.mock.calls[8]?.[1]).toEqual([USER_ID, PASSWORD_HASH]);
  });

  it("rejects malformed verification tokens before database access or hashing", async () => {
    const { client, passwords, service } = createHarness();

    await expect(
      service.verifyEmail("invalid", PASSWORD),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(client.query).not.toHaveBeenCalled();
    expect(passwords.hash).not.toHaveBeenCalled();
  });

  it("does not finalize a password if the address was verified concurrently", async () => {
    const { client, service } = createHarness();
    client.query
      .mockResolvedValueOnce({ rows: [{ valid: true }] })
      .mockResolvedValueOnce({ rows: [{ allowed: true }] })
      .mockResolvedValueOnce({
        rows: [
          {
            token_id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
            identity_id: IDENTITY_ID,
            user_id: USER_ID,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ status: "active" }] })
      .mockResolvedValueOnce({
        rows: [
          {
            status: "active",
            email_verified_at: new Date("2026-12-17T12:00:00.000Z"),
          },
        ],
      });

    await expect(
      service.verifyEmail(`dsk_vf_${"B".repeat(43)}`, PASSWORD),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(client.query).toHaveBeenCalledTimes(5);
    expect(client.query.mock.calls[4]?.[0]).toContain("email_verified_at");
  });

  it("locks the account before unlinking an identity", async () => {
    const { client, service } = createHarness();
    client.query
      .mockResolvedValueOnce({ rows: [{ id: USER_ID }] })
      .mockResolvedValueOnce({
        rows: [{ id: IDENTITY_ID, provider: "native", status: "active" }],
      })
      .mockResolvedValueOnce({ rows: [{ has_alternative: true }] })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });

    await expect(
      service.unlinkIdentity(USER_ID, IDENTITY_ID),
    ).resolves.toBeUndefined();

    expect(client.query.mock.calls[0]?.[0]).toContain(
      "FROM public.dsk_users WHERE id = $1 FOR UPDATE",
    );
    expect(client.query.mock.calls[1]?.[0]).toContain(
      "FROM public.dsk_user_identities",
    );
    expect(client.query.mock.calls[1]?.[0]).toContain("FOR UPDATE");
    expect(client.query.mock.calls[2]?.[0]).toContain("has_alternative");
    expect(client.query.mock.calls[3]?.[0]).toContain("SET status = 'revoked'");
    expect(client.query.mock.calls[4]?.[0]).toContain(
      "DELETE FROM public.dsk_user_password_credentials",
    );
    expect(client.query.mock.calls[5]?.[0]).toContain(
      "UPDATE public.dsk_auth_action_tokens",
    );
  });

  it("refuses to unlink the last usable identity", async () => {
    const { client, service } = createHarness();
    client.query
      .mockResolvedValueOnce({ rows: [{ id: USER_ID }] })
      .mockResolvedValueOnce({
        rows: [{ id: IDENTITY_ID, provider: "native", status: "active" }],
      })
      .mockResolvedValueOnce({ rows: [{ has_alternative: false }] });

    await expect(
      service.unlinkIdentity(USER_ID, IDENTITY_ID),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(client.query).toHaveBeenCalledTimes(3);
  });

  it("locks the session before its refresh token when rotating credentials", async () => {
    const { client, service } = createHarness();
    const refreshToken = `dsk_rt_${"R".repeat(43)}`;
    client.query
      .mockResolvedValueOnce({
        rows: [{ id: "refresh-token-id", session_id: SESSION_ID }],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            id: SESSION_ID,
            user_id: USER_ID,
            revoked_at: null,
            refresh_expires_at: new Date("2027-01-16T12:00:00.000Z"),
            session_expired: false,
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            id: "refresh-token-id",
            session_id: SESSION_ID,
            used_at: null,
            revoked_at: null,
            token_expired: false,
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            user_status: "active",
            identity_status: "active",
            email: EMAIL,
            email_verified_at: new Date("2026-12-17T12:00:00.000Z"),
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })
      .mockResolvedValueOnce({
        rows: [
          {
            id: SESSION_ID,
            access_expires_at: new Date("2026-12-17T12:15:00.000Z"),
            refresh_expires_at: new Date("2027-01-16T12:00:00.000Z"),
          },
        ],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });

    const session = await service.refresh(refreshToken);

    expect(session.user.id).toBe(USER_ID);
    expect(session.refreshToken).toMatch(/^dsk_rt_[A-Za-z0-9_-]{43}$/);
    expect(client.query.mock.calls[1]?.[0]).toContain(
      "FROM public.dsk_sessions",
    );
    expect(client.query.mock.calls[1]?.[0]).toContain("FOR UPDATE");
    expect(client.query.mock.calls[2]?.[0]).toContain(
      "FROM public.dsk_session_refresh_tokens",
    );
    expect(client.query.mock.calls[2]?.[0]).toContain("FOR UPDATE");
  });

  it("rejects unsupported native access tokens before querying PostgreSQL", async () => {
    const { client, service } = createHarness();

    await expect(
      service.authenticateAccessToken("dsk_at_not-a-valid-token"),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(client.query).not.toHaveBeenCalled();
  });

  it("rejects an invalid recovery token before the expensive password hash", async () => {
    const { client, passwords, service } = createHarness();
    client.query.mockResolvedValueOnce({ rows: [{ valid: false }] });

    await expect(
      service.resetPassword(`dsk_pw_${"A".repeat(43)}`, PASSWORD),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(client.query).toHaveBeenCalledTimes(1);
    expect(client.query.mock.calls[0]?.[0]).toContain("SELECT EXISTS");
    expect(passwords.hash).not.toHaveBeenCalled();
  });

  it("locks the account before the recovery token and updates its password atomically", async () => {
    const { client, passwords, service } = createHarness();
    client.query
      .mockResolvedValueOnce({ rows: [{ valid: true }] })
      .mockResolvedValueOnce({ rows: [{ allowed: true }] })
      .mockResolvedValueOnce({
        rows: [
          {
            token_id: "recovery-token-id",
            identity_id: IDENTITY_ID,
            user_id: USER_ID,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ status: "active" }] })
      .mockResolvedValueOnce({ rows: [{ status: "active", email: EMAIL }] })
      .mockResolvedValueOnce({ rows: [{ user_id: USER_ID }] })
      .mockResolvedValueOnce({
        rows: [{ consumed_at: null, not_expired: true }],
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 });

    await expect(
      service.resetPassword(`dsk_pw_${"C".repeat(43)}`, PASSWORD),
    ).resolves.toEqual({ passwordReset: true });

    expect(passwords.hash).toHaveBeenCalledWith(PASSWORD);
    expect(client.query.mock.calls[3]?.[0]).toContain(
      "FROM public.dsk_users WHERE id = $1 FOR UPDATE",
    );
    expect(client.query.mock.calls[4]?.[0]).toContain(
      "FROM public.dsk_user_identities",
    );
    expect(client.query.mock.calls[5]?.[0]).toContain(
      "FROM public.dsk_user_password_credentials",
    );
    expect(client.query.mock.calls[6]?.[0]).toContain(
      "FROM public.dsk_auth_action_tokens",
    );
    expect(client.query.mock.calls[6]?.[0]).toContain("FOR UPDATE");
    expect(client.query.mock.calls[7]?.[0]).toContain(
      "SET consumed_at = now()",
    );
    expect(client.query.mock.calls[8]?.[0]).toContain(
      "UPDATE public.dsk_user_password_credentials",
    );
  });

  it("requires configured email delivery before creating a native registration", async () => {
    const { client, service } = createHarness(false);
    client.query.mockResolvedValueOnce({ rows: [{ allowed: true }] });

    await expect(service.register(EMAIL, PASSWORD)).rejects.toBeInstanceOf(
      HttpException,
    );
    expect(client.query).toHaveBeenCalledTimes(1);
  });
});

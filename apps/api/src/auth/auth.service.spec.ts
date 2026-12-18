import {
  ForbiddenException,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { PoolClient } from "pg";
import { DatabaseService } from "../database/database.service";
import { AuthService } from "./auth.service";
import {
  SupabaseAuthenticatedUser,
  SupabaseAuthClient,
} from "./supabase-auth.client";

const SUPABASE_SUBJECT = "11111111-2222-4333-8444-555555555555";
const DSK_USER_ID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const EMAIL = "person@example.test";
const VERIFIED_AT = "2026-12-17T12:30:00.000Z";

function authenticatedUser(
  overrides: Partial<SupabaseAuthenticatedUser> = {},
): SupabaseAuthenticatedUser {
  return {
    id: SUPABASE_SUBJECT,
    email: EMAIL,
    email_confirmed_at: VERIFIED_AT,
    ...overrides,
  };
}

function createHarness(configured = true) {
  const client = { query: jest.fn(), release: jest.fn() };
  const transaction = jest.fn(
    async (operation: (transactionClient: PoolClient) => Promise<unknown>) =>
      operation(client as unknown as PoolClient),
  );
  const getAuthenticatedUser = jest.fn<
    Promise<SupabaseAuthenticatedUser | null>,
    [accessToken: string]
  >();
  getAuthenticatedUser.mockResolvedValue(authenticatedUser());

  const supabaseAuth = {
    isConfigured: configured,
    getAuthenticatedUser,
  } as unknown as SupabaseAuthClient;
  const database = { transaction } as unknown as DatabaseService;
  const service = new AuthService(supabaseAuth, database);

  return { client, database, getAuthenticatedUser, service, transaction };
}

describe("AuthService", () => {
  it("creates a DSK UUID lazily and links it to the verified Supabase subject", async () => {
    const { client, getAuthenticatedUser, service } = createHarness();
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: DSK_USER_ID }] })
      .mockResolvedValueOnce({ rows: [] });

    const principal = await service.authenticateAccessToken("verified-token");

    expect(principal).toEqual({
      id: DSK_USER_ID,
      email: EMAIL,
      emailVerifiedAt: VERIFIED_AT,
    });
    expect(getAuthenticatedUser).toHaveBeenCalledWith("verified-token");
    expect(client.query.mock.calls[0]?.[0]).toContain(
      "public.dsk_user_identities",
    );
    expect(client.query.mock.calls[1]?.[0]).toContain("pg_advisory_xact_lock");
    expect(client.query.mock.calls[1]?.[1]).toEqual([
      `supabase:${SUPABASE_SUBJECT}`,
    ]);
    expect(client.query.mock.calls[2]?.[0]).toContain(
      "public.dsk_user_identities",
    );
    expect(client.query.mock.calls[3]?.[0]).toContain(
      "INSERT INTO public.dsk_users",
    );
    expect(client.query.mock.calls[4]?.[0]).toContain(
      "INSERT INTO public.dsk_user_identities",
    );
    expect(client.query.mock.calls[4]?.[1]).toEqual([
      DSK_USER_ID,
      "supabase",
      SUPABASE_SUBJECT,
      EMAIL,
      VERIFIED_AT,
    ]);
    expect(principal.id).not.toBe(SUPABASE_SUBJECT);
  });

  it("reuses the existing DSK UUID and refreshes mutable email metadata", async () => {
    const { client, service } = createHarness();
    client.query
      .mockResolvedValueOnce({
        rows: [
          {
            user_id: DSK_USER_ID,
            status: "active",
            email: "old@example.test",
            email_verified_at: new Date("2026-12-16T12:30:00.000Z"),
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] });

    const principal = await service.authenticateAccessToken("verified-token");

    expect(principal.id).toBe(DSK_USER_ID);
    expect(client.query).toHaveBeenCalledTimes(2);
    expect(client.query.mock.calls[0]?.[0]).toContain("FOR SHARE OF u");
    expect(client.query.mock.calls[1]?.[0]).toContain(
      "UPDATE public.dsk_user_identities",
    );
    expect(client.query.mock.calls[1]?.[1]).toEqual([
      "supabase",
      SUPABASE_SUBJECT,
      EMAIL,
      VERIFIED_AT,
    ]);
  });

  it("rejects invalid or expired tokens without opening a database transaction", async () => {
    const { getAuthenticatedUser, service, transaction } = createHarness();
    getAuthenticatedUser.mockResolvedValue(null);

    await expect(
      service.authenticateAccessToken("invalid-token"),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("returns service unavailable when Supabase Auth is not configured", async () => {
    const { getAuthenticatedUser, service, transaction } = createHarness(false);

    await expect(
      service.authenticateAccessToken("any-token"),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(getAuthenticatedUser).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it("returns service unavailable when the Supabase Auth provider cannot be reached", async () => {
    const { getAuthenticatedUser, service, transaction } = createHarness();
    getAuthenticatedUser.mockRejectedValue(new Error("network unavailable"));

    await expect(
      service.authenticateAccessToken("verified-token"),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("rejects malformed provider identities before creating a DSK account", async () => {
    const { client, getAuthenticatedUser, service, transaction } =
      createHarness();
    getAuthenticatedUser.mockResolvedValue(
      authenticatedUser({ id: "not-a-uuid" }),
    );

    await expect(
      service.authenticateAccessToken("verified-token"),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(transaction).not.toHaveBeenCalled();
    expect(client.query).not.toHaveBeenCalled();
  });

  it("does not rewrite identity metadata when it is already current", async () => {
    const { client, service } = createHarness();
    client.query.mockResolvedValueOnce({
      rows: [
        {
          user_id: DSK_USER_ID,
          status: "active",
          email: EMAIL,
          email_verified_at: new Date(VERIFIED_AT),
        },
      ],
    });

    const principal = await service.authenticateAccessToken("verified-token");

    expect(principal.id).toBe(DSK_USER_ID);
    expect(client.query).toHaveBeenCalledTimes(1);
  });

  it("does not allow a suspended DSK account to authenticate", async () => {
    const { client, service } = createHarness();
    client.query.mockResolvedValueOnce({
      rows: [
        {
          user_id: DSK_USER_ID,
          status: "suspended",
          email: EMAIL,
          email_verified_at: new Date(VERIFIED_AT),
        },
      ],
    });

    await expect(
      service.authenticateAccessToken("verified-token"),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(client.query).toHaveBeenCalledTimes(1);
  });

  it("supports Supabase identities without an email address", async () => {
    const { client, getAuthenticatedUser, service } = createHarness();
    getAuthenticatedUser.mockResolvedValue(
      authenticatedUser({ email: null, email_confirmed_at: null }),
    );
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ id: DSK_USER_ID }] })
      .mockResolvedValueOnce({ rows: [] });

    const principal = await service.authenticateAccessToken("verified-token");

    expect(principal).toEqual({
      id: DSK_USER_ID,
      email: null,
      emailVerifiedAt: null,
    });
    expect(client.query.mock.calls[4]?.[1]).toEqual([
      DSK_USER_ID,
      "supabase",
      SUPABASE_SUBJECT,
      null,
      null,
    ]);
  });
});

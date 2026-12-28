import {
  ConflictException,
  ForbiddenException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PoolClient } from "pg";
import { DskPrincipal } from "../auth/auth.types";
import { DatabaseService } from "../database/database.service";
import { PlatformAdminService } from "./platform-admin.service";

const OWNER_ID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const VERIFIED_PRINCIPAL: DskPrincipal = {
  id: OWNER_ID,
  email: "owner@example.test",
  emailVerifiedAt: "2026-12-17T12:30:00.000Z",
};
const BOOTSTRAP_SECRET = "local-test-owner-bootstrap-secret-32chars";

function createHarness(secret: string | undefined = BOOTSTRAP_SECRET) {
  const client = { query: jest.fn(), release: jest.fn() };
  const transaction = jest.fn(
    async (operation: (transactionClient: PoolClient) => Promise<unknown>) =>
      operation(client as unknown as PoolClient),
  );
  const config = {
    get: jest.fn((key: string) =>
      key === "PLATFORM_OWNER_BOOTSTRAP_SECRET" ? secret : undefined,
    ),
  } as unknown as ConfigService;
  const database = { transaction } as unknown as DatabaseService;
  const service = new PlatformAdminService(config, database);
  return { client, service, transaction };
}

describe("PlatformAdminService", () => {
  it("claims the single owner role only for an authenticated, email-verified DSK user", async () => {
    const { client, service } = createHarness();
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    await expect(
      service.claimInitialOwner(VERIFIED_PRINCIPAL, BOOTSTRAP_SECRET),
    ).resolves.toEqual({ userId: OWNER_ID, role: "owner" });

    expect(client.query.mock.calls[0]?.[0]).toContain("pg_advisory_xact_lock");
    expect(client.query.mock.calls[0]?.[1]).toEqual([
      "dsk-platform-owner-bootstrap",
    ]);
    expect(client.query.mock.calls[1]?.[0]).toContain("WHERE role = 'owner'");
    expect(client.query.mock.calls[2]?.[0]).toContain(
      "INSERT INTO public.dsk_platform_members",
    );
    expect(client.query.mock.calls[2]?.[1]).toEqual([OWNER_ID]);
  });

  it("rejects bootstrap when its temporary secret is not configured", async () => {
    const { service, transaction } = createHarness("");

    await expect(
      service.claimInitialOwner(VERIFIED_PRINCIPAL, BOOTSTRAP_SECRET),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("rejects an incorrect bootstrap secret before touching the database", async () => {
    const { service, transaction } = createHarness();

    await expect(
      service.claimInitialOwner(VERIFIED_PRINCIPAL, "incorrect-token"),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("requires the authenticated Supabase identity to have a verified email", async () => {
    const { service, transaction } = createHarness();

    await expect(
      service.claimInitialOwner(
        { ...VERIFIED_PRINCIPAL, emailVerifiedAt: null },
        BOOTSTRAP_SECRET,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("does not replace an owner after the one-time bootstrap has been claimed", async () => {
    const { client, service } = createHarness();
    client.query
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [{ user_id: OWNER_ID }] });

    await expect(
      service.claimInitialOwner(VERIFIED_PRINCIPAL, BOOTSTRAP_SECRET),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(client.query).toHaveBeenCalledTimes(2);
  });

  it("reads a platform role from the control-plane database", async () => {
    const { client, service } = createHarness();
    client.query.mockResolvedValueOnce({ rows: [{ role: "owner" }] });

    await expect(service.getRole(OWNER_ID)).resolves.toBe("owner");
    expect(client.query.mock.calls[0]?.[1]).toEqual([OWNER_ID]);
  });
});

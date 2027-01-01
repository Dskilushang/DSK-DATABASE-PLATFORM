import { ConflictException, ForbiddenException } from "@nestjs/common";
import { PoolClient } from "pg";
import { DatabaseService } from "../database/database.service";
import { ApplicationsService } from "./applications.service";

const OWNER_ID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const ADMIN_ID = "bbbbbbbb-cccc-4ddd-8eee-ffffffffffff";
const MEMBER_ID = "cccccccc-dddd-4eee-8fff-aaaaaaaaaaaa";
const APP_ID = "11111111-2222-4333-8444-555555555555";

function setup() {
  const client = { query: jest.fn() } as unknown as PoolClient;
  const db = {
    transaction: jest.fn(async (callback: (connection: PoolClient) => unknown) => callback(client)),
  } as unknown as DatabaseService;
  return { service: new ApplicationsService(db), query: (client as unknown as { query: jest.Mock }).query };
}

describe("ApplicationsService access control", () => {
  it("scopes permission checks to the requested application and active, unexpired role grants", async () => {
    const { service, query } = setup();
    query.mockResolvedValueOnce({ rowCount: 1, rows: [{}] });

    await expect(service.checkPermission(ADMIN_ID, APP_ID, "application.members.manage"))
      .resolves.toEqual({
        applicationId: APP_ID,
        userId: ADMIN_ID,
        permission: "application.members.manage",
        allowed: true,
      });

    const sql = query.mock.calls[0][0] as string;
    expect(sql).toContain("a.id=$1");
    expect(sql).toContain("m.user_id=$2");
    expect(sql).toContain("m.status='active'");
    expect(sql).toContain("ur.expires_at>now()");
    expect(query.mock.calls[0][1]).toEqual([APP_ID, ADMIN_ID, "application.members.manage"]);
  });

  it("denies permission when the user has no active grant in that application", async () => {
    const { service, query } = setup();
    query.mockResolvedValueOnce({ rowCount: 0, rows: [] });

    await expect(service.checkPermission(MEMBER_ID, APP_ID, "application.members.manage"))
      .resolves.toMatchObject({ allowed: false });
  });

  it("locks the application before checking membership-management permission", async () => {
    const { service, query } = setup();
    query
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: APP_ID, owner_user_id: OWNER_ID }] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ membership_role: "member", status: "active" }] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: "role-id" }] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [] });

    await expect(service.addMember(OWNER_ID, APP_ID, MEMBER_ID, "user"))
      .resolves.toMatchObject({ applicationId: APP_ID, userId: MEMBER_ID, role: "user", status: "active" });
    expect(query.mock.calls[0][0]).toContain("FOR UPDATE");
    expect(query.mock.calls[1][0]).toContain("dsk_application_members");
    expect(query.mock.calls[1][0]).toContain("dsk_application_user_roles");
  });

  it("does not implicitly reactivate a suspended application member", async () => {
    const { service, query } = setup();
    query
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: APP_ID, owner_user_id: OWNER_ID }] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ membership_role: "member", status: "suspended" }] });

    await expect(service.addMember(OWNER_ID, APP_ID, MEMBER_ID, "user"))
      .rejects.toBeInstanceOf(ConflictException);
    expect(query).toHaveBeenCalledTimes(3);
  });

  it("prevents a non-owner administrator from granting the admin role", async () => {
    const { service, query } = setup();
    query
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: APP_ID, owner_user_id: OWNER_ID }] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] });

    await expect(service.addMember(ADMIN_ID, APP_ID, MEMBER_ID, "admin"))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(query).toHaveBeenCalledTimes(2);
  });

  it("prevents changing the application owner's role", async () => {
    const { service, query } = setup();
    query
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: APP_ID, owner_user_id: OWNER_ID }] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] });

    await expect(service.addMember(OWNER_ID, APP_ID, OWNER_ID, "user"))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(query).toHaveBeenCalledTimes(2);
  });

  it("prevents a delegated administrator from downgrading another administrator", async () => {
    const { service, query } = setup();
    query
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: APP_ID, owner_user_id: OWNER_ID }] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ membership_role: "admin" }] });

    await expect(service.addMember(ADMIN_ID, APP_ID, MEMBER_ID, "user"))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(query).toHaveBeenCalledTimes(3);
  });

  it("prevents a delegated administrator from removing another administrator", async () => {
    const { service, query } = setup();
    query
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: APP_ID, owner_user_id: OWNER_ID }] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{}] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ membership_role: "admin" }] });

    await expect(service.removeMember(ADMIN_ID, APP_ID, MEMBER_ID))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(query).toHaveBeenCalledTimes(3);
  });
});

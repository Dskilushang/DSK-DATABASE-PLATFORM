import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import { PoolClient } from "pg";
import { DatabaseService } from "../database/database.service";
import { OrganizationService } from "./organization.service";

const USER_ID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const ORGANIZATION_ID = "11111111-2222-4333-8444-555555555555";
const PROJECT_ID = "66666666-7777-4888-8999-aaaaaaaaaaaa";
const CREATED_AT = new Date("2026-12-17T12:00:00.000Z");

function createHarness() {
  const client = { query: jest.fn() };
  const transaction = jest.fn(
    async (operation: (transactionClient: PoolClient) => Promise<unknown>) =>
      operation(client as unknown as PoolClient),
  );
  const database = { transaction } as unknown as DatabaseService;
  const service = new OrganizationService(database);
  return { client, service, transaction };
}

describe("OrganizationService", () => {
  it("creates an organization and its owner membership atomically", async () => {
    const { client, service, transaction } = createHarness();
    client.query
      .mockResolvedValueOnce({
        rows: [
          {
            id: ORGANIZATION_ID,
            name: "DSK Workspace",
            slug: "dsk-workspace",
            role: "owner",
            created_at: CREATED_AT,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] });

    await expect(
      service.createOrganization(USER_ID, {
        name: "DSK Workspace",
        slug: "dsk-workspace",
      }),
    ).resolves.toEqual({
      id: ORGANIZATION_ID,
      name: "DSK Workspace",
      slug: "dsk-workspace",
      role: "owner",
      createdAt: CREATED_AT.toISOString(),
    });

    expect(transaction).toHaveBeenCalledTimes(1);
    expect(client.query.mock.calls[0]?.[0]).toContain(
      "INSERT INTO public.dsk_organizations",
    );
    expect(client.query.mock.calls[1]?.[0]).toContain(
      "INSERT INTO public.dsk_organization_members",
    );
    expect(client.query.mock.calls[1]?.[1]).toEqual([ORGANIZATION_ID, USER_ID]);
  });

  it("returns only organizations the authenticated user belongs to", async () => {
    const { client, service } = createHarness();
    client.query.mockResolvedValueOnce({
      rows: [
        {
          id: ORGANIZATION_ID,
          name: "DSK Workspace",
          slug: "dsk-workspace",
          role: "admin",
          created_at: CREATED_AT,
        },
      ],
    });

    await expect(service.listOrganizations(USER_ID)).resolves.toEqual([
      {
        id: ORGANIZATION_ID,
        name: "DSK Workspace",
        slug: "dsk-workspace",
        role: "admin",
        createdAt: CREATED_AT.toISOString(),
      },
    ]);
    expect(client.query.mock.calls[0]?.[0]).toContain("WHERE m.user_id = $1");
    expect(client.query.mock.calls[0]?.[1]).toEqual([USER_ID]);
  });

  it("creates a pending project only for an organization owner or admin", async () => {
    const { client, service } = createHarness();
    client.query
      .mockResolvedValueOnce({ rows: [{ role: "owner" }] })
      .mockResolvedValueOnce({
        rows: [
          {
            id: PROJECT_ID,
            organization_id: ORGANIZATION_ID,
            name: "Muzik Pulse",
            slug: "muzik-pulse",
            status: "pending",
            created_at: CREATED_AT,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] });

    await expect(
      service.createProject(USER_ID, ORGANIZATION_ID, {
        name: "Muzik Pulse",
        slug: "muzik-pulse",
      }),
    ).resolves.toEqual({
      id: PROJECT_ID,
      organizationId: ORGANIZATION_ID,
      name: "Muzik Pulse",
      slug: "muzik-pulse",
      status: "pending",
      createdAt: CREATED_AT.toISOString(),
    });

    expect(client.query.mock.calls[0]?.[0]).toContain("FOR SHARE");
    expect(client.query.mock.calls[1]?.[0]).toContain(
      "INSERT INTO public.dsk_projects",
    );
    expect(client.query.mock.calls[2]?.[0]).toContain(
      "INSERT INTO public.dsk_project_members",
    );
    expect(client.query.mock.calls[2]?.[1]).toEqual([
      ORGANIZATION_ID,
      PROJECT_ID,
      USER_ID,
    ]);
  });

  it("prevents organization members without admin role from creating projects", async () => {
    const { client, service } = createHarness();
    client.query.mockResolvedValueOnce({ rows: [{ role: "member" }] });

    await expect(
      service.createProject(USER_ID, ORGANIZATION_ID, {
        name: "Not allowed",
        slug: "not-allowed",
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(client.query).toHaveBeenCalledTimes(1);
  });

  it("does not reveal whether an organization exists to a non-member", async () => {
    const { client, service } = createHarness();
    client.query.mockResolvedValueOnce({ rows: [] });

    await expect(
      service.listProjects(USER_ID, ORGANIZATION_ID),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(client.query).toHaveBeenCalledTimes(1);
  });

  it("lets organization owners list all projects in their organization", async () => {
    const { client, service } = createHarness();
    client.query
      .mockResolvedValueOnce({ rows: [{ role: "owner" }] })
      .mockResolvedValueOnce({
        rows: [
          {
            id: PROJECT_ID,
            organization_id: ORGANIZATION_ID,
            name: "Muzik Pulse",
            slug: "muzik-pulse",
            status: "active",
            created_at: CREATED_AT,
          },
        ],
      });

    await expect(
      service.listProjects(USER_ID, ORGANIZATION_ID),
    ).resolves.toEqual([
      {
        id: PROJECT_ID,
        organizationId: ORGANIZATION_ID,
        name: "Muzik Pulse",
        slug: "muzik-pulse",
        status: "active",
        createdAt: CREATED_AT.toISOString(),
      },
    ]);
    expect(client.query.mock.calls[1]?.[0]).toContain(
      "OR EXISTS (\n               SELECT 1",
    );
    expect(client.query.mock.calls[1]?.[1]).toEqual([
      ORGANIZATION_ID,
      USER_ID,
      "owner",
    ]);
  });

  it("lists verified member identities only for organization owners and admins", async () => {
    const { client, service } = createHarness();
    client.query
      .mockResolvedValueOnce({ rows: [{ role: "admin" }] })
      .mockResolvedValueOnce({
        rows: [
          {
            user_id: USER_ID,
            email: "owner@example.test",
            role: "owner",
            created_at: CREATED_AT,
          },
        ],
      });

    await expect(
      service.listOrganizationMembers(USER_ID, ORGANIZATION_ID),
    ).resolves.toEqual([
      {
        userId: USER_ID,
        email: "owner@example.test",
        role: "owner",
        createdAt: CREATED_AT.toISOString(),
      },
    ]);
    expect(client.query.mock.calls[1]?.[0]).toContain(
      "email_verified_at IS NOT NULL",
    );
    expect(client.query.mock.calls[1]?.[1]).toEqual([ORGANIZATION_ID]);
  });

  it("denies organization members without admin role from listing members", async () => {
    const { client, service } = createHarness();
    client.query.mockResolvedValueOnce({ rows: [{ role: "member" }] });

    await expect(
      service.listOrganizationMembers(USER_ID, ORGANIZATION_ID),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(client.query).toHaveBeenCalledTimes(1);
  });

  it("maps duplicate organization slugs to a conflict response", async () => {
    const { client, service } = createHarness();
    client.query.mockRejectedValueOnce({
      code: "23505",
      constraint: "dsk_organizations_slug_key",
    });

    await expect(
      service.createOrganization(USER_ID, {
        name: "Duplicate",
        slug: "duplicate",
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("maps duplicate project slugs within an organization to a conflict response", async () => {
    const { client, service } = createHarness();
    client.query
      .mockResolvedValueOnce({ rows: [{ role: "admin" }] })
      .mockRejectedValueOnce({
        code: "23505",
        constraint: "dsk_projects_organization_slug_key",
      });

    await expect(
      service.createProject(USER_ID, ORGANIZATION_ID, {
        name: "Duplicate",
        slug: "duplicate",
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PoolClient } from "pg";
import { DatabaseService } from "../database/database.service";

export type OrganizationRole = "owner" | "admin" | "member";
export type ProjectRole = "admin" | "developer" | "viewer";
export type ProjectStatus =
  "pending" | "provisioning" | "active" | "suspended" | "deleting" | "failed";

interface OrganizationRow {
  id: string;
  name: string;
  slug: string;
  role: OrganizationRole;
  created_at: Date;
}

interface OrganizationMembershipRow {
  role: OrganizationRole;
}

interface ProjectRow {
  id: string;
  organization_id: string;
  name: string;
  slug: string;
  status: ProjectStatus;
  created_at: Date;
}

export interface OrganizationSummary {
  id: string;
  name: string;
  slug: string;
  role: OrganizationRole;
  createdAt: string;
}

export interface ProjectSummary {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
  status: ProjectStatus;
  createdAt: string;
}

function isUniqueViolation(error: unknown, constraint: string): boolean {
  if (typeof error !== "object" || error === null) return false;
  const postgresError = error as { code?: unknown; constraint?: unknown };
  return (
    postgresError.code === "23505" && postgresError.constraint === constraint
  );
}

function mapOrganization(row: OrganizationRow): OrganizationSummary {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    role: row.role,
    createdAt: row.created_at.toISOString(),
  };
}

function mapProject(row: ProjectRow): ProjectSummary {
  return {
    id: row.id,
    organizationId: row.organization_id,
    name: row.name,
    slug: row.slug,
    status: row.status,
    createdAt: row.created_at.toISOString(),
  };
}

@Injectable()
export class OrganizationService {
  constructor(private readonly database: DatabaseService) {}

  async createOrganization(
    userId: string,
    input: { name: string; slug: string },
  ): Promise<OrganizationSummary> {
    try {
      return await this.database.transaction(async (client) => {
        const result = await client.query<OrganizationRow>(
          `INSERT INTO public.dsk_organizations (name, slug)
           VALUES ($1, $2)
           RETURNING id::text AS id, name, slug, created_at,
                     'owner'::text AS role`,
          [input.name, input.slug],
        );
        const organization = result.rows[0];
        if (!organization) {
          throw new Error("PostgreSQL did not return the new organization");
        }

        await client.query(
          `INSERT INTO public.dsk_organization_members (
             organization_id, user_id, role
           ) VALUES ($1, $2, 'owner')`,
          [organization.id, userId],
        );

        return mapOrganization(organization);
      });
    } catch (error) {
      if (isUniqueViolation(error, "dsk_organizations_slug_key")) {
        throw new ConflictException("Organization slug is already in use");
      }
      throw error;
    }
  }

  async listOrganizations(userId: string): Promise<OrganizationSummary[]> {
    return this.database.transaction(async (client) => {
      const result = await client.query<OrganizationRow>(
        `SELECT o.id::text AS id, o.name, o.slug, m.role, o.created_at
         FROM public.dsk_organizations AS o
         JOIN public.dsk_organization_members AS m
           ON m.organization_id = o.id
         WHERE m.user_id = $1
         ORDER BY o.created_at, o.id`,
        [userId],
      );
      return result.rows.map(mapOrganization);
    });
  }

  async listOrganizationMembers(
    actorId: string,
    organizationId: string,
  ): Promise<
    Array<{
      userId: string;
      email: string | null;
      role: OrganizationRole;
      createdAt: string;
    }>
  > {
    return this.database.transaction(async (client) => {
      const actorRole = await this.getOrganizationRole(
        client,
        organizationId,
        actorId,
      );
      if (actorRole !== "owner" && actorRole !== "admin") {
        throw new ForbiddenException(
          "Only organization owners and admins can list members",
        );
      }

      const result = await client.query<{
        user_id: string;
        email: string | null;
        role: OrganizationRole;
        created_at: Date;
      }>(
        `SELECT m.user_id::text AS user_id, identity.email, m.role, m.created_at
         FROM public.dsk_organization_members AS m
         LEFT JOIN LATERAL (
           SELECT i.email
           FROM public.dsk_user_identities AS i
           WHERE i.user_id = m.user_id
             AND i.email IS NOT NULL
             AND i.email_verified_at IS NOT NULL
             AND i.status = 'active'
           ORDER BY (i.provider = 'native') DESC, i.created_at, i.id
           LIMIT 1
         ) AS identity ON true
         WHERE m.organization_id = $1
         ORDER BY m.created_at, m.user_id`,
        [organizationId],
      );

      return result.rows.map((row) => ({
        userId: row.user_id,
        email: row.email,
        role: row.role,
        createdAt: row.created_at.toISOString(),
      }));
    });
  }

  async createProject(
    userId: string,
    organizationId: string,
    input: { name: string; slug: string },
  ): Promise<ProjectSummary> {
    try {
      return await this.database.transaction(async (client) => {
        const role = await this.getOrganizationRole(
          client,
          organizationId,
          userId,
          true,
        );
        if (role !== "owner" && role !== "admin") {
          throw new ForbiddenException(
            "Only organization owners and admins can create projects",
          );
        }

        const result = await client.query<ProjectRow>(
          `INSERT INTO public.dsk_projects (organization_id, name, slug)
           VALUES ($1, $2, $3)
           RETURNING id::text AS id, organization_id::text AS organization_id,
                     name, slug, status, created_at`,
          [organizationId, input.name, input.slug],
        );
        const project = result.rows[0];
        if (!project) {
          throw new Error("PostgreSQL did not return the new project");
        }

        await client.query(
          `INSERT INTO public.dsk_project_members (
             organization_id, project_id, user_id, role
           ) VALUES ($1, $2, $3, 'admin')`,
          [organizationId, project.id, userId],
        );

        return mapProject(project);
      });
    } catch (error) {
      if (isUniqueViolation(error, "dsk_projects_organization_slug_key")) {
        throw new ConflictException(
          "Project slug is already in use in this organization",
        );
      }
      throw error;
    }
  }

  async listProjects(
    userId: string,
    organizationId: string,
  ): Promise<ProjectSummary[]> {
    return this.database.transaction(async (client) => {
      const organizationRole = await this.getOrganizationRole(
        client,
        organizationId,
        userId,
      );
      const result = await client.query<ProjectRow>(
        `SELECT p.id::text AS id, p.organization_id::text AS organization_id,
                p.name, p.slug, p.status, p.created_at
         FROM public.dsk_projects AS p
         WHERE p.organization_id = $1
           AND (
             $3::text IN ('owner', 'admin')
             OR EXISTS (
               SELECT 1
               FROM public.dsk_project_members AS pm
               WHERE pm.project_id = p.id AND pm.user_id = $2
             )
           )
         ORDER BY p.created_at, p.id`,
        [organizationId, userId, organizationRole],
      );
      return result.rows.map(mapProject);
    });
  }

  private async getOrganizationRole(
    client: PoolClient,
    organizationId: string,
    userId: string,
    lockMembership = false,
  ): Promise<OrganizationRole> {
    const result = await client.query<OrganizationMembershipRow>(
      `SELECT role
       FROM public.dsk_organization_members
       WHERE organization_id = $1 AND user_id = $2${
         lockMembership ? " FOR SHARE" : ""
       }`,
      [organizationId, userId],
    );
    const membership = result.rows[0];
    if (!membership) {
      // Avoid disclosing whether an organization exists to non-members.
      throw new NotFoundException("Organization not found");
    }
    return membership.role;
  }
}

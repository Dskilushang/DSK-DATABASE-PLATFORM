import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { PoolClient } from "pg";
import { DatabaseService } from "../database/database.service";

type AppStatus = "active" | "suspended" | "archived";
interface AppRow { id: string; slug: string; name: string; status: AppStatus; owner_user_id: string; created_at: Date; }
interface MemberRow { user_id: string; email: string | null; membership_role: "admin" | "member"; status: "active" | "suspended"; created_at: Date; roles: string[]; }
export interface RoleRow { id: string; slug: string; name: string; description: string | null; is_system: boolean; }
const DEFAULT_ROLES = [
  { slug: "admin", name: "Administrator", description: "Full application administration" },
  { slug: "moderator", name: "Moderator", description: "Moderate artists and media" },
  { slug: "finance", name: "Finance", description: "Manage subscriptions and payment review" },
  { slug: "artist", name: "Artist", description: "Manage own artist profile and media" },
  { slug: "user", name: "User", description: "Standard application access" },
] as const;
const ROLE_PERMISSIONS: Record<string, string[]> = {
  admin: ["profile.read","profile.update_own","artist.manage_own","media.read","media.publish_own","media.moderate","artist.moderate","subscription.read_own","subscription.manage","payment.read","payment.verify","campaign.manage_own","application.members.manage","application.settings.manage","audit.read"],
  moderator: ["profile.read","media.read","media.moderate","artist.moderate","audit.read"],
  finance: ["profile.read","subscription.read_own","subscription.manage","payment.read","payment.verify","audit.read"],
  artist: ["profile.read","profile.update_own","artist.manage_own","media.read","media.publish_own","campaign.manage_own"],
  user: ["profile.read","profile.update_own","media.read","subscription.read_own"],
};
function uniqueViolation(error: unknown, constraint: string): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { code?: string; constraint?: string };
  return e.code === "23505" && e.constraint === constraint;
}
@Injectable()
export class ApplicationsService {
  constructor(private readonly db: DatabaseService) {}

  async create(actorId: string, input: { slug: string; name: string }) {
    try {
      return await this.db.transaction(async (c) => {
        const inserted = await c.query<AppRow>(
          `INSERT INTO public.dsk_applications (slug,name,owner_user_id)
           VALUES ($1,$2,$3)
           RETURNING id::text,slug,name,status,owner_user_id::text,created_at`,
          [input.slug,input.name,actorId],
        );
        const app = inserted.rows[0];
        if (!app) throw new Error("Application creation returned no row");
        await c.query(
          `INSERT INTO public.dsk_application_members (application_id,user_id,membership_role)
           VALUES ($1,$2,'admin')`, [app.id,actorId],
        );
        const roleIds = new Map<string,string>();
        for (const role of DEFAULT_ROLES) {
          const result = await c.query<{id:string}>(
            `INSERT INTO public.dsk_application_roles (application_id,slug,name,description,is_system)
             VALUES ($1,$2,$3,$4,true) RETURNING id::text`,
            [app.id,role.slug,role.name,role.description],
          );
          const createdRole = result.rows[0];
          if (!createdRole) throw new Error(`Default role creation returned no row: ${role.slug}`);
          roleIds.set(role.slug,createdRole.id);
        }
        const permissions = await c.query<{id:string;slug:string}>(
          "SELECT id::text,slug FROM public.dsk_application_permissions",
        );
        const permissionIds = new Map(permissions.rows.map(p=>[p.slug,p.id]));
        for (const [roleSlug, slugs] of Object.entries(ROLE_PERMISSIONS)) {
          const roleId = roleIds.get(roleSlug);
          if (!roleId) throw new Error(`Missing default role: ${roleSlug}`);
          for (const permissionSlug of slugs) {
            const permissionId = permissionIds.get(permissionSlug);
            if (!permissionId) throw new Error(`Missing seeded permission: ${permissionSlug}`);
            await c.query(
              `INSERT INTO public.dsk_application_role_permissions (application_id,role_id,permission_id)
               VALUES ($1,$2,$3)`,[app.id,roleId,permissionId],
            );
          }
        }
        await c.query(
          `INSERT INTO public.dsk_application_user_roles (application_id,user_id,role_id,assigned_by)
           VALUES ($1,$2,$3,$2)`,[app.id,actorId,roleIds.get("admin") ?? (() => { throw new Error("Missing admin role"); })()],
        );
        await this.audit(c,app.id,actorId,actorId,"application.created","application",app.id,{slug:app.slug});
        return this.mapApp(app);
      });
    } catch (error) {
      if (uniqueViolation(error,"dsk_applications_slug_key")) throw new ConflictException("Application slug is already in use");
      throw error;
    }
  }

  async list(actorId: string) {
    return this.db.transaction(async c => {
      const r = await c.query<AppRow>(
        `SELECT a.id::text,a.slug,a.name,a.status,a.owner_user_id::text,a.created_at
         FROM public.dsk_applications a
         JOIN public.dsk_application_members m ON m.application_id=a.id
         WHERE m.user_id=$1 AND m.status='active' AND a.status='active'
         ORDER BY a.created_at,a.id`,[actorId],
      );
      return r.rows.map(row=>this.mapApp(row));
    });
  }

  async get(actorId: string, applicationId: string) {
    return this.db.transaction(async c => {
      await this.requireMember(c,applicationId,actorId);
      const r = await c.query<AppRow>(
        `SELECT id::text,slug,name,status,owner_user_id::text,created_at
         FROM public.dsk_applications WHERE id=$1`,[applicationId],
      );
      if (!r.rows[0]) throw new NotFoundException("Application not found");
      return this.mapApp(r.rows[0]);
    });
  }

  async roles(actorId: string, applicationId: string) {
    return this.db.transaction(async c => {
      await this.requireMember(c,applicationId,actorId);
      const r=await c.query<RoleRow>(
        `SELECT id::text,slug,name,description,is_system FROM public.dsk_application_roles
         WHERE application_id=$1 ORDER BY is_system DESC,slug`,[applicationId],
      );
      return r.rows;
    });
  }

  async members(actorId: string, applicationId: string) {
    return this.db.transaction(async c => {
      await this.requirePermission(c,applicationId,actorId,"application.members.manage");
      const r=await c.query<MemberRow>(
        `SELECT m.user_id::text, i.email, m.membership_role,m.status,m.created_at,
          COALESCE(array_agg(DISTINCT r.slug) FILTER (WHERE r.slug IS NOT NULL),'{}') AS roles
         FROM public.dsk_application_members m
         LEFT JOIN LATERAL (
           SELECT email FROM public.dsk_user_identities
           WHERE user_id=m.user_id AND email IS NOT NULL AND email_verified_at IS NOT NULL AND status='active'
           ORDER BY (provider='native') DESC,created_at LIMIT 1
         ) i ON true
         LEFT JOIN public.dsk_application_user_roles ur ON ur.application_id=m.application_id AND ur.user_id=m.user_id
           AND (ur.expires_at IS NULL OR ur.expires_at>now())
         LEFT JOIN public.dsk_application_roles r ON r.id=ur.role_id
         WHERE m.application_id=$1
         GROUP BY m.application_id,m.user_id,i.email,m.membership_role,m.status,m.created_at
         ORDER BY m.created_at,m.user_id`,[applicationId],
      );
      return r.rows.map(x=>({...x,created_at:x.created_at.toISOString()}));
    });
  }

  async addMember(actorId: string, applicationId: string, userId: string, roleSlug: string) {
    return this.db.transaction(async c => {
      // Serialize membership mutations before checking privileges to prevent stale authorization.
      const app=await this.application(c,applicationId);
      await this.requirePermission(c,applicationId,actorId,"application.members.manage");
      if (userId===app.owner_user_id) throw new ForbiddenException("The application owner's role cannot be changed");
      if (roleSlug==="admin" && app.owner_user_id!==actorId) throw new ForbiddenException("Only the application owner can grant the admin role");
      const existing=await c.query<{membership_role:"admin"|"member";status:"active"|"suspended"}>(
        "SELECT membership_role,status FROM public.dsk_application_members WHERE application_id=$1 AND user_id=$2 FOR UPDATE",
        [applicationId,userId],
      );
      if (existing.rows[0]?.status==="suspended") {
        throw new ConflictException("Application member is suspended; an explicit reactivation action is required");
      }
      if (existing.rows[0]?.membership_role==="admin" && app.owner_user_id!==actorId) {
        throw new ForbiddenException("Only the application owner can change an administrator's role");
      }
      const role=await c.query<{id:string}>(
        "SELECT id::text FROM public.dsk_application_roles WHERE application_id=$1 AND slug=$2",[applicationId,roleSlug],
      );
      if (!role.rows[0]) throw new NotFoundException("Application role not found");
      const user=await c.query("SELECT 1 FROM public.dsk_users WHERE id=$1",[userId]);
      if (!user.rowCount) throw new NotFoundException("DSK user not found");
      await c.query(
        `INSERT INTO public.dsk_application_members(application_id,user_id,membership_role)
         VALUES($1,$2,$3)
         ON CONFLICT(application_id,user_id) DO UPDATE
         SET membership_role=EXCLUDED.membership_role,status='active',updated_at=now()`,
        [applicationId,userId,roleSlug==="admin"?"admin":"member"],
      );
      // A role assignment replaces the member's previous application role.
      await c.query(
        "DELETE FROM public.dsk_application_user_roles WHERE application_id=$1 AND user_id=$2",
        [applicationId,userId],
      );
      await c.query(
        `INSERT INTO public.dsk_application_user_roles(application_id,user_id,role_id,assigned_by)
         VALUES($1,$2,$3,$4)`,
        [applicationId,userId,role.rows[0].id,actorId],
      );
      await this.audit(c,applicationId,actorId,userId,"member.added","member",userId,{role:roleSlug});
      return {applicationId,userId,role:roleSlug,status:"active"};
    });
  }

  async removeMember(actorId: string, applicationId: string, userId: string) {
    return this.db.transaction(async c => {
      // Serialize membership mutations before checking privileges to prevent stale authorization.
      const app=await this.application(c,applicationId);
      await this.requirePermission(c,applicationId,actorId,"application.members.manage");
      if (app.owner_user_id===userId) throw new ForbiddenException("The application owner cannot be removed");
      const target=await c.query<{membership_role:string}>(
        "SELECT membership_role FROM public.dsk_application_members WHERE application_id=$1 AND user_id=$2 FOR UPDATE",
        [applicationId,userId],
      );
      if (!target.rows[0]) throw new NotFoundException("Application member not found");
      if (target.rows[0].membership_role==="admin") {
        if (app.owner_user_id!==actorId) throw new ForbiddenException("Only the application owner can remove another administrator");
        const count=await c.query<{count:string}>(
          "SELECT count(*)::text AS count FROM public.dsk_application_members WHERE application_id=$1 AND status='active' AND membership_role='admin'",
          [applicationId],
        );
        const activeAdminCount = count.rows[0]?.count;
        if (activeAdminCount === undefined) throw new Error("Administrator count query returned no row");
        if (Number(activeAdminCount)<=1) throw new ConflictException("The last active application administrator cannot be removed");
      }
      await c.query("DELETE FROM public.dsk_application_members WHERE application_id=$1 AND user_id=$2",[applicationId,userId]);
      await this.audit(c,applicationId,actorId,userId,"member.removed","member",userId,{});
      return {applicationId,userId,removed:true};
    });
  }

  async checkPermission(actorId: string, applicationId: string, permission: string) {
    return this.db.transaction(async c => {
      const allowed=await this.hasPermission(c,applicationId,actorId,permission);
      return {applicationId,userId:actorId,permission,allowed};
    });
  }

  async auditLogs(actorId: string, applicationId: string, limit=50) {
    return this.db.transaction(async c => {
      await this.requirePermission(c,applicationId,actorId,"audit.read");
      const r=await c.query(
        `SELECT id::text,actor_user_id::text,subject_user_id::text,event_type,resource_type,resource_id,metadata,created_at
         FROM public.dsk_application_audit_logs WHERE application_id=$1
         ORDER BY created_at DESC,id DESC LIMIT $2`,[applicationId,limit],
      );
      return r.rows;
    });
  }

  private mapApp(row: AppRow) {
    return {id:row.id,slug:row.slug,name:row.name,status:row.status,ownerUserId:row.owner_user_id,createdAt:row.created_at.toISOString()};
  }
  private async application(c: PoolClient,id: string): Promise<AppRow> {
    const r=await c.query<AppRow>(
      "SELECT id::text,slug,name,status,owner_user_id::text,created_at FROM public.dsk_applications WHERE id=$1 FOR UPDATE",[id],
    );
    if (!r.rows[0]) throw new NotFoundException("Application not found");
    return r.rows[0];
  }
  private async requireMember(c: PoolClient, appId: string,userId: string) {
    const r=await c.query(
      `SELECT 1 FROM public.dsk_applications a JOIN public.dsk_application_members m ON m.application_id=a.id
       WHERE a.id=$1 AND a.status='active' AND m.user_id=$2 AND m.status='active'`,[appId,userId],
    );
    if (!r.rowCount) throw new NotFoundException("Application not found");
  }
  private async hasPermission(c: PoolClient,appId: string,userId: string,permission: string): Promise<boolean> {
    const r=await c.query(
      `SELECT 1 FROM public.dsk_applications a
       JOIN public.dsk_application_members m ON m.application_id=a.id AND m.user_id=$2 AND m.status='active'
       JOIN public.dsk_application_user_roles ur ON ur.application_id=a.id AND ur.user_id=m.user_id
         AND (ur.expires_at IS NULL OR ur.expires_at>now())
       JOIN public.dsk_application_role_permissions rp ON rp.application_id=a.id AND rp.role_id=ur.role_id
       JOIN public.dsk_application_permissions p ON p.id=rp.permission_id AND p.slug=$3
       WHERE a.id=$1 AND a.status='active' LIMIT 1`,[appId,userId,permission],
    );
    return Boolean(r.rowCount);
  }
  private async requirePermission(c: PoolClient,appId: string,userId: string,permission: string) {
    if (!(await this.hasPermission(c,appId,userId,permission))) throw new NotFoundException("Application not found");
  }
  private async audit(c: PoolClient,appId: string,actorId: string,subjectId: string,event: string,resource: string,resourceId: string,metadata: Record<string,unknown>) {
    await c.query(
      `INSERT INTO public.dsk_application_audit_logs(application_id,actor_user_id,subject_user_id,event_type,resource_type,resource_id,metadata)
       VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)`,
      [appId,actorId,subjectId,event,resource,resourceId,JSON.stringify(metadata)],
    );
  }
}

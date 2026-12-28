import { Injectable } from "@nestjs/common";
import { DatabaseService } from "../database/database.service";

export type PlatformLogLevel = "info" | "warning" | "error";
export type PlatformLogCategory = "technical" | "audit" | "operational";

@Injectable()
export class PlatformLogsService {
  constructor(private readonly database: DatabaseService) {}

  async record(input: {
    actorId: string | null; level: PlatformLogLevel; category: PlatformLogCategory;
    event: string; method: string; route: string; statusCode: number; durationMs: number;
    organizationId?: string | null; projectId?: string | null; errorCode?: string | null;
  }): Promise<void> {
    await this.database.transaction(async (client) => {
      await client.query(
        "INSERT INTO public.dsk_platform_logs (actor_id, organization_id, project_id, level, category, event, method, route, status_code, duration_ms, error_code) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)",
        [input.actorId, input.organizationId ?? null, input.projectId ?? null, input.level,
          input.category, input.event.slice(0, 120), input.method, input.route.slice(0, 240),
          input.statusCode, Math.max(0, Math.trunc(input.durationMs)), input.errorCode?.slice(0, 80) ?? null],
      );
    });
  }

  async listForActor(actorId: string, filters: { limit: number; level?: PlatformLogLevel | undefined; category?: PlatformLogCategory | undefined }) {
    return this.database.transaction(async (client) => {
      const values: Array<string | number> = [actorId];
      const conditions = ["actor_id = $1"];
      if (filters.level) { values.push(filters.level); conditions.push("level = $" + values.length); }
      if (filters.category) { values.push(filters.category); conditions.push("category = $" + values.length); }
      values.push(filters.limit);
      const result = await client.query(
        'SELECT id::text, organization_id::text AS "organizationId", project_id::text AS "projectId", level, category, event, method, route, status_code AS "statusCode", duration_ms AS "durationMs", error_code AS "errorCode", created_at AS "createdAt" FROM public.dsk_platform_logs WHERE ' +
          conditions.join(" AND ") + " ORDER BY created_at DESC, id DESC LIMIT $" + values.length,
        values,
      );
      return {
        items: result.rows.map((row) => ({ ...row, statusCode: Number(row.statusCode), durationMs: Number(row.durationMs), createdAt: new Date(row.createdAt).toISOString() })),
        count: result.rowCount ?? result.rows.length,
      };
    });
  }
}

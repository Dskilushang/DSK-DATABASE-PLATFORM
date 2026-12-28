import { db } from "@/db";
import { dbRows } from "@/db/schema";
import { coerceValue, keyForColumn, validateValue } from "@/lib/columns";
import { getTableById, listRows } from "@/lib/queries";

export const dynamic = "force-dynamic";

/**
 * GET /api/tables/:id/rows?q=foo&limit=50&sort=asc
 * POST /api/tables/:id/rows  body: { "Nom de la colonne": "valeur", ... }
 */
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const tableId = Number(id);
  if (!Number.isFinite(tableId) || tableId <= 0) {
    return Response.json({ ok: false, error: "Identifiant de table invalide" }, { status: 400 });
  }

  const table = await getTableById(tableId);
  if (!table) return Response.json({ ok: false, error: "Table introuvable" }, { status: 404 });

  const url = new URL(request.url);
  const limit = Math.min(Number(url.searchParams.get("limit") ?? 100) || 100, 1000);

  const rows = await listRows(tableId, {
    search: url.searchParams.get("q") ?? undefined,
    direction: url.searchParams.get("dir") === "desc" ? "desc" : "asc",
    limit,
  });

  return Response.json({
    ok: true,
    table: { id: table.id, name: table.name },
    count: rows.length,
    columns: table.columns.map((column) => ({ id: column.id, name: column.name, type: column.type })),
    rows: rows.map((row) => {
      const record: Record<string, unknown> = { _id: row.id };
      table.columns.forEach((column) => {
        record[column.name] = row.data[keyForColumn(column.id)] ?? null;
      });
      return record;
    }),
  });
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const tableId = Number(id);
  if (!Number.isFinite(tableId) || tableId <= 0) {
    return Response.json({ ok: false, error: "Identifiant de table invalide" }, { status: 400 });
  }

  const table = await getTableById(tableId);
  if (!table) return Response.json({ ok: false, error: "Table introuvable" }, { status: 404 });

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ ok: false, error: "Corps JSON invalide" }, { status: 400 });
  }

  const data: Record<string, unknown> = {};
  const errors: string[] = [];

  for (const column of table.columns) {
    const raw = body[column.name];
    const value = coerceValue(column.type, raw === undefined ? null : raw);
    const error = validateValue(column.type, value);
    if (error) errors.push(`${column.name} : ${error}`);
    if (column.required && (value === null || value === "")) errors.push(`${column.name} est obligatoire.`);
    if (value !== null && value !== undefined) data[keyForColumn(column.id)] = value;
  }

  if (errors.length > 0) {
    return Response.json({ ok: false, errors }, { status: 422 });
  }

  const [created] = await db
    .insert(dbRows)
    .values({ tableId, data })
    .returning({ id: dbRows.id });

  return Response.json({ ok: true, rowId: created.id, data }, { status: 201 });
}

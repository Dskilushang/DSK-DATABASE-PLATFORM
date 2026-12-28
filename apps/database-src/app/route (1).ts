import { getDatabaseBySlug, listRows, listTables } from "@/lib/queries";
import { keyForColumn } from "@/lib/columns";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const database = await getDatabaseBySlug(slug);
  if (!database) {
    return Response.json({ ok: false, error: "Base introuvable" }, { status: 404 });
  }

  const tables = await listTables(database.id);
  const payload = await Promise.all(
    tables.map(async (table) => {
      const rows = await listRows(table.id, { limit: 1000 });
      return {
        id: table.id,
        name: table.name,
        rowCount: table.rowCount,
        columns: table.columns.map((column) => ({
          id: column.id,
          name: column.name,
          type: column.type,
          required: column.required,
        })),
        rows: rows.map((row) => {
          const record: Record<string, unknown> = { _id: row.id };
          table.columns.forEach((column) => {
            record[column.name] = row.data[keyForColumn(column.id)] ?? null;
          });
          return record;
        }),
      };
    }),
  );

  return Response.json({
    ok: true,
    database: {
      id: database.id,
      name: database.name,
      slug: database.slug,
      description: database.description,
      emoji: database.emoji,
      createdAt: database.createdAt,
    },
    tables: payload,
  });
}

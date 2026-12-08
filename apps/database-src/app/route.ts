import { getDatabaseBySlug, getTableById, listRows, listTables } from "@/lib/queries";
import { keyForColumn, valueToString } from "@/lib/columns";

export const dynamic = "force-dynamic";

function csvEscape(value: string): string {
  if (/[",;\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function toCsv(columns: { id: number; name: string; type: string }[], rows: { data: Record<string, unknown> }[]) {
  const header = columns.map((column) => csvEscape(column.name)).join(",");
  const body = rows
    .map((row) =>
      columns
        .map((column) => csvEscape(valueToString(column.type, row.data[keyForColumn(column.id)] ?? null)))
        .join(","),
    )
    .join("\n");
  return `${header}\n${body}`;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const format = url.searchParams.get("format") === "json" ? "json" : "csv";
  const tableId = Number(url.searchParams.get("table"));
  const databaseSlug = url.searchParams.get("db");

  try {
    if (Number.isFinite(tableId) && tableId > 0) {
      const table = await getTableById(tableId);
      if (!table) {
        return Response.json({ ok: false, error: "Table introuvable" }, { status: 404 });
      }
      const rows = await listRows(table.id, { limit: 10000 });
      const records = rows.map((row) => {
        const record: Record<string, unknown> = { _id: row.id };
        table.columns.forEach((column) => {
          record[column.name] = row.data[keyForColumn(column.id)] ?? null;
        });
        return record;
      });

      if (format === "json") {
        return new Response(JSON.stringify({ table: table.name, count: records.length, rows: records }, null, 2), {
          headers: {
            "content-type": "application/json; charset=utf-8",
            "content-disposition": `attachment; filename="${table.name.toLowerCase().replace(/\s+/g, "-")}.json"`,
          },
        });
      }

      return new Response(toCsv(table.columns, rows), {
        headers: {
          "content-type": "text/csv; charset=utf-8",
          "content-disposition": `attachment; filename="${table.name.toLowerCase().replace(/\s+/g, "-")}.csv"`,
        },
      });
    }

    if (databaseSlug) {
      const database = await getDatabaseBySlug(databaseSlug);
      if (!database) {
        return Response.json({ ok: false, error: "Base introuvable" }, { status: 404 });
      }
      const tables = await listTables(database.id);
      const payload = {
        database: { name: database.name, slug: database.slug, description: database.description },
        tables: await Promise.all(
          tables.map(async (table) => {
            const rows = await listRows(table.id, { limit: 10000 });
            return {
              name: table.name,
              columns: table.columns.map((column) => ({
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
        ),
      };

      return new Response(JSON.stringify(payload, null, 2), {
        headers: {
          "content-type": "application/json; charset=utf-8",
          "content-disposition": `attachment; filename="${database.slug}.json"`,
        },
      });
    }

    return Response.json({ ok: false, error: "Indiquez ?table=<id> ou ?db=<slug>" }, { status: 400 });
  } catch {
    return Response.json({ ok: false, error: "Export impossible" }, { status: 500 });
  }
}

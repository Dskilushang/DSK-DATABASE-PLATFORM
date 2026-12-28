import { notFound } from "next/navigation";

import { Workspace } from "@/components/workspace";
import type { WorkspaceRow, WorkspaceTable } from "@/components/workspace";
import { getDatabaseBySlug, listRows, listTables } from "@/lib/queries";

export const dynamic = "force-dynamic";

export default async function DatabaseWorkspacePage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ table?: string; q?: string; sort?: string; dir?: string }>;
}) {
  const { slug } = await params;
  const query = await searchParams;

  const database = await getDatabaseBySlug(slug);
  if (!database) notFound();

  const tables = await listTables(database.id);

  const requestedId = Number(query.table);
  const activeTable =
    tables.find((table) => table.id === requestedId) ?? (tables.length > 0 ? tables[0]! : null);

  let rows: WorkspaceRow[] = [];
  if (activeTable) {
    const sortColumnId = query.sort ? Number(query.sort) : null;
    const sortColumn = sortColumnId ? activeTable.columns.find((column) => column.id === sortColumnId) : null;
    const stored = await listRows(activeTable.id, {
      search: query.q,
      sortColumnId: sortColumnId && sortColumn ? sortColumnId : null,
      sortType: sortColumn?.type,
      direction: query.dir === "desc" ? "desc" : "asc",
    });
    rows = stored.map((row) => ({
      id: row.id,
      data: row.data,
      updatedAt: row.updatedAt.toISOString(),
    }));
  }

  const workspaceTables: WorkspaceTable[] = tables.map((table) => ({
    id: table.id,
    name: table.name,
    rowCount: table.rowCount,
    columns: table.columns.map((column) => ({
      id: column.id,
      name: column.name,
      type: column.type,
      required: column.required,
    })),
  }));

  const activeWorkspaceTable =
    workspaceTables.find((table) => table.id === activeTable?.id) ?? workspaceTables[0] ?? null;

  return (
    <Workspace
      databaseId={database.id}
      slug={database.slug}
      name={database.name}
      emoji={database.emoji}
      description={database.description}
      tables={workspaceTables}
      activeTable={activeWorkspaceTable}
      rows={rows}
      query={{
        q: query.q ?? "",
        sort: query.sort ?? "",
        dir: query.dir === "desc" ? "desc" : "asc",
      }}
    />
  );
}

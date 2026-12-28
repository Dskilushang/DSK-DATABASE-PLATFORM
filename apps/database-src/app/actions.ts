"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, sql } from "drizzle-orm";

import { db, pool } from "@/db";
import { databases, dbColumns, dbRows, dbTables } from "@/db/schema";
import type { DbColumnRow } from "@/db/schema";
import { coerceValue, isColumnType, keyForColumn, slugify, validateValue } from "@/lib/columns";
import { ensureReady, getDatabaseById, uniqueSlug } from "@/lib/queries";

export type ActionResult = { ok: boolean; error?: string; tableId?: number };

const TEMPLATES: Record<string, { name: string; columns: { name: string; type: string; required?: boolean }[]; rows?: unknown[][] }> = {
  empty: { name: "Données", columns: [{ name: "Nom", type: "text", required: true }] },
  contacts: {
    name: "Contacts",
    columns: [
      { name: "Nom complet", type: "text", required: true },
      { name: "E-mail", type: "email" },
      { name: "Téléphone", type: "text" },
      { name: "Ville", type: "text" },
      { name: "Client actif", type: "boolean" },
    ],
  },
  tasks: {
    name: "Tâches",
    columns: [
      { name: "Intitulé", type: "text", required: true },
      { name: "Responsable", type: "text" },
      { name: "Échéance", type: "date" },
      { name: "Priorité", type: "number" },
      { name: "Terminée", type: "boolean" },
    ],
  },
  products: {
    name: "Produits",
    columns: [
      { name: "Référence", type: "text", required: true },
      { name: "Libellé", type: "text" },
      { name: "Prix", type: "number" },
      { name: "Stock", type: "number" },
      { name: "Fiche produit", type: "url" },
    ],
    rows: [
      ["SKU-001", "Carnet A5 recyclé", 8.5, 120, null],
      ["SKU-002", "Stylo bille bleu", 1.2, 540, null],
    ],
  },
};

function cleanName(input: FormDataEntryValue | null | undefined): string {
  return typeof input === "string" ? input.trim() : "";
}

async function refresh(slug: string | null | undefined) {
  if (slug) revalidatePath(`/db/${slug}`);
  revalidatePath("/");
}

async function slugForDatabase(databaseId: number): Promise<string | null> {
  const record = await getDatabaseById(databaseId);
  return record?.slug ?? null;
}

export async function createDatabaseAction(formData: FormData): Promise<void> {
  await ensureReady();

  const name = cleanName(formData.get("name")).slice(0, 80);
  if (name.length < 2) {
    redirect("/?error=name");
  }

  const description = cleanName(formData.get("description")).slice(0, 240);
  const emoji = cleanName(formData.get("emoji")) || "🗄️";
  const templateKey = cleanName(formData.get("template")) || "empty";
  const template = TEMPLATES[templateKey] ?? TEMPLATES.empty;

  const slug = await uniqueSlug(name);
  const [created] = await db
    .insert(databases)
    .values({ name, slug, description, emoji: emoji.slice(0, 4) })
    .returning({ id: databases.id });

  const [table] = await db
    .insert(dbTables)
    .values({ databaseId: created.id, name: template.name, position: 0 })
    .returning({ id: dbTables.id });

  const columnIds: number[] = [];
  for (const [index, column] of template.columns.entries()) {
    const [inserted] = await db
      .insert(dbColumns)
      .values({
        tableId: table.id,
        name: column.name,
        type: isColumnType(column.type) ? column.type : "text",
        required: column.required ?? false,
        position: index,
      })
      .returning({ id: dbColumns.id });
    columnIds.push(inserted.id);
  }

  for (const values of template.rows ?? []) {
    const data: Record<string, unknown> = {};
    columnIds.forEach((columnId, index) => {
      const value = values[index];
      if (value !== null && value !== undefined) data[keyForColumn(columnId)] = value;
    });
    await db.insert(dbRows).values({ tableId: table.id, data });
  }

  revalidatePath("/");
  redirect(`/db/${slug}`);
}

export async function deleteDatabaseAction(databaseId: number): Promise<ActionResult> {
  await ensureReady();
  await db.delete(databases).where(eq(databases.id, databaseId));
  revalidatePath("/");
  return { ok: true };
}

export async function createTableAction(
  databaseId: number,
  name: string,
  columns: { name: string; type: string; required: boolean }[],
): Promise<ActionResult> {
  await ensureReady();

  const trimmed = name.trim().slice(0, 60);
  if (trimmed.length < 2) return { ok: false, error: "Le nom de la table doit contenir au moins 2 caractères." };

  const existing = await db
    .select({ id: dbTables.id })
    .from(dbTables)
    .where(and(eq(dbTables.databaseId, databaseId), eq(dbTables.name, trimmed)))
    .limit(1);
  if (existing.length > 0) return { ok: false, error: "Une table porte déjà ce nom dans cette base." };

  const [count] = await db
    .select({ value: sql<number>`count(*)::int` })
    .from(dbTables)
    .where(eq(dbTables.databaseId, databaseId));

  const [table] = await db
    .insert(dbTables)
    .values({ databaseId, name: trimmed, position: Number(count?.value ?? 0) })
    .returning({ id: dbTables.id });

  const validColumns = columns
    .map((column) => ({
      name: column.name.trim().slice(0, 60),
      type: isColumnType(column.type) ? column.type : "text",
      required: Boolean(column.required),
    }))
    .filter((column) => column.name.length > 0);

  if (validColumns.length > 0) {
    await db.insert(dbColumns).values(
      validColumns.map((column, index) => ({ tableId: table.id, ...column, position: index })),
    );
  }

  await refresh(await slugForDatabase(databaseId));
  return { ok: true, tableId: table.id };
}

export async function renameTableAction(tableId: number, name: string): Promise<ActionResult> {
  await ensureReady();
  const trimmed = name.trim().slice(0, 60);
  if (trimmed.length < 2) return { ok: false, error: "Nom trop court." };
  await db.update(dbTables).set({ name: trimmed }).where(eq(dbTables.id, tableId));
  return { ok: true };
}

export async function deleteTableAction(tableId: number): Promise<ActionResult> {
  await ensureReady();
  const [table] = await db.select().from(dbTables).where(eq(dbTables.id, tableId)).limit(1);
  if (!table) return { ok: false, error: "Table introuvable." };
  await db.delete(dbTables).where(eq(dbTables.id, tableId));
  await refresh(await slugForDatabase(table.databaseId));
  return { ok: true };
}

export async function addColumnAction(
  tableId: number,
  name: string,
  type: string,
  required: boolean,
): Promise<ActionResult> {
  await ensureReady();
  const trimmed = name.trim().slice(0, 60);
  if (trimmed.length < 2) return { ok: false, error: "Le nom de la colonne doit contenir au moins 2 caractères." };

  const [table] = await db.select().from(dbTables).where(eq(dbTables.id, tableId)).limit(1);
  if (!table) return { ok: false, error: "Table introuvable." };

  const existing = await db
    .select({ id: dbColumns.id })
    .from(dbColumns)
    .where(and(eq(dbColumns.tableId, tableId), eq(dbColumns.name, trimmed)))
    .limit(1);
  if (existing.length > 0) return { ok: false, error: "Cette colonne existe déjà." };

  const [count] = await db
    .select({ value: sql<number>`count(*)::int` })
    .from(dbColumns)
    .where(eq(dbColumns.tableId, tableId));

  await db.insert(dbColumns).values({
    tableId,
    name: trimmed,
    type: isColumnType(type) ? type : "text",
    required,
    position: Number(count?.value ?? 0),
  });

  await refresh(await slugForDatabase(table.databaseId));
  return { ok: true };
}

export async function updateColumnAction(
  columnId: number,
  name: string,
  type: string,
  required: boolean,
): Promise<ActionResult> {
  await ensureReady();
  const trimmed = name.trim().slice(0, 60);
  if (trimmed.length < 2) return { ok: false, error: "Nom de colonne trop court." };

  const [column] = await db.select().from(dbColumns).where(eq(dbColumns.id, columnId)).limit(1);
  if (!column) return { ok: false, error: "Colonne introuvable." };

  await db
    .update(dbColumns)
    .set({
      name: trimmed,
      type: isColumnType(type) ? type : "text",
      required,
    })
    .where(eq(dbColumns.id, columnId));

  await refresh(await slugForDatabase(await databaseIdOfColumn(column)));
  return { ok: true };
}

async function databaseIdOfColumn(column: DbColumnRow): Promise<number> {
  const [table] = await db
    .select({ databaseId: dbTables.databaseId })
    .from(dbTables)
    .where(eq(dbTables.id, column.tableId))
    .limit(1);
  return table?.databaseId ?? 0;
}

export async function deleteColumnAction(columnId: number): Promise<ActionResult> {
  await ensureReady();
  const [column] = await db.select().from(dbColumns).where(eq(dbColumns.id, columnId)).limit(1);
  if (!column) return { ok: false, error: "Colonne introuvable." };

  await pool.query(`UPDATE db_rows SET data = data - $1::text WHERE table_id = $2`, [
    keyForColumn(columnId),
    column.tableId,
  ]);
  await db.delete(dbColumns).where(eq(dbColumns.id, columnId));

  await refresh(await slugForDatabase(await databaseIdOfColumn(column)));
  return { ok: true };
}

type RawValues = Record<string, string | boolean | null>;

async function normalizeValues(
  columns: DbColumnRow[],
  raw: RawValues,
): Promise<{ data: Record<string, unknown> } | { error: string }> {
  const data: Record<string, unknown> = {};

  for (const column of columns) {
    const value = coerceValue(column.type, raw[String(column.id)] ?? null);
    const error = validateValue(column.type, value);
    if (error) return { error: `${column.name} : ${error}` };
    if (column.required && (value === null || value === undefined || value === "")) {
      return { error: `${column.name} est obligatoire.` };
    }
    data[keyForColumn(column.id)] = value;
  }

  return { data };
}

export async function saveRowAction(
  rowId: number,
  tableId: number,
  raw: RawValues,
): Promise<ActionResult> {
  await ensureReady();
  const columns = await db.select().from(dbColumns).where(eq(dbColumns.tableId, tableId));
  if (columns.length === 0) return { ok: false, error: "Ajoutez d'abord une colonne." };

  const normalized = await normalizeValues(columns, raw);
  if ("error" in normalized) return { ok: false, error: normalized.error };

  await db
    .update(dbRows)
    .set({ data: normalized.data, updatedAt: new Date() })
    .where(eq(dbRows.id, rowId));

  const [table] = await db.select().from(dbTables).where(eq(dbTables.id, tableId)).limit(1);
  await refresh(table ? await slugForDatabase(table.databaseId) : null);
  return { ok: true };
}

export async function createRowAction(tableId: number, raw: RawValues): Promise<ActionResult> {
  await ensureReady();
  const columns = await db.select().from(dbColumns).where(eq(dbColumns.tableId, tableId));
  if (columns.length === 0) return { ok: false, error: "Ajoutez d'abord une colonne." };

  const normalized = await normalizeValues(columns, raw);
  if ("error" in normalized) return { ok: false, error: normalized.error };

  await db.insert(dbRows).values({ tableId, data: normalized.data });

  const [table] = await db.select().from(dbTables).where(eq(dbTables.id, tableId)).limit(1);
  await refresh(table ? await slugForDatabase(table.databaseId) : null);
  return { ok: true };
}

export async function deleteRowAction(rowId: number): Promise<ActionResult> {
  await ensureReady();
  const [row] = await db.select().from(dbRows).where(eq(dbRows.id, rowId)).limit(1);
  if (!row) return { ok: false, error: "Ligne introuvable." };
  await db.delete(dbRows).where(eq(dbRows.id, rowId));
  const [table] = await db.select().from(dbTables).where(eq(dbTables.id, row.tableId)).limit(1);
  await refresh(table ? await slugForDatabase(table.databaseId) : null);
  return { ok: true };
}

export async function duplicateRowAction(rowId: number): Promise<ActionResult> {
  await ensureReady();
  const [row] = await db.select().from(dbRows).where(eq(dbRows.id, rowId)).limit(1);
  if (!row) return { ok: false, error: "Ligne introuvable." };
  await db.insert(dbRows).values({ tableId: row.tableId, data: row.data });
  const [table] = await db.select().from(dbTables).where(eq(dbTables.id, row.tableId)).limit(1);
  await refresh(table ? await slugForDatabase(table.databaseId) : null);
  return { ok: true };
}

export async function deleteAllRowsAction(tableId: number): Promise<ActionResult> {
  await ensureReady();
  await db.delete(dbRows).where(eq(dbRows.tableId, tableId));
  const [table] = await db.select().from(dbTables).where(eq(dbTables.id, tableId)).limit(1);
  await refresh(table ? await slugForDatabase(table.databaseId) : null);
  return { ok: true };
}

export async function generateSlugPreview(name: string): Promise<string> {
  return slugify(name);
}

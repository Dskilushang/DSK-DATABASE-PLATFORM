import { pool } from "@/db";
import { db } from "@/db";
import { databases, dbColumns, dbRows, dbTables } from "@/db/schema";
import type { DatabaseRow, DbColumnRow } from "@/db/schema";
import { asc, eq, inArray } from "drizzle-orm";
import { isColumnType, keyForColumn, slugify } from "@/lib/columns";

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS databases (
    id serial PRIMARY KEY,
    name text NOT NULL,
    slug text NOT NULL,
    description text NOT NULL DEFAULT '',
    emoji text NOT NULL DEFAULT '🗄️',
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS databases_slug_key ON databases (slug)`,
  `CREATE TABLE IF NOT EXISTS db_tables (
    id serial PRIMARY KEY,
    database_id integer NOT NULL REFERENCES databases(id) ON DELETE CASCADE,
    name text NOT NULL,
    position integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS db_tables_database_name_key ON db_tables (database_id, name)`,
  `CREATE INDEX IF NOT EXISTS db_tables_database_idx ON db_tables (database_id)`,
  `CREATE TABLE IF NOT EXISTS db_columns (
    id serial PRIMARY KEY,
    table_id integer NOT NULL REFERENCES db_tables(id) ON DELETE CASCADE,
    name text NOT NULL,
    type text NOT NULL DEFAULT 'text',
    required boolean NOT NULL DEFAULT false,
    position integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS db_columns_table_idx ON db_columns (table_id)`,
  `CREATE TABLE IF NOT EXISTS db_rows (
    id serial PRIMARY KEY,
    table_id integer NOT NULL REFERENCES db_tables(id) ON DELETE CASCADE,
    data jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS db_rows_table_idx ON db_rows (table_id)`,
];

const globalForSetup = globalThis as typeof globalThis & {
  __baseLibreReady?: Promise<void>;
};

async function runSetup(): Promise<void> {
  for (const statement of SCHEMA_STATEMENTS) {
    await pool.query(statement);
  }
  await seedDemoDatabase();
}

/** Idempotent: creates the physical tables if missing and seeds a demo base once. */
export function ensureReady(): Promise<void> {
  if (!globalForSetup.__baseLibreReady) {
    globalForSetup.__baseLibreReady = runSetup().catch((error) => {
      globalForSetup.__baseLibreReady = undefined;
      throw error;
    });
  }
  return globalForSetup.__baseLibreReady;
}

export type DatabaseSummary = DatabaseRow & {
  tableCount: number;
  rowCount: number;
  columnCount: number;
};

type StatsRow = {
  id: number;
  name: string;
  slug: string;
  description: string;
  emoji: string;
  created_at: Date;
  table_count: string | number;
  row_count: string | number;
  column_count: string | number;
};

export async function listDatabases(): Promise<DatabaseSummary[]> {
  await ensureReady();
  const result = await pool.query<StatsRow>(`
    SELECT d.*,
      COALESCE(t.table_count, 0) AS table_count,
      COALESCE(t.column_count, 0) AS column_count,
      COALESCE(r.row_count, 0) AS row_count
    FROM databases d
    LEFT JOIN (
      SELECT dt.database_id AS database_id,
             count(DISTINCT dt.id) AS table_count,
             count(dc.id) AS column_count
      FROM db_tables dt
      LEFT JOIN db_columns dc ON dc.table_id = dt.id
      GROUP BY dt.database_id
    ) t ON t.database_id = d.id
    LEFT JOIN (
      SELECT dt.database_id AS database_id, count(dr.id) AS row_count
      FROM db_tables dt
      LEFT JOIN db_rows dr ON dr.table_id = dt.id
      GROUP BY dt.database_id
    ) r ON r.database_id = d.id
    ORDER BY d.created_at ASC
  `);

  return result.rows.map((row) => ({
    id: Number(row.id),
    name: row.name,
    slug: row.slug,
    description: row.description ?? "",
    emoji: row.emoji ?? "🗄️",
    createdAt: new Date(row.created_at),
    tableCount: Number(row.table_count ?? 0),
    rowCount: Number(row.row_count ?? 0),
    columnCount: Number(row.column_count ?? 0),
  }));
}

export async function getDatabaseBySlug(slug: string): Promise<DatabaseRow | null> {
  await ensureReady();
  const [row] = await db.select().from(databases).where(eq(databases.slug, slug)).limit(1);
  return row ?? null;
}

export async function getDatabaseById(id: number): Promise<DatabaseRow | null> {
  await ensureReady();
  const [row] = await db.select().from(databases).where(eq(databases.id, id)).limit(1);
  return row ?? null;
}

export type TableSummary = {
  id: number;
  name: string;
  position: number;
  rowCount: number;
  columns: DbColumnRow[];
};

export async function listTables(databaseId: number): Promise<TableSummary[]> {
  await ensureReady();
  const tables = await db
    .select()
    .from(dbTables)
    .where(eq(dbTables.databaseId, databaseId))
    .orderBy(asc(dbTables.position), asc(dbTables.id));

  if (tables.length === 0) return [];

  const tableIds = tables.map((table) => table.id);
  const columns = await db
    .select()
    .from(dbColumns)
    .where(inArray(dbColumns.tableId, tableIds))
    .orderBy(asc(dbColumns.position), asc(dbColumns.id));

  const counts = await pool.query<{ table_id: number; row_count: string }>(
    `SELECT table_id, count(*)::text AS row_count FROM db_rows WHERE table_id = ANY($1::int[]) GROUP BY table_id`,
    [tableIds],
  );
  const countMap = new Map(counts.rows.map((row) => [Number(row.table_id), Number(row.row_count)]));

  return tables.map((table) => ({
    id: table.id,
    name: table.name,
    position: table.position,
    rowCount: countMap.get(table.id) ?? 0,
    columns: columns.filter((column) => column.tableId === table.id),
  }));
}

export type StoredRow = {
  id: number;
  data: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
};

export type RowQueryOptions = {
  search?: string;
  sortColumnId?: number | null;
  sortType?: string;
  direction?: "asc" | "desc";
  limit?: number;
};

export async function listRows(tableId: number, options: RowQueryOptions = {}): Promise<StoredRow[]> {
  await ensureReady();

  const params: unknown[] = [tableId];
  let whereClause = "table_id = $1";

  const search = options.search?.trim();
  if (search) {
    params.push(`%${search}%`);
    whereClause += ` AND data::text ILIKE $${params.length}`;
  }

  const direction = options.direction === "desc" ? "DESC" : "ASC";
  let orderClause = `id ${direction}`;
  if (options.sortColumnId) {
    const key = keyForColumn(options.sortColumnId);
    const type = isColumnType(options.sortType ?? "") ? (options.sortType as string) : "text";
    orderClause =
      type === "number"
        ? `nullif(data->>'${key}', '')::numeric ${direction}`
        : `(data->>'${key}') ${direction}`;
  }

  params.push(options.limit ?? 200);
  const result = await pool.query<{
    id: number;
    data: Record<string, unknown>;
    created_at: Date;
    updated_at: Date;
  }>(
    `SELECT id, data, created_at, updated_at FROM db_rows
     WHERE ${whereClause}
     ORDER BY ${orderClause} NULLS LAST
     LIMIT $${params.length}`,
    params,
  );

  return result.rows.map((row) => ({
    id: Number(row.id),
    data: (row.data ?? {}) as Record<string, unknown>,
    createdAt: new Date(row.created_at),
    updatedAt: new Date(row.updated_at),
  }));
}

export async function getTableById(
  tableId: number,
): Promise<{ id: number; name: string; databaseId: number; columns: DbColumnRow[] } | null> {
  await ensureReady();
  const [table] = await db.select().from(dbTables).where(eq(dbTables.id, tableId)).limit(1);
  if (!table) return null;
  const columns = await db
    .select()
    .from(dbColumns)
    .where(eq(dbColumns.tableId, tableId))
    .orderBy(asc(dbColumns.position), asc(dbColumns.id));
  return { id: table.id, name: table.name, databaseId: table.databaseId, columns };
}

export async function countRows(tableId: number): Promise<number> {
  await ensureReady();
  const result = await pool.query<{ total: string }>(
    `SELECT count(*)::text AS total FROM db_rows WHERE table_id = $1`,
    [tableId],
  );
  return Number(result.rows[0]?.total ?? 0);
}

export async function uniqueSlug(name: string): Promise<string> {
  const base = slugify(name);
  let candidate = base;
  let suffix = 1;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const [existing] = await db
      .select({ id: databases.id })
      .from(databases)
      .where(eq(databases.slug, candidate))
      .limit(1);
    if (!existing) return candidate;
    suffix += 1;
    candidate = `${base}-${suffix}`;
  }
}

/* ------------------------------------------------------------------ */
/* Demo seed                                                           */
/* ------------------------------------------------------------------ */

type SeedTable = {
  name: string;
  columns: { name: string; type: string; required?: boolean }[];
  rows: unknown[][];
};

const DEMO: {
  name: string;
  emoji: string;
  description: string;
  tables: SeedTable[];
} = {
  name: "Studio Films",
  emoji: "🎬",
  description: "Base de démonstration : catalogue de films et membre du club.",
  tables: [
    {
      name: "Films",
      columns: [
        { name: "Titre", type: "text", required: true },
        { name: "Réalisateur", type: "text" },
        { name: "Année", type: "number" },
        { name: "Note", type: "number" },
        { name: "Vu", type: "boolean" },
        { name: "Bande-annonce", type: "url" },
      ],
      rows: [
        ["Interstellar", "Christopher Nolan", 2014, 9.1, true, "https://www.imdb.com/title/tt0816692/"],
        ["Le Fabuleux Destin d'Amélie Poulain", "Jean-Pierre Jeunet", 2001, 8.3, true, null],
        ["Parasite", "Bong Joon-ho", 2019, 8.5, false, "https://www.imdb.com/title/tt6751668/"],
        ["La Haine", "Mathieu Kassovitz", 1995, 8.1, true, null],
        ["Dune", "Denis Villeneuve", 2021, 8.0, false, null],
        ["Spirited Away", "Hayao Miyazaki", 2001, 8.6, true, null],
        ["Whiplash", "Damien Chazelle", 2014, 8.9, false, null],
      ],
    },
    {
      name: "Membres",
      columns: [
        { name: "Nom", type: "text", required: true },
        { name: "E-mail", type: "email" },
        { name: "Ville", type: "text" },
        { name: "Cotisation payée", type: "boolean" },
        { name: "Inscription", type: "date" },
      ],
      rows: [
        ["Camille Roux", "camille.roux@example.com", "Lyon", true, "2024-02-11"],
        ["Yanis Belkacem", "yanis.b@example.com", "Marseille", false, "2024-04-02"],
        ["Léa Fontaine", "lea.fontaine@example.com", "Nantes", true, "2023-11-23"],
        ["Tom Vasseur", "tom.vasseur@example.com", "Lille", true, "2025-01-07"],
      ],
    },
  ],
};

async function seedDemoDatabase(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(918273645)");
    const existing = await client.query<{ count: string }>("SELECT count(*)::text AS count FROM databases");
    if (Number(existing.rows[0]?.count ?? 0) > 0) {
      await client.query("COMMIT");
      return;
    }

    const inserted = await client.query<{ id: number }>(
      `INSERT INTO databases (name, slug, description, emoji) VALUES ($1, $2, $3, $4) RETURNING id`,
      [DEMO.name, slugify(DEMO.name), DEMO.description, DEMO.emoji],
    );
    const databaseId = Number(inserted.rows[0].id);

    for (const [tableIndex, table] of DEMO.tables.entries()) {
      const tableResult = await client.query<{ id: number }>(
        `INSERT INTO db_tables (database_id, name, position) VALUES ($1, $2, $3) RETURNING id`,
        [databaseId, table.name, tableIndex],
      );
      const tableId = Number(tableResult.rows[0].id);

      const columnIds: number[] = [];
      for (const [columnIndex, column] of table.columns.entries()) {
        const columnResult = await client.query<{ id: number }>(
          `INSERT INTO db_columns (table_id, name, type, required, position) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
          [tableId, column.name, column.type, column.required ?? false, columnIndex],
        );
        columnIds.push(Number(columnResult.rows[0].id));
      }

      for (const values of table.rows) {
        const data: Record<string, unknown> = {};
        columnIds.forEach((columnId, index) => {
          const value = values[index];
          if (value !== null && value !== undefined) data[keyForColumn(columnId)] = value;
        });
        await client.query(`INSERT INTO db_rows (table_id, data) VALUES ($1, $2::jsonb)`, [
          tableId,
          JSON.stringify(data),
        ]);
      }
    }

    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

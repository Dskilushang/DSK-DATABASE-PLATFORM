import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/**
 * Meta-model: each user "database" is stored as metadata (tables + columns)
 * while the actual values live in a JSONB document per row.
 * That way anyone can design their own schema for free, without migrations.
 */

export const databases = pgTable("databases", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").notNull(),
  description: text("description").notNull().default(""),
  emoji: text("emoji").notNull().default("🗄️"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [uniqueIndex("databases_slug_key").on(table.slug)]);

export const dbTables = pgTable("db_tables", {
  id: serial("id").primaryKey(),
  databaseId: integer("database_id")
    .notNull()
    .references(() => databases.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  position: integer("position").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  uniqueIndex("db_tables_database_name_key").on(table.databaseId, table.name),
  index("db_tables_database_idx").on(table.databaseId),
]);

export const dbColumns = pgTable("db_columns", {
  id: serial("id").primaryKey(),
  tableId: integer("table_id")
    .notNull()
    .references(() => dbTables.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  type: text("type").notNull().default("text"),
  required: boolean("required").notNull().default(false),
  position: integer("position").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("db_columns_table_idx").on(table.tableId),
]);

export const dbRows = pgTable("db_rows", {
  id: serial("id").primaryKey(),
  tableId: integer("table_id")
    .notNull()
    .references(() => dbTables.id, { onDelete: "cascade" }),
  /** Keys are `c<columnId>` so renaming a column never breaks stored data. */
  data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index("db_rows_table_idx").on(table.tableId)]);

export type DatabaseRow = typeof databases.$inferSelect;
export type DbTableRow = typeof dbTables.$inferSelect;
export type DbColumnRow = typeof dbColumns.$inferSelect;
export type DbRowRow = typeof dbRows.$inferSelect;

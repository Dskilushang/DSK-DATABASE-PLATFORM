"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import {
  addColumnAction,
  createRowAction,
  createTableAction,
  deleteAllRowsAction,
  deleteColumnAction,
  deleteRowAction,
  deleteTableAction,
  duplicateRowAction,
  renameTableAction,
  saveRowAction,
  updateColumnAction,
} from "@/app/actions";
import { Banner, Modal } from "@/components/ui";
import { COLUMN_TYPES, columnTypeMeta, keyForColumn, valueToString } from "@/lib/columns";
import { StructurePanel } from "@/components/structure-panel";

export type WorkspaceColumn = {
  id: number;
  name: string;
  type: string;
  required: boolean;
};

export type WorkspaceTable = {
  id: number;
  name: string;
  rowCount: number;
  columns: WorkspaceColumn[];
};

export type WorkspaceRow = {
  id: number;
  data: Record<string, unknown>;
  updatedAt: string;
};

type Drafts = Record<number, Record<number, string>>;

export function Workspace({
  databaseId,
  slug,
  name,
  emoji,
  description,
  tables,
  activeTable,
  rows,
  query,
}: {
  databaseId: number;
  slug: string;
  name: string;
  emoji: string;
  description: string;
  tables: WorkspaceTable[];
  activeTable: WorkspaceTable | null;
  rows: WorkspaceRow[];
  query: { q: string; sort: string; dir: "asc" | "desc" };
}) {
  const router = useRouter();
  const [search, setSearch] = useState(query.q);
  const [drafts, setDrafts] = useState<Drafts>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [modal, setModal] = useState<"table" | "row" | "rename" | null>(null);
  const [showStructure, setShowStructure] = useState(false);

  useEffect(() => {
    setSearch(query.q);
  }, [query.q]);

  useEffect(() => {
    setDrafts({});
  }, [activeTable?.id, query.q, query.sort, query.dir]);

  useEffect(() => {
    if (search === query.q) return;
    const timer = setTimeout(() => {
      const params = new URLSearchParams();
      if (activeTable) params.set("table", String(activeTable.id));
      if (search.trim()) params.set("q", search.trim());
      if (query.sort) {
        params.set("sort", query.sort);
        params.set("dir", query.dir);
      }
      router.push(`/db/${slug}?${params.toString()}`, { scroll: false });
    }, 350);
    return () => clearTimeout(timer);
  }, [search, query.q, query.sort, query.dir, slug, activeTable, router]);

  const isDirty = useMemo(() => {
    return Object.entries(drafts).some(([, values]) => Object.values(values).some((value) => value !== undefined));
  }, [drafts]);

  const totalRows = tables.reduce((sum, table) => sum + table.rowCount, 0);
  const totalColumns = tables.reduce((sum, table) => sum + table.columns.length, 0);

  function run(action: () => Promise<{ ok: boolean; error?: string }>, after?: () => void) {
    setError(null);
    startTransition(async () => {
      const result = await action();
      if (!result.ok && result.error) setError(result.error);
      else after?.();
      router.refresh();
    });
  }

  function setDraft(rowId: number, columnId: number, value: string) {
    setDrafts((previous) => ({
      ...previous,
      [rowId]: { ...(previous[rowId] ?? {}), [columnId]: value },
    }));
  }

  function resetDraft(rowId: number) {
    setDrafts((previous) => {
      const next = { ...previous };
      delete next[rowId];
      return next;
    });
  }

  function draftValue(row: WorkspaceRow, column: WorkspaceColumn): string {
    const draft = drafts[row.id]?.[column.id];
    if (draft !== undefined) return draft;
    return valueToString(column.type, row.data[keyForColumn(column.id)]);
  }

  function toggleSort(column: WorkspaceColumn) {
    const params = new URLSearchParams();
    if (activeTable) params.set("table", String(activeTable.id));
    if (query.q) params.set("q", query.q);
    const sameColumn = query.sort === String(column.id);
    const nextDir = sameColumn && query.dir === "asc" ? "desc" : "asc";
    params.set("sort", String(column.id));
    params.set("dir", nextDir);
    router.push(`/db/${slug}?${params.toString()}`, { scroll: false });
  }

  function rowHasChanges(rowId: number) {
    return Object.keys(drafts[rowId] ?? {}).length > 0;
  }

  return (
    <div className="space-y-6">
      {/* Database header */}
      <section className="rise panel p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl border border-slate-700/60 bg-slate-900/70 text-2xl">
              {emoji}
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-semibold text-white sm:text-2xl">{name}</h1>
                <span className="chip">/db/{slug}</span>
              </div>
              <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-slate-400 sm:text-sm">
                {description || "Aucune description pour cette base."}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <span className="chip">{tables.length} tables</span>
                <span className="chip">{totalColumns} colonnes</span>
                <span className="chip text-emerald-300">{totalRows} lignes</span>
                <Link href={`/api/databases/${slug}`} className="chip text-cyan-300 hover:border-cyan-400/50">
                  API JSON →
                </Link>
              </div>
            </div>
          </div>

          <div className="flex flex-col items-end gap-2">
            <button type="button" className="btn btn-primary" onClick={() => setModal("table")}>
              ＋ Nouvelle table
            </button>
            <Link href="/" className="btn btn-ghost">
              ← Toutes mes bases
            </Link>
          </div>
        </div>
      </section>

      {error ? <Banner message={error} /> : null}

      <div className="grid gap-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
        {/* Tables sidebar */}
        <aside className="panel h-fit p-3">
          <p className="px-2 pb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Tables
          </p>
          <ul className="space-y-1">
            {tables.map((table) => {
              const active = activeTable?.id === table.id;
              return (
                <li key={table.id}>
                  <Link
                    href={`/db/${slug}?table=${table.id}`}
                    scroll={false}
                    className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm transition ${
                      active
                        ? "bg-gradient-to-r from-cyan-500/20 to-emerald-500/10 text-slate-100 ring-1 ring-cyan-400/30"
                        : "text-slate-400 hover:bg-slate-800/60 hover:text-slate-200"
                    }`}
                  >
                    <span className="truncate">{table.name}</span>
                    <span className="shrink-0 text-[11px] text-slate-500">{table.rowCount}</span>
                  </Link>
                </li>
              );
            })}
            {tables.length === 0 ? (
              <li className="px-3 py-6 text-center text-xs text-slate-500">
                Aucune table.
                <br />
                Créez la première ↑
              </li>
            ) : null}
          </ul>
          <button
            type="button"
            className="mt-3 w-full rounded-lg border border-dashed border-slate-700 px-3 py-2 text-xs text-slate-400 transition hover:border-cyan-400/50 hover:text-cyan-300"
            onClick={() => setModal("table")}
          >
            ＋ Ajouter une table
          </button>
        </aside>

        {/* Table content */}
        <section className="space-y-4">
          {activeTable ? (
            <>
              <div className="panel p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <h2 className="text-base font-semibold text-slate-100">{activeTable.name}</h2>
                    <span className="chip">{activeTable.columns.length} colonnes</span>
                    <span className="chip text-emerald-300">
                      {query.q ? `${rows.length} / ${activeTable.rowCount} résultats` : `${activeTable.rowCount} lignes`}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => setModal("row")}
                      disabled={activeTable.columns.length === 0}
                    >
                      ＋ Ligne
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => setShowStructure((value) => !value)}
                    >
                      {showStructure ? "Masquer la structure" : "Structure"}
                    </button>
                    <button type="button" className="btn btn-ghost" onClick={() => setModal("rename")}>
                      Renommer
                    </button>
                    <a
                      className="btn btn-ghost"
                      href={`/api/export?table=${activeTable.id}&format=csv`}
                    >
                      CSV
                    </a>
                    <a
                      className="btn btn-ghost"
                      href={`/api/export?table=${activeTable.id}&format=json`}
                    >
                      JSON
                    </a>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Rechercher dans toutes les colonnes…"
                    className="field sm:max-w-xs"
                  />
                  {query.q ? (
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => {
                        setSearch("");
                        const params = new URLSearchParams();
                        params.set("table", String(activeTable.id));
                        router.push(`/db/${slug}?${params.toString()}`, { scroll: false });
                      }}
                    >
                      Réinitialiser
                    </button>
                  ) : null}
                  {isDirty ? (
                    <span className="chip border-amber-400/40 bg-amber-400/10 text-amber-300">
                      Modifications non enregistrées
                    </span>
                  ) : null}
                  <span className="ml-auto flex items-center gap-2">
                    <button
                      type="button"
                      className="btn btn-danger"
                      onClick={() => {
                        if (!window.confirm("Supprimer cette table et toutes ses lignes ?")) return;
                        run(() => deleteTableAction(activeTable.id), () =>
                          router.push(`/db/${slug}`, { scroll: false }),
                        );
                      }}
                    >
                      Supprimer la table
                    </button>
                  </span>
                </div>
              </div>

              {showStructure ? (
                <StructurePanel
                  tableId={activeTable.id}
                  columns={activeTable.columns}
                  onAddColumn={(columnName, type, required) =>
                    addColumnAction(activeTable.id, columnName, type, required)
                  }
                  onUpdateColumn={(columnId, columnName, type, required) =>
                    updateColumnAction(columnId, columnName, type, required)
                  }
                  onDeleteColumn={(columnId) => deleteColumnAction(columnId)}
                  onClearRows={() => deleteAllRowsAction(activeTable.id)}
                />
              ) : null}

              {activeTable.columns.length === 0 ? (
                <div className="panel p-10 text-center">
                  <p className="text-sm text-slate-300">Cette table n&apos;a pas encore de colonnes.</p>
                  <p className="mt-1 text-xs text-slate-500">
                    Ouvrez « Structure » pour définir vos champs (texte, nombre, date…).
                  </p>
                  <button
                    type="button"
                    className="btn btn-primary mt-4"
                    onClick={() => setShowStructure(true)}
                  >
                    Définir la structure
                  </button>
                </div>
              ) : rows.length === 0 ? (
                <div className="panel p-10 text-center">
                  <p className="text-sm text-slate-300">
                    {query.q ? "Aucune ligne ne correspond à la recherche." : "Aucune ligne dans cette table."}
                  </p>
                  <button
                    type="button"
                    className="btn btn-primary mt-4"
                    onClick={() => setModal("row")}
                  >
                    Ajouter la première ligne
                  </button>
                </div>
              ) : (
                <div className="panel overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-sm">
                      <thead>
                        <tr className="border-b border-slate-700/60 bg-slate-900/60">
                          <th className="w-14 px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                            #
                          </th>
                          {activeTable.columns.map((column) => {
                            const meta = columnTypeMeta(column.type);
                            const sorted = query.sort === String(column.id);
                            return (
                              <th key={column.id} className="px-3 py-2.5 text-left align-top">
                                <button
                                  type="button"
                                  onClick={() => toggleSort(column)}
                                  className="group flex items-center gap-2 text-left"
                                  title={`Trier par ${column.name}`}
                                >
                                  <span className="text-xs font-semibold text-slate-200">
                                    {column.name}
                                  </span>
                                  {column.required ? (
                                    <span className="text-[10px] text-rose-400" title="Obligatoire">
                                      ●
                                    </span>
                                  ) : null}
                                  <span className="chip">{meta.icon} {meta.label}</span>
                                  <span
                                    className={`text-[10px] ${
                                      sorted ? "text-cyan-300" : "text-slate-600 group-hover:text-slate-400"
                                    }`}
                                  >
                                    {sorted ? (query.dir === "asc" ? "▲" : "▼") : "↕"}
                                  </span>
                                </button>
                              </th>
                            );
                          })}
                          <th className="w-44 px-3 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                            Actions
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((row, index) => {
                          const changed = rowHasChanges(row.id);
                          return (
                            <tr
                              key={row.id}
                              className={`border-b border-slate-800/60 transition ${
                                changed ? "bg-amber-400/[0.06]" : "hover:bg-slate-800/40"
                              }`}
                            >
                              <td className="px-3 py-2 align-top text-xs text-slate-500">{index + 1}</td>
                              {activeTable.columns.map((column) => (
                                <td key={column.id} className="px-2 py-2 align-top">
                                  <CellInput
                                    column={column}
                                    value={draftValue(row, column)}
                                    onChange={(value) => setDraft(row.id, column.id, value)}
                                  />
                                </td>
                              ))}
                              <td className="px-3 py-2 align-top">
                                <div className="flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    className="btn btn-primary"
                                    disabled={!changed || pending}
                                    onClick={() =>
                                      run(() => {
                                        const raw: Record<string, string> = {};
                                        activeTable.columns.forEach((column) => {
                                          raw[String(column.id)] = draftValue(row, column);
                                        });
                                        return saveRowAction(row.id, activeTable.id, raw);
                                      }, () => resetDraft(row.id))
                                    }
                                  >
                                    {pending ? "…" : "Enregistrer"}
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-ghost"
                                    title="Dupliquer"
                                    onClick={() => run(() => duplicateRowAction(row.id))}
                                  >
                                    ⧉
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-danger"
                                    title="Supprimer"
                                    onClick={() => {
                                      if (!window.confirm("Supprimer cette ligne ?")) return;
                                      run(() => deleteRowAction(row.id));
                                    }}
                                  >
                                    ✕
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/60 bg-slate-900/40 px-4 py-2.5 text-[11px] text-slate-500">
                    <span>
                      {rows.length} ligne(s) affichée(s) · 200 max ·{" "}
                      <a className="text-cyan-300 hover:underline" href={`/api/tables/${activeTable.id}/rows`}>
                        lire via l&apos;API
                      </a>
                    </span>
                    <span>Dernière mise à jour de la table : {new Date().toLocaleTimeString("fr-FR")}</span>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="panel p-12 text-center">
              <p className="text-3xl">🗂️</p>
              <p className="mt-3 text-sm text-slate-300">Cette base est vide.</p>
              <p className="mt-1 text-xs text-slate-500">Créez votre première table pour commencer.</p>
              <button type="button" className="btn btn-primary mt-5" onClick={() => setModal("table")}>
                Créer une table
              </button>
            </div>
          )}
        </section>
      </div>

      <NewTableModal
        open={modal === "table"}
        onClose={() => setModal(null)}
        onCreate={async (tableName, columns) => {
          const result = await createTableAction(databaseId, tableName, columns);
          if (result.ok && result.tableId) {
            router.push(`/db/${slug}?table=${result.tableId}`, { scroll: false });
          }
          return result;
        }}
      />

      <RowModal
        open={modal === "row"}
        onClose={() => setModal(null)}
        tableName={activeTable?.name ?? ""}
        columns={activeTable?.columns ?? []}
        onCreate={(values) => createRowAction(activeTable!.id, values)}
      />

      <RenameModal
        open={modal === "rename"}
        onClose={() => setModal(null)}
        initialName={activeTable?.name ?? ""}
        onRename={(value) => renameTableAction(activeTable!.id, value)}
      />
    </div>
  );
}

function CellInput({
  column,
  value,
  onChange,
}: {
  column: WorkspaceColumn;
  value: string;
  onChange: (value: string) => void;
}) {
  const meta = columnTypeMeta(column.type);

  if (meta.input === "checkbox") {
    return (
      <label className="flex items-center gap-2 text-xs text-slate-300">
        <input
          type="checkbox"
          checked={value === "true"}
          onChange={(event) => onChange(event.target.checked ? "true" : "false")}
          className="h-4 w-4 rounded border-slate-600 bg-slate-900 accent-emerald-500"
        />
        {value === "true" ? "Oui" : "Non"}
      </label>
    );
  }

  if (meta.input === "textarea") {
    return (
      <textarea
        value={value}
        rows={2}
        onChange={(event) => onChange(event.target.value)}
        className="field min-w-[12rem] font-mono text-xs"
        placeholder={column.required ? "obligatoire" : "vide"}
      />
    );
  }

  return (
    <input
      type={meta.input}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="field min-w-[9rem]"
      placeholder={column.required ? "obligatoire" : "vide"}
    />
  );
}

export function NewTableModal({
  open,
  onClose,
  onCreate,
}: {
  open: boolean;
  onClose: () => void;
  onCreate: (
    name: string,
    columns: { name: string; type: string; required: boolean }[],
  ) => Promise<{ ok: boolean; error?: string }>;
}) {
  const [name, setName] = useState("");
  const [columns, setColumns] = useState([{ name: "", type: "text", required: false }]);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (open) {
      setName("");
      setColumns([{ name: "", type: "text", required: false }]);
      setError(null);
    }
  }, [open]);

  function submit() {
    setError(null);
    startTransition(async () => {
      const result = await onCreate(
        name,
        columns.map((column) => ({ ...column, name: column.name.trim() })),
      );
      if (!result.ok) setError(result.error ?? "Création impossible.");
      else onClose();
    });
  }

  return (
    <Modal open={open} onClose={onClose} title="Nouvelle table" description="Nommez la table et définissez ses colonnes.">
      {error ? <Banner message={error} /> : null}
      <label className="mt-3 block">
        <span className="mb-1.5 block text-xs font-medium text-slate-400">Nom de la table</span>
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          className="field"
          placeholder="Ex. Clients, Commandes, Notes…"
        />
      </label>

      <div className="mt-4 space-y-2">
        <p className="text-xs font-medium text-slate-400">Colonnes</p>
        {columns.map((column, index) => (
          <div key={index} className="panel-soft grid grid-cols-[minmax(0,1fr)_9rem_auto_auto] items-center gap-2 p-2">
            <input
              value={column.name}
              onChange={(event) => {
                const next = [...columns];
                next[index] = { ...column, name: event.target.value };
                setColumns(next);
              }}
              className="field"
              placeholder={`Colonne ${index + 1}`}
            />
            <select
              value={column.type}
              onChange={(event) => {
                const next = [...columns];
                next[index] = { ...column, type: event.target.value };
                setColumns(next);
              }}
              className="field"
            >
              {COLUMN_TYPES.map((type) => (
                <option key={type.value} value={type.value}>
                  {type.icon} {type.label}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-1.5 text-[11px] text-slate-400">
              <input
                type="checkbox"
                checked={column.required}
                onChange={(event) => {
                  const next = [...columns];
                  next[index] = { ...column, required: event.target.checked };
                  setColumns(next);
                }}
                className="h-3.5 w-3.5 accent-emerald-500"
              />
              requis
            </label>
            <button
              type="button"
              className="btn btn-danger px-2 py-1"
              onClick={() => setColumns(columns.filter((_, i) => i !== index))}
              aria-label="Retirer la colonne"
            >
              ✕
            </button>
          </div>
        ))}
        <button
          type="button"
          className="btn btn-ghost w-full"
          onClick={() => setColumns([...columns, { name: "", type: "text", required: false }])}
        >
          ＋ Ajouter une colonne
        </button>
      </div>

      <div className="mt-6 flex items-center justify-end gap-2">
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          Annuler
        </button>
        <button type="button" className="btn btn-primary" disabled={pending} onClick={submit}>
          {pending ? "Création…" : "Créer la table"}
        </button>
      </div>
    </Modal>
  );
}

function RowModal({
  open,
  onClose,
  tableName,
  columns,
  onCreate,
}: {
  open: boolean;
  onClose: () => void;
  tableName: string;
  columns: WorkspaceColumn[];
  onCreate: (values: Record<string, string>) => Promise<{ ok: boolean; error?: string }>;
}) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (open) {
      setValues({});
      setError(null);
    }
  }, [open]);

  return (
    <Modal open={open} onClose={onClose} title="Ajouter une ligne" description={`Table : ${tableName}`}>
      {error ? <Banner message={error} /> : null}
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {columns.map((column) => {
          const meta = columnTypeMeta(column.type);
          const value = values[String(column.id)] ?? "";
          return (
            <label key={column.id} className="block">
              <span className="mb-1.5 flex items-center gap-2 text-xs font-medium text-slate-400">
                {column.name}
                {column.required ? <span className="text-rose-400">●</span> : null}
                <span className="chip">{meta.label}</span>
              </span>
              {meta.input === "textarea" ? (
                <textarea
                  rows={3}
                  value={value}
                  onChange={(event) =>
                    setValues((previous) => ({ ...previous, [String(column.id)]: event.target.value }))
                  }
                  className="field font-mono text-xs"
                />
              ) : meta.input === "checkbox" ? (
                <select
                  value={value || "false"}
                  onChange={(event) =>
                    setValues((previous) => ({ ...previous, [String(column.id)]: event.target.value }))
                  }
                  className="field"
                >
                  <option value="false">Non</option>
                  <option value="true">Oui</option>
                </select>
              ) : (
                <input
                  type={meta.input === "email" || meta.input === "url" || meta.input === "date" || meta.input === "number" ? meta.input : "text"}
                  value={value}
                  onChange={(event) =>
                    setValues((previous) => ({ ...previous, [String(column.id)]: event.target.value }))
                  }
                  className="field"
                />
              )}
            </label>
          );
        })}
      </div>
      <div className="mt-6 flex items-center justify-end gap-2">
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          Annuler
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={pending}
          onClick={() => {
            setError(null);
            startTransition(async () => {
              const result = await onCreate(values);
              if (!result.ok) setError(result.error ?? "Enregistrement impossible.");
              else onClose();
            });
          }}
        >
          {pending ? "Enregistrement…" : "Ajouter la ligne"}
        </button>
      </div>
    </Modal>
  );
}

function RenameModal({
  open,
  onClose,
  initialName,
  onRename,
}: {
  open: boolean;
  onClose: () => void;
  initialName: string;
  onRename: (name: string) => Promise<{ ok: boolean; error?: string }>;
}) {
  const [value, setValue] = useState(initialName);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (open) {
      setValue(initialName);
      setError(null);
    }
  }, [open, initialName]);

  return (
    <Modal open={open} onClose={onClose} title="Renommer la table" width="max-w-md">
      {error ? <Banner message={error} /> : null}
      <input value={value} onChange={(event) => setValue(event.target.value)} className="field mt-3" />
      <div className="mt-5 flex items-center justify-end gap-2">
        <button type="button" className="btn btn-ghost" onClick={onClose}>
          Annuler
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={pending}
          onClick={() => {
            setError(null);
            startTransition(async () => {
              const result = await onRename(value);
              if (!result.ok) setError(result.error ?? "Renommage impossible.");
              else onClose();
            });
          }}
        >
          {pending ? "…" : "Renommer"}
        </button>
      </div>
    </Modal>
  );
}



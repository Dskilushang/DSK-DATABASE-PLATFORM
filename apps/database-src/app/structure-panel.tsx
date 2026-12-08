"use client";

import { useEffect, useState, useTransition } from "react";

import { Banner } from "@/components/ui";
import { COLUMN_TYPES, columnTypeMeta } from "@/lib/columns";
import type { WorkspaceColumn } from "@/components/workspace";

type ColumnDraft = { name: string; type: string; required: boolean };

export function StructurePanel({
  tableId,
  columns,
  onAddColumn,
  onUpdateColumn,
  onDeleteColumn,
  onClearRows,
}: {
  tableId: number;
  columns: WorkspaceColumn[];
  onAddColumn: (name: string, type: string, required: boolean) => Promise<{ ok: boolean; error?: string }>;
  onUpdateColumn: (
    columnId: number,
    name: string,
    type: string,
    required: boolean,
  ) => Promise<{ ok: boolean; error?: string }>;
  onDeleteColumn: (columnId: number) => Promise<{ ok: boolean; error?: string }>;
  onClearRows: () => Promise<{ ok: boolean; error?: string }>;
}) {
  const [drafts, setDrafts] = useState<Record<number, ColumnDraft>>({});
  const [newColumn, setNewColumn] = useState<ColumnDraft>({ name: "", type: "text", required: false });
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    setDrafts({});
  }, [tableId, columns.length]);

  function draftFor(column: WorkspaceColumn): ColumnDraft {
    return (
      drafts[column.id] ?? { name: column.name, type: column.type, required: column.required }
    );
  }

  function patchDraft(column: WorkspaceColumn, patch: Partial<ColumnDraft>) {
    setDrafts((previous) => ({
      ...previous,
      [column.id]: { ...draftFor(column), ...patch },
    }));
  }

  function run(action: () => Promise<{ ok: boolean; error?: string }>) {
    setError(null);
    startTransition(async () => {
      const result = await action();
      if (!result.ok && result.error) setError(result.error);
    });
  }

  return (
    <div className="panel p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-100">Structure de la table</h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Renommez, changez le type, marquez comme obligatoire — les données existantes sont conservées.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-danger"
          onClick={() => {
            if (!window.confirm("Vider toutes les lignes de cette table ?")) return;
            run(onClearRows);
          }}
        >
          Vider les lignes
        </button>
      </div>

      {error ? (
        <div className="mt-3">
          <Banner message={error} />
        </div>
      ) : null}

      <div className="mt-4 space-y-2">
        {columns.map((column) => {
          const draft = draftFor(column);
          const changed =
            draft.name !== column.name || draft.type !== column.type || draft.required !== column.required;
          return (
            <div
              key={column.id}
              className="panel-soft grid grid-cols-[minmax(0,1fr)_10rem_auto_auto_auto] items-center gap-2 p-2"
            >
              <input
                value={draft.name}
                onChange={(event) => patchDraft(column, { name: event.target.value })}
                className="field"
              />
              <select
                value={draft.type}
                onChange={(event) => patchDraft(column, { type: event.target.value })}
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
                  checked={draft.required}
                  onChange={(event) => patchDraft(column, { required: event.target.checked })}
                  className="h-3.5 w-3.5 accent-emerald-500"
                />
                requis
              </label>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!changed || pending}
                onClick={() =>
                  run(() =>
                    onUpdateColumn(column.id, draft.name, draft.type, draft.required),
                  )
                }
              >
                {changed ? "Enregistrer" : "À jour"}
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  if (!window.confirm(`Supprimer la colonne « ${column.name} » et ses valeurs ?`)) return;
                  run(() => onDeleteColumn(column.id));
                }}
              >
                ✕
              </button>
            </div>
          );
        })}
        {columns.length === 0 ? (
          <p className="rounded-xl border border-dashed border-slate-700 p-4 text-center text-xs text-slate-500">
            Aucune colonne pour l&apos;instant.
          </p>
        ) : null}
      </div>

      <div className="mt-5 rounded-xl border border-cyan-500/20 bg-cyan-500/[0.06] p-3">
        <p className="text-xs font-semibold text-cyan-200">Ajouter une colonne</p>
        <div className="mt-2 grid gap-2 sm:grid-cols-[minmax(0,1fr)_10rem_auto_auto]">
          <input
            value={newColumn.name}
            onChange={(event) => setNewColumn({ ...newColumn, name: event.target.value })}
            className="field"
            placeholder="Nom de la colonne"
          />
          <select
            value={newColumn.type}
            onChange={(event) => setNewColumn({ ...newColumn, type: event.target.value })}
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
              checked={newColumn.required}
              onChange={(event) => setNewColumn({ ...newColumn, required: event.target.checked })}
              className="h-3.5 w-3.5 accent-emerald-500"
            />
            requis
          </label>
          <button
            type="button"
            className="btn btn-primary"
            disabled={pending}
            onClick={() => {
              setError(null);
              startTransition(async () => {
                const result = await onAddColumn(newColumn.name, newColumn.type, newColumn.required);
                if (!result.ok) setError(result.error ?? "Ajout impossible.");
                else setNewColumn({ name: "", type: "text", required: false });
              });
            }}
          >
            ＋ Ajouter
          </button>
        </div>
        <p className="mt-2 text-[11px] text-slate-500">
          Type sélectionné : {columnTypeMeta(newColumn.type).label}
        </p>
      </div>
    </div>
  );
}

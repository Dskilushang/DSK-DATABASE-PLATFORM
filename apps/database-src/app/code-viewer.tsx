"use client";

import { useMemo, useState } from "react";
import type { ProjectFile } from "@/lib/project-files";

const CATEGORY_LABELS: Record<ProjectFile["category"], { label: string; icon: string }> = {
  db: { label: "Base de données (PostgreSQL & Drizzle)", icon: "🗄️" },
  app: { label: "Pages & Routes API (Next.js App Router)", icon: "🌐" },
  components: { label: "Composants React (Grille, Formulaires, Modales)", icon: "🧩" },
  lib: { label: "Logique & Requêtes (SQL, Types, Validation)", icon: "⚙️" },
  config: { label: "Configuration & Outils (TypeScript, Tailwind, Git)", icon: "🔧" },
  doc: { label: "Documentation & Guides", icon: "📖" },
};

export function CodeViewer({ files }: { files: ProjectFile[] }) {
  const [selectedPath, setSelectedPath] = useState<string>("src/db/schema.ts");
  const [search, setSearch] = useState<string>("");
  const [copied, setCopied] = useState<boolean>(false);
  const [selectedCategory, setSelectedCategory] = useState<string>("all");

  const filteredFiles = useMemo(() => {
    return files.filter((file) => {
      const matchSearch =
        search === "" ||
        file.path.toLowerCase().includes(search.toLowerCase()) ||
        file.description.toLowerCase().includes(search.toLowerCase());
      const matchCategory = selectedCategory === "all" || file.category === selectedCategory;
      return matchSearch && matchCategory;
    });
  }, [files, search, selectedCategory]);

  const currentFile = useMemo(() => {
    return files.find((f) => f.path === selectedPath) ?? files[0] ?? null;
  }, [files, selectedPath]);

  const copyCode = () => {
    if (!currentFile) return;
    navigator.clipboard.writeText(currentFile.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const downloadFile = (file: ProjectFile) => {
    const blob = new Blob([file.content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const fileLines = useMemo(() => {
    if (!currentFile) return [];
    return currentFile.content.split("\n");
  }, [currentFile]);

  return (
    <div className="space-y-6">
      {/* Search & Categories */}
      <div className="panel p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-1 items-center gap-2 sm:max-w-md">
            <span className="text-slate-400">🔍</span>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher un fichier (ex: schema, actions, workspace)..."
              className="field"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => setSelectedCategory("all")}
              className={`rounded-lg px-2.5 py-1.5 transition ${
                selectedCategory === "all"
                  ? "bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/40"
                  : "text-slate-400 hover:bg-slate-800 hover:text-slate-200"
              }`}
            >
              Tous ({files.length})
            </button>
            {Object.entries(CATEGORY_LABELS).map(([catKey, catMeta]) => {
              const count = files.filter((f) => f.category === catKey).length;
              return (
                <button
                  key={catKey}
                  type="button"
                  onClick={() => setSelectedCategory(catKey)}
                  className={`rounded-lg px-2.5 py-1.5 transition ${
                    selectedCategory === catKey
                      ? "bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/40"
                      : "text-slate-400 hover:bg-slate-800 hover:text-slate-200"
                  }`}
                >
                  {catMeta.icon} {count}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Main Split: Left Files Tree, Right Code Preview */}
      <div className="grid gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
        {/* Left: File List */}
        <aside className="panel flex max-h-[750px] flex-col p-3">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2.5 px-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Fichiers du projet ({filteredFiles.length})
            </span>
            <span className="chip text-[10px]">Arborescence</span>
          </div>

          <div className="mt-2 flex-1 space-y-1 overflow-y-auto pr-1">
            {filteredFiles.map((file) => {
              const isSelected = file.path === selectedPath;
              return (
                <button
                  key={file.path}
                  type="button"
                  onClick={() => setSelectedPath(file.path)}
                  className={`w-full text-left rounded-lg px-3 py-2 text-xs transition ${
                    isSelected
                      ? "bg-gradient-to-r from-cyan-500/20 to-emerald-500/10 text-white ring-1 ring-cyan-500/40"
                      : "text-slate-400 hover:bg-slate-800/60 hover:text-slate-200"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate font-mono font-medium text-slate-200">
                      {file.path}
                    </span>
                    <span className="shrink-0 text-[10px] text-slate-500">
                      {file.lines} l.
                    </span>
                  </div>
                  <p className="mt-0.5 line-clamp-1 text-[11px] text-slate-400">
                    {file.description}
                  </p>
                </button>
              );
            })}
            {filteredFiles.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500">
                Aucun fichier trouvé pour &laquo;&nbsp;{search}&nbsp;&raquo;.
              </p>
            ) : null}
          </div>
        </aside>

        {/* Right: Code Viewer */}
        {currentFile ? (
          <section className="panel flex max-h-[750px] flex-col overflow-hidden">
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 bg-slate-900/80 px-4 py-3">
              <div className="flex items-center gap-3">
                <span className="text-lg">
                  {CATEGORY_LABELS[currentFile.category]?.icon ?? "📄"}
                </span>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="font-mono text-sm font-semibold text-white">
                      {currentFile.path}
                    </h2>
                    <span className="chip text-[10px] font-mono">
                      {(currentFile.size / 1024).toFixed(1)} Ko
                    </span>
                    <span className="chip text-[10px]">
                      {currentFile.lines} lignes
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-400">
                    {currentFile.description}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={copyCode}
                  className="btn btn-primary text-xs"
                >
                  {copied ? "✓ Code copié !" : "📋 Copier tout le code"}
                </button>
                <button
                  type="button"
                  onClick={() => downloadFile(currentFile)}
                  className="btn btn-ghost text-xs"
                  title="Télécharger ce fichier seul"
                >
                  ⬇ Télécharger ce fichier
                </button>
              </div>
            </div>

            {/* Code Content */}
            <div className="flex-1 overflow-auto bg-[#030712] p-4 font-mono text-xs leading-relaxed text-slate-200">
              <table className="w-full border-collapse">
                <tbody>
                  {fileLines.map((line, idx) => (
                    <tr key={idx} className="hover:bg-slate-900/60">
                      <td className="w-12 select-none pr-4 text-right text-[11px] text-slate-600 align-top">
                        {idx + 1}
                      </td>
                      <td className="whitespace-pre overflow-x-auto text-slate-300">
                        {line || " "}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between border-t border-slate-800/80 bg-slate-900/60 px-4 py-2 text-[11px] text-slate-400">
              <span>
                Chemin local : <code className="text-cyan-300">/app/{currentFile.path}</code>
              </span>
              <span>Encodage : UTF-8 · TypeScript/Next.js</span>
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
}

"use client";

import { useState } from "react";
import { createDatabaseAction } from "@/app/actions";
import { slugify } from "@/lib/columns";
import { SubmitButton } from "@/components/ui";

const EMOJIS = ["🗄️", "🎬", "📦", "💸", "🧑‍🤝‍🧑", "✅", "📚", "🎵", "🧪", "🛒", "🌍", "🚀"];

const TEMPLATES = [
  {
    value: "empty",
    label: "Table vierge",
    hint: "Une table « Données » avec une colonne Nom",
    icon: "＋",
  },
  {
    value: "contacts",
    label: "Contacts",
    hint: "Nom, e-mail, téléphone, ville, statut",
    icon: "🧑",
  },
  {
    value: "tasks",
    label: "Tâches & projets",
    hint: "Intitulé, responsable, échéance, priorité",
    icon: "✅",
  },
  {
    value: "products",
    label: "Catalogue produits",
    hint: "Référence, prix, stock, lien (2 exemples)",
    icon: "📦",
  },
];

export function CreateDatabaseForm() {
  const [name, setName] = useState("");
  const [emoji, setEmoji] = useState("🗄️");
  const [template, setTemplate] = useState("empty");
  const [description, setDescription] = useState("");

  const preview = name.trim().length > 0 ? slugify(name) : "ma-nouvelle-base";

  return (
    <form action={createDatabaseAction} className="panel p-5 sm:p-6">
      <div className="flex items-center gap-2">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/15 text-sm text-emerald-300">
          ⚡
        </span>
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
          Créer une base gratuite
        </h2>
      </div>

      <div className="mt-5 grid gap-4 sm:grid-cols-[minmax(0,1fr)_10rem]">
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium text-slate-400">Nom de la base</span>
          <input
            name="name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            required
            minLength={2}
            maxLength={80}
            placeholder="Ex. Mes dépenses 2026"
            className="field"
          />
          <span className="mt-1.5 block text-[11px] text-slate-500">
            URL&nbsp;: <span className="text-cyan-300">/db/{preview}</span>
          </span>
        </label>

        <div>
          <span className="mb-1.5 block text-xs font-medium text-slate-400">Icône</span>
          <div className="flex flex-wrap gap-1.5">
            {EMOJIS.map((item) => (
              <button
                type="button"
                key={item}
                onClick={() => setEmoji(item)}
                className={`h-8 w-8 rounded-lg border text-base transition ${
                  emoji === item
                    ? "border-cyan-400/60 bg-cyan-400/15"
                    : "border-slate-700/60 bg-slate-900/60 hover:border-slate-500"
                }`}
                aria-label={`Icône ${item}`}
                aria-pressed={emoji === item}
              >
                {item}
              </button>
            ))}
          </div>
          <input type="hidden" name="emoji" value={emoji} />
        </div>
      </div>

      <label className="mt-4 block">
        <span className="mb-1.5 block text-xs font-medium text-slate-400">Description (optionnel)</span>
        <input
          name="description"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          maxLength={240}
          placeholder="À quoi sert cette base ?"
          className="field"
        />
      </label>

      <fieldset className="mt-5">
        <legend className="mb-2 text-xs font-medium text-slate-400">Modèle de départ</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {TEMPLATES.map((item) => (
            <label
              key={item.value}
              className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition ${
                template === item.value
                  ? "border-emerald-400/50 bg-emerald-500/10"
                  : "border-slate-700/50 bg-slate-900/40 hover:border-slate-500/70"
              }`}
            >
              <input
                type="radio"
                name="template"
                value={item.value}
                checked={template === item.value}
                onChange={() => setTemplate(item.value)}
                className="sr-only"
              />
              <span className="text-lg leading-none">{item.icon}</span>
              <span>
                <span className="block text-sm font-medium text-slate-200">{item.label}</span>
                <span className="block text-[11px] text-slate-500">{item.hint}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="mt-6 flex items-center justify-between gap-4">
        <p className="text-[11px] text-slate-500">Stockage illimité dans cette instance · aucun paiement</p>
        <SubmitButton pendingLabel="Création…">Créer ma base →</SubmitButton>
      </div>
    </form>
  );
}

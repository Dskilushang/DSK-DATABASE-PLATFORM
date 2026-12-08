import Link from "next/link";
import { CreateDatabaseForm } from "@/components/create-database-form";
import { DeleteDatabaseButton } from "@/components/delete-database-button";
import { listDatabases } from "@/lib/queries";

export const dynamic = "force-dynamic";

const STEPS = [
  {
    title: "1. Nommez votre base",
    text: "Choisissez un nom, une icône et un modèle. L'URL publique est générée automatiquement.",
    icon: "✏️",
  },
  {
    title: "2. Dessinez vos tables",
    text: "Ajoutez autant de tables et de colonnes que nécessaire : texte, nombre, date, booléen, JSON…",
    icon: "🧱",
  },
  {
    title: "3. Saisissez et exportez",
    text: "Éditez les lignes en ligne, filtrez, triez, puis exportez en CSV ou JSON quand vous voulez.",
    icon: "📤",
  },
];

const FEATURES = [
  ["Schéma à la demande", "Vos colonnes sont créées à la volée, sans migration SQL à écrire."],
  ["Édition en grille", "Modifiez une cellule, sauvegardez la ligne : c'est instantané."],
  ["Recherche & tri", "Recherche plein-texte et tri typé (numérique, alphabétique, booléen)."],
  ["Export ouvert", "CSV compatible tableur, JSON prêt pour vos scripts."],
  ["API REST", "Chaque table est lisible via /api/tables/<id>/rows pour vos intégrations."],
  ["PostgreSQL réel", "Les données vivent dans un vrai PostgreSQL avec index et contraintes."],
];

function formatNumber(value: number) {
  return new Intl.NumberFormat("fr-FR").format(value);
}

function formatDate(value: Date) {
  return new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium" }).format(value);
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const params = await searchParams;
  const databases = await listDatabases();

  const totals = databases.reduce(
    (acc, item) => ({
      tables: acc.tables + item.tableCount,
      rows: acc.rows + item.rowCount,
      columns: acc.columns + item.columnCount,
    }),
    { tables: 0, rows: 0, columns: 0 },
  );

  return (
    <div className="space-y-12">
      <section className="rise grid gap-8 lg:grid-cols-[minmax(0,1fr)_26rem]">
        <div className="pt-4">
          <span className="chip border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
            PostgreSQL · Drizzle ORM · Next.js
          </span>
          <h1 className="mt-4 text-4xl font-bold leading-tight tracking-tight text-white sm:text-5xl">
            Votre propre base de données,
            <span className="bg-gradient-to-r from-cyan-300 to-emerald-400 bg-clip-text text-transparent">
              {" "}
              gratuite et illimitée
            </span>
            .
          </h1>
          <p className="mt-4 max-w-xl text-sm leading-relaxed text-slate-400 sm:text-base">
            Créez des bases, dessinez vos tables colonne par colonne, saisissez vos données dans une
            grille éditable, puis exportez le tout. Aucune inscription, aucune carte bancaire, aucun
            quota sur cette instance.
          </p>

          <div className="mt-8 flex flex-wrap gap-6">
            {[
              ["Bases actives", databases.length],
              ["Tables", totals.tables],
              ["Colonnes", totals.columns],
              ["Lignes stockées", totals.rows],
            ].map(([label, value]) => (
              <div key={String(label)}>
                <p className="text-2xl font-semibold text-slate-100">{formatNumber(Number(value))}</p>
                <p className="text-[11px] uppercase tracking-wider text-slate-500">{label}</p>
              </div>
            ))}
          </div>

          <div className="mt-8 flex flex-wrap gap-3">
            <a href="#creer" className="btn btn-primary">
              Créer une base en 30 secondes
            </a>
            <Link href="/github" className="btn btn-ghost border-purple-500/40 text-purple-300 hover:bg-purple-500/10">
              <svg className="h-4 w-4" fill="currentColor" viewBox="0 0 24 24">
                <path fillRule="evenodd" clipRule="evenodd" d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
              </svg>
              Publier sur GitHub
            </Link>
            {databases.length > 0 ? (
              <Link href={`/db/${databases[0]!.slug}`} className="btn btn-ghost">
                Ouvrir « {databases[0]!.name} »
              </Link>
            ) : null}
          </div>
        </div>

        <div id="creer" className="scroll-mt-24">
          <CreateDatabaseForm />
          {params.error === "name" ? (
            <p className="mt-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              Le nom de la base doit contenir au moins 2 caractères.
            </p>
          ) : null}
        </div>
      </section>

      <section>
        <div className="flex items-end justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">Mes bases de données</h2>
            <p className="mt-1 text-xs text-slate-500">
              {databases.length === 0
                ? "Aucune base pour l'instant — créez la première ci-dessus."
                : `${databases.length} base(s) hébergée(s) sur cette instance.`}
            </p>
          </div>
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {databases.map((database) => (
            <article
              key={database.id}
              className="panel group flex flex-col p-5 transition hover:border-cyan-400/40"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-700/60 bg-slate-900/70 text-xl">
                    {database.emoji}
                  </span>
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">{database.name}</h3>
                    <p className="text-[11px] text-slate-500">/db/{database.slug}</p>
                  </div>
                </div>
              </div>

              <p className="mt-3 line-clamp-2 min-h-[2rem] text-xs leading-relaxed text-slate-400">
                {database.description || "Aucune description."}
              </p>

              <div className="mt-4 flex flex-wrap gap-2">
                <span className="chip">{formatNumber(database.tableCount)} tables</span>
                <span className="chip">{formatNumber(database.columnCount)} colonnes</span>
                <span className="chip text-emerald-300">{formatNumber(database.rowCount)} lignes</span>
                <span className="chip">créée le {formatDate(database.createdAt)}</span>
              </div>

              <div className="mt-5 flex items-center gap-2 pt-1">
                <Link href={`/db/${database.slug}`} className="btn btn-primary">
                  Ouvrir l&apos;atelier
                </Link>
                <Link href={`/api/databases/${database.slug}`} className="btn btn-ghost">
                  API
                </Link>
                <span className="ml-auto">
                  <DeleteDatabaseButton databaseId={database.id} name={database.name} />
                </span>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* GitHub Callout */}
      <section className="panel border-purple-500/30 bg-gradient-to-r from-purple-950/20 via-slate-900/40 to-cyan-950/20 p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <span className="chip border-purple-500/30 bg-purple-500/10 text-purple-300">
              Open Source & Hébergement Gratuit
            </span>
            <h3 className="text-base font-semibold text-white">
              Vous voulez publier ce projet sur votre propre compte GitHub ?
            </h3>
            <p className="max-w-2xl text-xs text-slate-400">
              Les fichiers <code className="text-cyan-300">.gitignore</code>, <code className="text-cyan-300">.env.example</code> et la documentation <code className="text-cyan-300">README.md</code> sont déjà prêts. Consultez le guide interactif avec commandes personnalisées prêtes à copier.
            </p>
          </div>
          <Link href="/github" className="btn btn-primary bg-gradient-to-r from-purple-500 to-cyan-500 text-slate-950">
            Voir les commandes GitHub →
          </Link>
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        {STEPS.map((step) => (
          <div key={step.title} className="panel-soft p-5">
            <span className="text-xl">{step.icon}</span>
            <h3 className="mt-2 text-sm font-semibold text-slate-100">{step.title}</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{step.text}</p>
          </div>
        ))}
      </section>

      <section className="panel p-6">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
          Ce que vous obtenez
        </h2>
        <div className="mt-5 grid gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(([title, text]) => (
            <div key={title}>
              <h3 className="flex items-center gap-2 text-sm font-medium text-slate-100">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                {title}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">{text}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

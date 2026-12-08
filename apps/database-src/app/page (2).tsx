import Link from "next/link";

import { listDatabases, listTables } from "@/lib/queries";

export const dynamic = "force-dynamic";

const TYPES = [
  ["Texte court", "Nom, titre, code postal… tout ce qui tient sur une ligne."],
  ["Texte long", "Descriptions, notes de réunion, commentaires."],
  ["Nombre", "Prix, quantités, notes. Le tri est numérique (pas alphabétique)."],
  ["Oui / Non", "Cases à cocher : cotisation payée, tâche terminée…"],
  ["Date", "Format AAAA-MM-JJ, compatible avec le sélecteur de date."],
  ["E-mail", "Vérifié à l'enregistrement (présence d'un @ et d'un domaine)."],
  ["Lien", "URL http/https validée."],
  ["JSON", "Objets structurés libres, validés syntaxiquement."],
];

export default async function GuidePage() {
  const databases = await listDatabases();
  const first = databases[0] ?? null;
  const tables = first ? await listTables(first.id) : [];
  const exampleTable = tables[0];

  const apiBase = first ? `/api/databases/${first.slug}` : "/api/databases/<slug>";
  const rowsEndpoint = exampleTable ? `/api/tables/${exampleTable.id}/rows` : "/api/tables/<id>/rows";
  const csvEndpoint = exampleTable ? `/api/export?table=${exampleTable.id}&format=csv` : "/api/export?table=<id>";
  const postExample = exampleTable
    ? `curl -X POST ${rowsEndpoint} \\
  -H "content-type: application/json" \\
  -d '${JSON.stringify(
    Object.fromEntries((exampleTable.columns ?? []).slice(0, 2).map((column) => [column.name, "…"])),
  )}'`
    : `curl -X POST /api/tables/<id>/rows -H "content-type: application/json" -d '{"Nom": "valeur"}'`;

  return (
    <div className="space-y-8">
      <section className="rise panel p-6 sm:p-8">
        <span className="chip border-cyan-500/30 bg-cyan-500/10 text-cyan-300">Documentation</span>
        <h1 className="mt-3 text-3xl font-bold tracking-tight text-white">Guide d&apos;utilisation</h1>
        <p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate-400">
          BaseLibre est un mini SGBD hébergé : vous décrivez vos tables, vous saisissez vos lignes, et
          vous récupérez le tout par API ou export. Voici tout ce qu&apos;il faut savoir.
        </p>
        <div className="mt-5 flex flex-wrap gap-2">
          <Link href="/" className="btn btn-primary">
            Retour à mes bases
          </Link>
          <Link href="/github" className="btn btn-ghost border-purple-500/40 text-purple-300">
            Publier sur GitHub ↗
          </Link>
          {first ? (
            <Link href={`/db/${first.slug}`} className="btn btn-ghost">
              Ouvrir « {first.name} »
            </Link>
          ) : null}
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        {[
          ["Créer", "Depuis l'accueil, donnez un nom, une icône, un modèle (contacts, tâches, produits…). Une table de départ est générée."],
          ["Structurer", "Dans l'atelier, cliquez sur « Structure » pour ajouter / renommer / typer vos colonnes. Les valeurs déjà saisies sont conservées."],
          ["Remplir", "Cliquez sur « ＋ Ligne » ou éditez directement les cellules du tableau, puis « Enregistrer » la ligne modifiée."],
        ].map(([title, text]) => (
          <article key={title} className="panel-soft p-5">
            <h2 className="text-sm font-semibold text-slate-100">{title}</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">{text}</p>
          </article>
        ))}
      </section>

      <section className="panel p-6">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">Types de colonnes</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {TYPES.map(([label, text]) => (
            <div key={label} className="flex gap-3">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-cyan-400" />
              <div>
                <p className="text-sm font-medium text-slate-200">{label}</p>
                <p className="text-xs text-slate-400">{text}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="panel p-6">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">API REST</h2>
        <p className="mt-2 text-xs text-slate-400">
          Toutes les réponses sont en JSON. Aucune clé d&apos;API n&apos;est nécessaire sur cette instance.
        </p>

        <div className="mt-5 space-y-5">
          <div>
            <p className="text-xs font-medium text-slate-300">Lire une base entière</p>
            <code className="mt-1.5 block overflow-x-auto rounded-xl border border-slate-700/60 bg-[#02060f] p-3 text-xs text-emerald-300">
              GET {apiBase}
            </code>
            <a className="mt-2 inline-block text-[11px] text-cyan-300 hover:underline" href={apiBase}>
              Essayer →
            </a>
          </div>

          <div>
            <p className="text-xs font-medium text-slate-300">Lire les lignes d&apos;une table</p>
            <code className="mt-1.5 block overflow-x-auto rounded-xl border border-slate-700/60 bg-[#02060f] p-3 text-xs text-emerald-300">
              GET {rowsEndpoint}?q=recherche&amp;limit=50&amp;dir=desc
            </code>
            <a className="mt-2 inline-block text-[11px] text-cyan-300 hover:underline" href={`${rowsEndpoint}?limit=5`}>
              Essayer →
            </a>
          </div>

          <div>
            <p className="text-xs font-medium text-slate-300">Créer une ligne</p>
            <pre className="mt-1.5 overflow-x-auto rounded-xl border border-slate-700/60 bg-[#02060f] p-3 text-xs text-emerald-300">
              {postExample}
            </pre>
          </div>

          <div>
            <p className="text-xs font-medium text-slate-300">Exporter en CSV</p>
            <code className="mt-1.5 block overflow-x-auto rounded-xl border border-slate-700/60 bg-[#02060f] p-3 text-xs text-emerald-300">
              GET {csvEndpoint}
            </code>
            <a className="mt-2 inline-block text-[11px] text-cyan-300 hover:underline" href={csvEndpoint}>
              Télécharger →
            </a>
          </div>
        </div>
      </section>

      <section className="panel p-6">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">Questions fréquentes</h2>
        <dl className="mt-4 divide-y divide-slate-800/70">
          {[
            [
              "Est-ce vraiment gratuit ?",
              "Oui : l'instance PostgreSQL locale est déjà provisionnée, il n'y a ni quota ni paiement à configurer.",
            ],
            [
              "Où sont mes données ?",
              "Dans des tables PostgreSQL réelles (databases, db_tables, db_columns, db_rows). Les valeurs sont stockées en JSONB, indexées par table.",
            ],
            [
              "Puis-je renommer une colonne sans perdre les données ?",
              "Oui. Les valeurs sont rattachées à l'identifiant de la colonne, pas à son libellé.",
            ],
            [
              "Combien de lignes s'affichent ?",
              "La grille affiche jusqu'à 200 lignes filtrées. Les exports et l'API en renvoient jusqu'à 10 000.",
            ],
          ].map(([question, answer]) => (
            <div key={question} className="py-3">
              <dt className="text-sm font-medium text-slate-200">{question}</dt>
              <dd className="mt-1 text-xs leading-relaxed text-slate-400">{answer}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}

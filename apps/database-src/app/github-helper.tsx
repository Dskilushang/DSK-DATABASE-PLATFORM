"use client";

import { useState } from "react";

export function GitHubHelper() {
  const [username, setUsername] = useState("mon-compte");
  const [repoName, setRepoName] = useState("ma-base-de-donnees");
  const [copiedIndex, setCopiedIndex] = useState<string | null>(null);

  const cleanUser = username.trim() || "votre-pseudo";
  const cleanRepo = repoName.trim() || "ma-base-de-donnees";
  const repoUrl = `https://github.com/${cleanUser}/${cleanRepo}.git`;

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedIndex(id);
    setTimeout(() => setCopiedIndex(null), 2000);
  };

  const fullScript = `# 1. Initialiser le dépôt Git
git init

# 2. Ajouter tous les fichiers (le .gitignore protège vos secrets et node_modules)
git add .

# 3. Créer le premier commit
git commit -m "Initial commit: BaseLibre - Ma base de données gratuite"

# 4. Définir la branche principale
git branch -M main

# 5. Connecter à votre dépôt GitHub
git remote add origin ${repoUrl}

# 6. Envoyer le code sur GitHub
git push -u origin main`;

  return (
    <div className="space-y-8">
      {/* Configuration bar */}
      <div className="panel p-5 sm:p-6">
        <h2 className="text-base font-semibold text-slate-100">
          Personnalisez vos commandes Git en direct
        </h2>
        <p className="mt-1 text-xs text-slate-400">
          Entrez votre pseudo GitHub et le nom choisi pour votre dépôt afin que les commandes ci-dessous soient prêtes à copier-coller.
        </p>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-slate-300">Votre nom d&apos;utilisateur GitHub</span>
            <div className="relative">
              <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-xs text-slate-500">
                github.com/
              </span>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="votre-pseudo"
                className="field pl-24 font-mono text-xs"
              />
            </div>
          </label>

          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-slate-300">Nom du dépôt (repository)</span>
            <input
              type="text"
              value={repoName}
              onChange={(e) => setRepoName(e.target.value)}
              placeholder="ma-base-de-donnees"
              className="field font-mono text-xs"
            />
          </label>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-700/60 bg-slate-900/40 px-3 py-2 text-xs">
          <span className="text-slate-400">
            URL finale de votre dépôt&nbsp;:{" "}
            <span className="font-mono text-cyan-300">{repoUrl}</span>
          </span>
          <a
            href="https://github.com/new"
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-primary text-xs"
          >
            Créer le dépôt sur GitHub.com ↗
          </a>
        </div>
      </div>

      {/* Step by step */}
      <div className="space-y-4">
        {/* Step 1 */}
        <div className="panel p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-cyan-500/20 text-xs font-bold text-cyan-300">
              1
            </span>
            <div className="flex-1">
              <h3 className="text-sm font-semibold text-slate-100">
                Créez le dépôt vide sur GitHub
              </h3>
              <p className="mt-1 text-xs text-slate-400">
                Allez sur <a href="https://github.com/new" target="_blank" rel="noopener noreferrer" className="text-cyan-300 hover:underline">github.com/new</a> et renseignez le nom <strong className="text-slate-200">{cleanRepo}</strong>.
              </p>
              <div className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                ⚠️ <strong>Attention :</strong> Laissez les cases <em>« Add a README »</em>, <em>« Add .gitignore »</em> et <em>« Choose a license »</em> <strong>décochées</strong>, car ces fichiers sont déjà configurés dans votre projet !
              </div>
            </div>
          </div>
        </div>

        {/* Step 2 */}
        <div className="panel p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-cyan-500/20 text-xs font-bold text-cyan-300">
              2
            </span>
            <div className="flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-100">
                  Exécutez les commandes dans votre terminal
                </h3>
                <button
                  type="button"
                  onClick={() => copyToClipboard(fullScript, "all")}
                  className="btn btn-primary text-xs"
                >
                  {copiedIndex === "all" ? "✓ Tout copié !" : "Copier toutes les commandes"}
                </button>
              </div>
              <p className="mt-1 text-xs text-slate-400">
                Ouvrez un terminal dans le dossier racine de votre projet et copiez/collez :
              </p>

              <div className="mt-4 space-y-3">
                {[
                  {
                    step: "a",
                    label: "Initialiser Git dans votre dossier",
                    cmd: "git init",
                    id: "init",
                  },
                  {
                    step: "b",
                    label: "Ajouter tous les fichiers (le .gitignore protège node_modules et .env)",
                    cmd: "git add .",
                    id: "add",
                  },
                  {
                    step: "c",
                    label: "Créer votre commit initial",
                    cmd: 'git commit -m "Initial commit: BaseLibre - Ma base de données gratuite"',
                    id: "commit",
                  },
                  {
                    step: "d",
                    label: "Nommer la branche 'main'",
                    cmd: "git branch -M main",
                    id: "branch",
                  },
                  {
                    step: "e",
                    label: "Lier votre dépôt GitHub distant",
                    cmd: `git remote add origin ${repoUrl}`,
                    id: "remote",
                  },
                  {
                    step: "f",
                    label: "Envoyer le code sur GitHub (push)",
                    cmd: "git push -u origin main",
                    id: "push",
                  },
                ].map((item) => (
                  <div key={item.id} className="panel-soft p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-slate-300 font-medium">
                        {item.step}. {item.label}
                      </span>
                      <button
                        type="button"
                        onClick={() => copyToClipboard(item.cmd, item.id)}
                        className="btn btn-ghost px-2 py-0.5 text-[11px]"
                      >
                        {copiedIndex === item.id ? "✓ Copié" : "Copier"}
                      </button>
                    </div>
                    <code className="mt-1.5 block overflow-x-auto rounded-md bg-[#02060f] px-3 py-1.5 font-mono text-xs text-emerald-300">
                      {item.cmd}
                    </code>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Step 3: GitHub CLI alternative */}
        <div className="panel p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-500/20 text-xs font-bold text-emerald-300">
              ⚡
            </span>
            <div className="flex-1">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-100">
                  Alternative ultra-rapide avec GitHub CLI (<code className="font-mono text-cyan-300">gh</code>)
                </h3>
                <button
                  type="button"
                  onClick={() =>
                    copyToClipboard(
                      `gh repo create ${cleanRepo} --public --source=. --push`,
                      "gh",
                    )
                  }
                  className="btn btn-ghost px-2 py-1 text-xs"
                >
                  {copiedIndex === "gh" ? "✓ Copié" : "Copier"}
                </button>
              </div>
              <p className="mt-1 text-xs text-slate-400">
                Si vous avez l&apos;outil en ligne de commande officiel de GitHub installé, une seule commande crée le dépôt et pousse tout :
              </p>
              <code className="mt-2 block overflow-x-auto rounded-md bg-[#02060f] px-3 py-2 font-mono text-xs text-emerald-300">
                gh repo create {cleanRepo} --public --source=. --push
              </code>
            </div>
          </div>
        </div>

        {/* Step 4: GitHub Desktop */}
        <div className="panel p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-purple-500/20 text-xs font-bold text-purple-300">
              🖥️
            </span>
            <div className="flex-1">
              <h3 className="text-sm font-semibold text-slate-100">
                Alternative visuelle sans terminal : GitHub Desktop
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">
                Si vous préférez une interface graphique :
              </p>
              <ol className="mt-2 list-decimal pl-5 space-y-1 text-xs text-slate-300">
                <li>Téléchargez et ouvrez <strong>GitHub Desktop</strong> (gratuit sur desktop.github.com).</li>
                <li>Cliquez sur <strong>File &gt; Add Local Repository...</strong> et sélectionnez le dossier de votre projet.</li>
                <li>S&apos;il demande de créer le dépôt, acceptez (le fichier <code className="text-cyan-300">.gitignore</code> est déjà présent).</li>
                <li>Cliquez sur le bouton <strong>Publish repository</strong> en haut pour l&apos;envoyer directement sur votre compte GitHub.</li>
              </ol>
            </div>
          </div>
        </div>
      </div>

      {/* Free Cloud Database Hosting Section */}
      <div className="panel p-5 sm:p-6 border-emerald-500/30">
        <div className="flex items-center gap-2">
          <span className="text-xl">☁️</span>
          <h2 className="text-base font-semibold text-white">
            Comment faire tourner votre base de données en ligne gratuitement ?
          </h2>
        </div>
        <p className="mt-1 text-xs text-slate-400">
          Une fois votre code sur GitHub, pour que votre site fonctionne partout 24h/24 sans laisser votre ordinateur allumé, connectez une base de données PostgreSQL cloud 100 % gratuite :
        </p>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <div className="panel-soft p-4">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold text-emerald-300">1. Neon.tech (Recommandé)</h4>
              <span className="chip text-emerald-300">0 € / mois</span>
            </div>
            <p className="mt-2 text-xs text-slate-400">
              PostgreSQL serverless ultra rapide. 0,5 Go de stockage gratuit à vie. Inscription en 1 clic avec votre compte GitHub.
            </p>
            <ol className="mt-2 list-decimal pl-4 text-xs text-slate-300 space-y-1">
              <li>Créez un compte sur <a href="https://neon.tech" target="_blank" rel="noopener noreferrer" className="text-cyan-300 hover:underline">neon.tech</a>.</li>
              <li>Créez un projet nommé <code className="text-slate-200">baselibre</code>.</li>
              <li>Copiez la chaîne <code className="text-slate-200">DATABASE_URL</code> fournie.</li>
            </ol>
          </div>

          <div className="panel-soft p-4">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-semibold text-emerald-300">2. Supabase</h4>
              <span className="chip text-emerald-300">0 € / mois</span>
            </div>
            <p className="mt-2 text-xs text-slate-400">
              500 Mo de PostgreSQL gratuit avec interface web d&apos;administration incluse.
            </p>
            <ol className="mt-2 list-decimal pl-4 text-xs text-slate-300 space-y-1">
              <li>Rendez-vous sur <a href="https://supabase.com" target="_blank" rel="noopener noreferrer" className="text-cyan-300 hover:underline">supabase.com</a>.</li>
              <li>Créez un nouveau projet gratuit.</li>
              <li>Récupérez votre URI PostgreSQL dans <em>Project Settings &gt; Database</em>.</li>
            </ol>
          </div>
        </div>

        {/* Deploy on Vercel */}
        <div className="mt-4 rounded-xl border border-cyan-500/30 bg-cyan-500/10 p-4">
          <h4 className="text-sm font-semibold text-cyan-200">
            🚀 Déployer le site en 1 clic sur Vercel (Hébergement gratuit)
          </h4>
          <ol className="mt-2 list-decimal pl-4 text-xs text-slate-300 space-y-1.5">
            <li>Allez sur <a href="https://vercel.com" target="_blank" rel="noopener noreferrer" className="text-cyan-300 underline font-medium">vercel.com</a> et connectez-vous avec votre compte GitHub.</li>
            <li>Cliquez sur <strong>Add New... &gt; Project</strong> et choisissez votre dépôt <code className="text-white font-mono">{cleanRepo}</code>.</li>
            <li>Dans la section <strong>Environment Variables</strong>, ajoutez une variable nommée <code className="text-emerald-300 font-mono">DATABASE_URL</code> avec le lien de votre base Neon ou Supabase.</li>
            <li>Cliquez sur <strong>Deploy</strong> : votre application est en ligne avec son adresse HTTPS gratuite !</li>
          </ol>
        </div>
      </div>
    </div>
  );
}

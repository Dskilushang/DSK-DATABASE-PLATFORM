"use client";

import { useState } from "react";

export function GitHubHelper() {
  const [username, setUsername] = useState("Dskilushang");
  const [repoName, setRepoName] = useState("baselibre");
  const [copiedIndex, setCopiedIndex] = useState<string | null>(null);

  const cleanUser = username.trim() || "Dskilushang";
  const cleanRepo = repoName.trim() || "baselibre";
  const repoUrl = `https://github.com/${cleanUser}/${cleanRepo}.git`;
  const uploadUrl = `https://github.com/${cleanUser}/${cleanRepo}/upload/main`;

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
      {/* Recovery & Download ZIP Banner */}
      <div className="rise rounded-2xl border border-cyan-500/40 bg-gradient-to-r from-cyan-950/40 via-slate-900/60 to-emerald-950/40 p-6 shadow-xl backdrop-blur-md">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-cyan-500/20 text-lg">
                📦
              </span>
              <h2 className="text-lg font-bold text-white">
                Rassurez-vous : aucun fichier n&apos;a été perdu !
              </h2>
            </div>
            <p className="max-w-2xl text-xs leading-relaxed text-slate-300">
              Tous vos fichiers de code source, configurations, schémas de base de données, composants et styles sont conservés intacts. Vous pouvez télécharger à tout moment l&apos;archive ZIP propre et prête à l&apos;emploi.
            </p>
          </div>
          <a
            href="/api/download"
            download="baselibre.zip"
            className="btn btn-primary px-5 py-3 text-sm font-bold shadow-lg shadow-cyan-500/20"
          >
            <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2.2">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
            </svg>
            Télécharger baselibre.zip (160 Ko)
          </a>
        </div>
        <div className="mt-4 flex flex-wrap gap-4 border-t border-slate-700/50 pt-3 text-[11px] text-slate-400">
          <span>✓ Inclut : <code>src/</code>, <code>README.md</code>, <code>package.json</code>, <code>.gitignore</code>, <code>.env.example</code></span>
          <span>✓ Exclut proprement : <code>node_modules/</code>, <code>.git/</code>, mots de passe</span>
        </div>
      </div>

      {/* Configuration bar */}
      <div className="panel p-5 sm:p-6">
        <h2 className="text-base font-semibold text-slate-100">
          Personnalisez vos liens &amp; commandes en direct
        </h2>
        <p className="mt-1 text-xs text-slate-400">
          Vos identifiants sont déjà pré-remplis pour votre compte GitHub.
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
                placeholder="Dskilushang"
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
              placeholder="baselibre"
              className="field font-mono text-xs"
            />
          </label>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-700/60 bg-slate-900/40 px-3 py-2 text-xs">
          <span className="text-slate-400">
            Dépôt cible : <span className="font-mono text-cyan-300">{repoUrl}</span>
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

      {/* Two Easy Methods */}
      <div className="space-y-4">
        {/* Method 1: No terminal / Drag & drop */}
        <div className="panel border-emerald-500/40 p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-500/20 text-xs font-bold text-emerald-300">
              A
            </span>
            <div className="flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-white">
                  Méthode la plus simple : Glisser-déposer sur GitHub (SANS AUCUN TERMINAL)
                </h3>
                <span className="chip border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
                  Recommandé &amp; Inratable
                </span>
              </div>
              <p className="mt-2 text-xs text-slate-300">
                Vous n&apos;avez même pas besoin d&apos;ouvrir un terminal pour envoyer vos fichiers sur GitHub :
              </p>

              <ol className="mt-3 list-decimal space-y-2 pl-5 text-xs text-slate-300">
                <li>
                  Téléchargez l&apos;archive avec le bouton en haut :{" "}
                  <a href="/api/download" download="baselibre.zip" className="font-semibold text-cyan-300 underline">
                    Télécharger baselibre.zip
                  </a>.
                </li>
                <li>
                  Sur votre ordinateur, faites un clic droit sur le fichier <code className="text-emerald-300">baselibre.zip</code> et choisissez <strong>« Extraire tout »</strong> (ou double-cliquez sur Mac). Vous obtenez un dossier avec tous les fichiers.
                </li>
                <li>
                  Rendez-vous sur votre dépôt vide GitHub :{" "}
                  <a
                    href={`https://github.com/${cleanUser}/${cleanRepo}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-mono text-cyan-300 underline"
                  >
                    https://github.com/{cleanUser}/{cleanRepo}
                  </a>.
                </li>
                <li>
                  Sur la page GitHub, cliquez sur le petit lien bleu : <strong className="text-white">« uploading an existing file »</strong> (ou allez sur <a href={uploadUrl} target="_blank" rel="noopener noreferrer" className="text-cyan-300 underline font-mono text-[11px]">{uploadUrl}</a>).
                </li>
                <li>
                  Sélectionnez tous les fichiers et dossiers dézippés (notamment le dossier <code>src</code>, <code>README.md</code>, <code>package.json</code>, etc.) et <strong>glissez-les dans la zone de la page GitHub</strong>.
                </li>
                <li>
                  En bas de page, cliquez sur le bouton vert <strong className="text-emerald-300">« Commit changes »</strong>. C&apos;est tout ! Votre projet est 100% en ligne sur votre GitHub !
                </li>
              </ol>
            </div>
          </div>
        </div>

        {/* Method 2: With Git Terminal */}
        <div className="panel p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-cyan-500/20 text-xs font-bold text-cyan-300">
              B
            </span>
            <div className="flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-100">
                  Méthode développeur : Via le terminal avec Git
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
                Après avoir dézippé l&apos;archive, ouvrez votre terminal dans le dossier et collez :
              </p>

              <div className="mt-4 space-y-3">
                {[
                  {
                    step: "1",
                    label: "Initialiser Git",
                    cmd: "git init",
                    id: "init",
                  },
                  {
                    step: "2",
                    label: "Ajouter tous les fichiers",
                    cmd: "git add .",
                    id: "add",
                  },
                  {
                    step: "3",
                    label: "Créer le premier commit",
                    cmd: 'git commit -m "Initial commit: BaseLibre - Ma base de données gratuite"',
                    id: "commit",
                  },
                  {
                    step: "4",
                    label: "Définir la branche principale 'main'",
                    cmd: "git branch -M main",
                    id: "branch",
                  },
                  {
                    step: "5",
                    label: "Lier à votre dépôt GitHub",
                    cmd: `git remote add origin ${repoUrl}`,
                    id: "remote",
                  },
                  {
                    step: "6",
                    label: "Pousser le code sur GitHub",
                    cmd: "git push -u origin main",
                    id: "push",
                  },
                ].map((item) => (
                  <div key={item.id} className="panel-soft p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-slate-300 font-medium">
                        Étape {item.step} : {item.label}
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

        {/* Method 3: GitHub CLI */}
        <div className="panel p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-purple-500/20 text-xs font-bold text-purple-300">
              ⚡
            </span>
            <div className="flex-1">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-100">
                  Alternative en 1 commande avec GitHub CLI (<code className="font-mono text-cyan-300">gh</code>)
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
                Dans le dossier dézippé, tapez :
              </p>
              <code className="mt-2 block overflow-x-auto rounded-md bg-[#02060f] px-3 py-2 font-mono text-xs text-emerald-300">
                gh repo create {cleanRepo} --public --source=. --push
              </code>
            </div>
          </div>
        </div>
      </div>

      {/* Free Cloud Database Hosting Section */}
      <div className="panel p-5 sm:p-6 border-emerald-500/30">
        <div className="flex items-center gap-2">
          <span className="text-xl">☁️</span>
          <h2 className="text-base font-semibold text-white">
            Comment héberger votre base de données gratuitement en ligne 24h/24 ?
          </h2>
        </div>
        <p className="mt-1 text-xs text-slate-400">
          Une fois votre code sur GitHub, pour que votre base de données fonctionne en ligne pour vos utilisateurs ou vos projets sans avoir besoin de laisser votre ordinateur allumé :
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
            🚀 Déployer le site en 1 clic sur Vercel (Hébergement web gratuit)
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

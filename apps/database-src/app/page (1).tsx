import type { Metadata } from "next";
import Link from "next/link";
import { GitHubHelper } from "./github-helper";

export const metadata: Metadata = {
  title: "Publier sur GitHub — BaseLibre",
  description:
    "Guide interactif et commandes pas à pas pour ajouter votre base de données BaseLibre sur votre compte GitHub.",
};

export default function GitHubPage() {
  return (
    <div className="space-y-8">
      {/* Header */}
      <section className="rise panel p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <span className="chip border-purple-500/30 bg-purple-500/10 text-purple-300">
              Guide GitHub & Déploiement
            </span>
            <h1 className="mt-3 text-3xl font-bold tracking-tight text-white sm:text-4xl">
              Ajouter ce projet sur votre compte GitHub
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate-400">
              Tous les fichiers nécessaires (<code className="text-emerald-300">.gitignore</code>, <code className="text-emerald-300">.env.example</code>, <code className="text-emerald-300">README.md</code>, TypeScript, Tailwind) sont prêts. Suivez ces étapes simples pour publier votre projet et l&apos;héberger gratuitement.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link href="/" className="btn btn-ghost">
              ← Retour à mes bases
            </Link>
          </div>
        </div>
      </section>

      {/* Interactive Helper */}
      <GitHubHelper />
    </div>
  );
}

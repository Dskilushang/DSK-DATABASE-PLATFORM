import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "BaseLibre — votre base de données gratuite",
  description:
    "Créez vos propres bases de données gratuites : tables, colonnes, lignes, recherche, tri et export CSV/JSON.",
};

function Logo() {
  return (
    <span className="flex items-center gap-2.5">
      <span className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-400 to-emerald-500 text-[#04121a] shadow-lg shadow-emerald-500/20">
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8">
          <ellipse cx="12" cy="6" rx="7" ry="3" />
          <path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6" />
          <path d="M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6" />
        </svg>
      </span>
      <span className="text-lg font-semibold tracking-tight text-slate-100">
        Base<span className="text-emerald-400">Libre</span>
      </span>
    </span>
  );
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fr">
      <body className="min-h-screen text-slate-200 antialiased">
        <header className="sticky top-0 z-40 border-b border-slate-800/60 bg-[#05070d]/80 backdrop-blur-xl">
          <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
            <Link href="/" className="shrink-0">
              <Logo />
            </Link>
            <nav className="flex items-center gap-1 text-sm">
              <Link
                href="/"
                className="rounded-lg px-3 py-1.5 text-slate-400 transition hover:bg-slate-800/60 hover:text-slate-100"
              >
                Mes bases
              </Link>
              <Link
                href="/guide"
                className="rounded-lg px-3 py-1.5 text-slate-400 transition hover:bg-slate-800/60 hover:text-slate-100"
              >
                Guide
              </Link>
              <Link
                href="/code"
                className="flex items-center gap-1 rounded-lg px-3 py-1.5 text-slate-400 transition hover:bg-slate-800/60 hover:text-slate-100"
              >
                <span>💻</span>
                <span>Fichiers de code</span>
              </Link>
              <Link
                href="/github"
                className="flex items-center gap-1.5 rounded-lg border border-purple-500/30 bg-purple-500/10 px-3 py-1.5 text-purple-300 transition hover:bg-purple-500/20 hover:text-purple-100"
              >
                <svg className="h-4 w-4" fill="currentColor" viewBox="0 0 24 24">
                  <path fillRule="evenodd" clipRule="evenodd" d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
                </svg>
                Publier sur GitHub
              </Link>
              <a
                href="/api/download"
                download="baselibre.zip"
                className="btn btn-primary px-3.5 py-1.5 text-xs font-semibold shadow-md shadow-emerald-500/20"
                title="Télécharger l'archive ZIP complète du projet"
              >
                <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth="2.2">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                </svg>
                Télécharger ZIP
              </a>
              <span className="ml-2 hidden rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-300 sm:inline">
                100 % gratuit
              </span>
            </nav>
          </div>
        </header>
        <main className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 sm:py-10">{children}</main>
        <footer className="border-t border-slate-800/60 py-8 text-center text-xs text-slate-500">
          BaseLibre · base de données personnelle hébergée sur PostgreSQL · aucune carte bancaire requise
        </footer>
      </body>
    </html>
  );
}

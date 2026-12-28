import fs from "fs";
import path from "path";

export type ProjectFile = {
  path: string;
  name: string;
  extension: string;
  category: "app" | "db" | "components" | "lib" | "config" | "doc";
  description: string;
  content: string;
  lines: number;
  size: number;
};

const FILE_DESCRIPTIONS: Record<string, { category: ProjectFile["category"]; description: string }> = {
  "src/db/schema.ts": {
    category: "db",
    description: "Schéma PostgreSQL avec Drizzle ORM (tables databases, db_tables, db_columns, db_rows en JSONB).",
  },
  "src/db/index.ts": {
    category: "db",
    description: "Connexion au pool PostgreSQL avec Drizzle ORM.",
  },
  "src/lib/columns.ts": {
    category: "lib",
    description: "Définition des 8 types de colonnes, conversion, validation et formatage des données.",
  },
  "src/lib/queries.ts": {
    category: "lib",
    description: "Requêtes SQL de lecture, statistiques, recherche plein-texte, tri typé et seed démo.",
  },
  "src/app/actions.ts": {
    category: "app",
    description: "Server Actions Next.js (création de base, tables, colonnes, ajout et édition de lignes).",
  },
  "src/app/page.tsx": {
    category: "app",
    description: "Page d'accueil : tableau de bord, statistiques globales, liste de vos bases et création.",
  },
  "src/app/db/[slug]/page.tsx": {
    category: "app",
    description: "Page de l'atelier : affichage d'une base avec ses tables, colonnes et lignes.",
  },
  "src/components/workspace.tsx": {
    category: "components",
    description: "Composant principal de l'atelier : grille interactive, édition inline, tri et recherche.",
  },
  "src/components/structure-panel.tsx": {
    category: "components",
    description: "Panneau de gestion de la structure : ajout/modification de colonnes sans perte de données.",
  },
  "src/components/create-database-form.tsx": {
    category: "components",
    description: "Formulaire de création de base avec modèles pré-remplis (Contacts, Tâches, Produits).",
  },
  "src/components/delete-database-button.tsx": {
    category: "components",
    description: "Bouton de suppression sécurisé avec confirmation.",
  },
  "src/components/ui.tsx": {
    category: "components",
    description: "Composants d'interface réutilisables (Modales, Boutons de soumission, Alertes).",
  },
  "src/app/api/databases/[slug]/route.ts": {
    category: "app",
    description: "Route API REST : GET de toute une base avec ses tables, colonnes et lignes en JSON.",
  },
  "src/app/api/tables/[id]/rows/route.ts": {
    category: "app",
    description: "Route API REST : GET (recherche/tri) et POST (création de ligne avec validation) sur une table.",
  },
  "src/app/api/export/route.ts": {
    category: "app",
    description: "Route API d'export : téléchargement d'une table en CSV ou JSON.",
  },
  "src/app/api/download/route.ts": {
    category: "app",
    description: "Route de téléchargement direct de l'archive ZIP du projet.",
  },
  "src/app/api/health/route.ts": {
    category: "app",
    description: "Route de santé vérifiant la connexion active à PostgreSQL.",
  },
  "src/app/guide/page.tsx": {
    category: "doc",
    description: "Page de documentation complète avec exemples curl et explications.",
  },
  "src/app/github/page.tsx": {
    category: "doc",
    description: "Page interactive d'aide au déploiement sur votre compte GitHub.",
  },
  "src/app/github/github-helper.tsx": {
    category: "components",
    description: "Composant interactif avec commandes GitHub personnalisées et copie en 1 clic.",
  },
  "src/app/layout.tsx": {
    category: "app",
    description: "Mise en page racine avec en-tête de navigation, liens et pied de page.",
  },
  "src/app/globals.css": {
    category: "config",
    description: "Styles globaux et thème Tailwind v4 sombre.",
  },
  "src/app/not-found.tsx": {
    category: "app",
    description: "Page d'erreur 404 personnalisée.",
  },
  "package.json": {
    category: "config",
    description: "Dépendances npm du projet (Next.js, React, Drizzle ORM, pg, Tailwind CSS).",
  },
  "drizzle.config.json": {
    category: "config",
    description: "Configuration de Drizzle Kit pour PostgreSQL.",
  },
  "tsconfig.json": {
    category: "config",
    description: "Configuration du compilateur TypeScript.",
  },
  ".env.example": {
    category: "config",
    description: "Exemple de variable d'environnement DATABASE_URL (local ou Neon/Supabase).",
  },
  ".gitignore": {
    category: "config",
    description: "Fichiers ignorés par Git (mots de passe, node_modules, logs).",
  },
  "README.md": {
    category: "doc",
    description: "Documentation complète du projet pour GitHub.",
  },
  "next.config.ts": {
    category: "config",
    description: "Configuration de Next.js.",
  },
};

const ALLOWED_FILES = Object.keys(FILE_DESCRIPTIONS);

export function getAllProjectFiles(): ProjectFile[] {
  const root = process.cwd();
  const list: ProjectFile[] = [];

  for (const relPath of ALLOWED_FILES) {
    const fullPath = path.join(/*turbopackIgnore: true*/ root, relPath);
    if (fs.existsSync(fullPath)) {
      const content = fs.readFileSync(fullPath, "utf-8");
      const meta = FILE_DESCRIPTIONS[relPath] ?? { category: "config", description: "" };
      const lines = content.split("\n").length;
      list.push({
        path: relPath,
        name: path.basename(relPath),
        extension: path.extname(relPath),
        category: meta.category,
        description: meta.description,
        content,
        lines,
        size: Buffer.byteLength(content, "utf-8"),
      });
    }
  }

  return list;
}

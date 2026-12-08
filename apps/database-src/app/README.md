# BaseLibre 🗄️

> **Votre propre base de données gratuite, sans abonnement, avec schéma flexible, interface web moderne et API REST instantanée.**

BaseLibre transforme une base PostgreSQL en un espace de travail visuel où vous pouvez concevoir vos tables, définir vos colonnes typées, éditer vos lignes dans une grille interactive, effectuer des recherches plein-texte et exposer une API JSON / export CSV instantané.

---

## 🚀 Fonctionnalités

- 🧱 **Schéma sur mesure** : créez vos tables et colonnes (texte court, texte long, nombre, booléen, date, e-mail, lien URL, JSON).
- ⚡ **Zéro migration manuelle** : les nouvelles colonnes et tables sont opérationnelles immédiatement sans toucher au code SQL.
- 📝 **Grille éditable en ligne** : modifiez les cellules directement, avec détection des modifications, duplication et suppression sécurisée.
- 🔍 **Recherche & Tri typé** : recherche plein-texte instantanée et tri adapté à chaque type (tri numérique pour les nombres, alphabétique pour le texte).
- 📤 **Exports ouverts** : téléchargez vos tables en **CSV** (compatible Excel / Google Sheets) ou **JSON**.
- 🔌 **API REST incluse** : chaque base et chaque table dispose de routes `/api/databases/:slug` et `/api/tables/:id/rows` (lecture filtrée + création `POST`).
- 🎨 **Interface moderne** : Next.js 16 (App Router), React 19, Tailwind CSS v4, thème sombre soigné.
- 🔒 **100 % gratuit & Open Source** : s'exécute sur PostgreSQL standard.

---

## 🛠️ Stack technique

- **Framework** : [Next.js 16](https://nextjs.org/) (App Router, Server Actions, Route Handlers)
- **UI** : [React 19](https://react.dev/), [Tailwind CSS v4](https://tailwindcss.com/)
- **Base de données** : [PostgreSQL](https://www.postgresql.org/)
- **ORM** : [Drizzle ORM](https://orm.drizzle.team/) & [pg](https://node-postgres.com/)
- **Langage** : TypeScript 5

---

## 📦 Comment ajouter ce projet sur votre compte GitHub

Voici les étapes simples pour publier ce code sur votre profil GitHub :

### Étape 1 : Créer un dépôt vide sur GitHub

1. Rendez-vous sur [github.com/new](https://github.com/new).
2. Choisissez un nom pour votre dépôt (par exemple : `baselibre` ou `ma-base-de-donnees`).
3. Choisissez **Public** ou **Private**.
4. ⚠️ **Important** : Ne cochez **PAS** *"Add a README file"*, *"Add .gitignore"* ni de licence (nous avons déjà créé ces fichiers).
5. Cliquez sur **Create repository**.

### Étape 2 : Initialiser Git et lier le dépôt (sur votre machine)

Ouvrez un terminal dans le dossier du projet et exécutez ces commandes :

```bash
# 1. Initialiser le dépôt Git local
git init

# 2. Ajouter tous les fichiers (le .gitignore protège les secrets et node_modules)
git add .

# 3. Créer votre premier commit
git commit -m "Initial commit: BaseLibre - Ma propre base de données gratuite"

# 4. Renommer la branche principale en 'main'
git branch -M main

# 5. Lier votre dépôt distant GitHub
git remote add origin https://github.com/Dskilushang/baselibre.git

# 6. Envoyer le code sur GitHub
git push -u origin main
```

> **Astuce avec GitHub CLI (`gh`)** : si vous avez installé l'outil officiel de GitHub, une seule commande suffit :
> ```bash
> gh repo create baselibre --public --source=. --push
> ```

---

## ☁️ Où héberger votre base de données gratuitement ?

Pour avoir une base PostgreSQL gratuite accessible 24/7 sur Internet sans payer un centime :

1. **[Neon.tech](https://neon.tech/)** (Recommandé) :
   - Offre gratuite généreuse : 0,5 Go de stockage, instances serverless ultra rapides.
   - Créez un compte en 1 clic (via GitHub).
   - Copiez la chaîne de connexion PostgreSQL (`postgresql://...`).
2. **[Supabase](https://supabase.com/)** :
   - Offre gratuite incluant 500 Mo de PostgreSQL + tableau de bord complet.
3. **[Render.com](https://render.com/)** :
   - Base PostgreSQL gratuite gérée.

---

## 🌐 Déploiement gratuit du site (Vercel)

1. Allez sur [vercel.com](https://vercel.com) et connectez-vous avec votre compte GitHub.
2. Cliquez sur **Add New... > Project** et importez votre dépôt GitHub.
3. Dans la section **Environment Variables**, ajoutez :
   - `DATABASE_URL` = l'URL PostgreSQL fournie par Neon ou Supabase.
4. Cliquez sur **Deploy**. Votre propre base de données est en ligne gratuitement !

---

## 💻 Installation en local

Si vous clonez ce projet depuis GitHub :

```bash
# Cloner le dépôt
git clone https://github.com/Dskilushang/baselibre.git
cd baselibre

# Installer les dépendances
npm install

# Configurer la variable d'environnement
cp .env.example .env
# Renseignez votre DATABASE_URL dans le fichier .env

# Lancer le serveur de développement
npm run dev
```

Ouvrez [http://localhost:3000](http://localhost:3000) dans votre navigateur.

---

## 📄 Licence

Ce projet est open source et libre de droits pour vos projets personnels ou professionnels (licence MIT).

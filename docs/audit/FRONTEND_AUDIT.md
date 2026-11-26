# Audit Frontend — SkinBeauty

> **Document historique (Phase 0, 2026-11-19).** L'état courant est décrit dans `docs/FRONTEND_AUDIT.md` et `docs/CDC_TRACEABILITY.md` ; les statuts ci-dessous ne sont pas la matrice de référence après implémentation.
>
> **Audit réalisé le 2026-11-19 dans le cadre de la mission de transformation Full Stack/IA**
>
> Périmètre : `frontend/` (sources, configuration, build, conteneur) et contrat avec `profil-ms` / `routine-ms` / Keycloak.
> Source de vérité : `AGENT_HANDOFF.md` (lu intégralement), recoupée avec `GUIDE_PROJET.md` et le code. **Le code fait foi** en cas de divergence avec un `.md`.
> Méthode : lecture intégrale de `frontend/package.json`, `frontend/vite.config.ts`, `frontend/src/lib/api.ts`, `frontend/src/lib/keycloak.ts`, `frontend/src/hooks/use-auth.ts`, `frontend/src/router.tsx`, de tous les fichiers de `frontend/src/routes/`, de `frontend/Dockerfile`, puis vérification des lockfiles, composants `ui/`, tests et du workflow `.github/workflows/ci-cd.yml`.

---

## 1. Stack exacte (versions relevées dans `frontend/package.json`)

| Famille | Paquet | Version déclarée |
|---|---|---|
| Runtime | `react` / `react-dom` | `^19.2.0` |
| Framework | `@tanstack/react-start` | `^1.167.50` |
| Routing | `@tanstack/react-router` | `^1.168.25`, `@tanstack/router-plugin` `^1.167.28` |
| Data | `@tanstack/react-query` | `^5.83.0` |
| Build | `vite` | `^8.0.16` |
| Build (wrapper) | `@lovable.dev/vite-tanstack-config` | `^2.5.2` (devDependency) |
| Build (serveur Nitro) | `nitro` | `3.0.260603-beta` (devDependency, version figée) |
| CSS | `tailwindcss` / `@tailwindcss/vite` | `^4.2.1` ; `tw-animate-css` `^1.3.4` |
| Langage | `typescript` | `^5.8.3` |
| Animation | `framer-motion` | `^12.40.0` |
| Graphiques | `recharts` | `^2.15.4` |
| Formulaires | `react-hook-form` `^7.71.2`, `@hookform/resolvers` `^5.2.2`, `zod` `^3.24.2` |
| UI | `sonner` `^2.0.7`, `lucide-react` `^0.575.0`, `cmdk` `^1.1.1`, `vaul` `^1.1.2`, `embla-carousel-react` `^8.6.0`, `react-day-picker` `^9.14.0`, `input-otp` `^1.4.2` |
| Radix (shadcn) | 25 paquets `@radix-ui/react-*` (`accordion`, `dialog`, `select`, `tabs`, `tooltip`, `slot`, …) — versions `^1.x`/`^2.x` |
| Polices | `@fontsource/inter`, `@fontsource/jetbrains-mono`, `@fontsource/playfair-display` | `^5.2.8` |
| Lint / format | `eslint` `^9.32.0`, `typescript-eslint` `^8.56.1`, `prettier` `^3.7.3`, plugins associés |

**Scripts (`frontend/package.json` l.6-13)** : `dev` = `vite dev`, `build` = `vite build`, `build:dev`, `preview` = `vite preview`, `lint` = `eslint .`, `format` = `prettier --write .`. **Aucun script `test`, aucune dépendance Vitest/Jest/Testing Library/PW.**

**Absence notable** : aucune librairie OIDC (`keycloak-js`, `oidc-client-ts`, `openid-client` absents). L'authentification est du code maison (§4).

**Double lockfile** : `frontend/package-lock.json` **et** `frontend/bun.lock` coexistent (aucun `bunfig.toml` n'est documenté dans la mission, mais il est bien présent dans le dépôt). Le CI (`ci-cd.yml` l.104/108) et le `Dockerfile` (l.5 `npm install`, **pas** `npm ci`) ne sont donc pas alignés sur un gestionnaire unique, et le `Dockerfile` n'est pas reproductible.

---

## 2. Structure (relevée)

```
frontend/
├── package.json, package-lock.json, bun.lock, bunfig.toml
├── Dockerfile, .dockerignore (tous deux non versionnés selon AGENT_HANDOFF §12.2)
├── vite.config.ts, tsconfig.json, components.json, eslint.config.js
├── .env.local (ignoré), .gitignore, .prettierrc, .prettierignore, AGENTS.md
├── src/
│   ├── router.tsx          → createRouter, aucun beforeLoad
│   ├── routeTree.gen.ts    → AUTO-GÉNÉRÉ (ne pas éditer)
│   ├── start.ts, server.ts, styles.css
│   ├── lib/                → api.ts, keycloak.ts, utils.ts, error-page.ts,
│   │                         error-capture.ts, lovable-error-reporting.ts
│   ├── hooks/              → use-auth.ts, use-mobile.tsx
│   ├── components/skin-beauty/ → AmbientBackground, AppShell, GlowRing, Navbar, ThemeToggle
│   ├── components/ui/      → 46 fichiers shadcn/ui générés (≈6 utilisés par les routes)
│   ├── assets/             → 1.mp4 … 4.mp4 importés ; 5.mp4 et hero-serum.jpg jamais importés
│   └── routes/             → __root.tsx + 7 pages + README.md
└── dist/, node_modules/    → artefacts locaux ignorés
```

`vite.config.ts` l.1-6 rappelle que le wrapper Lovable injecte déjà React, Tailwind, Nitro, l'alias `@`, le plugin TanStack, l'injection `VITE_*`, etc. : **ne pas les rajouter manuellement** sous peine de plugins dupliqués.

---

## 3. Routes et absence de guards

| URL | Fichier | Rôle | Guard / `beforeLoad` | Protection réelle |
|---|---|---|---|---|
| `/` | `src/routes/index.tsx` (1300 l.) | Landing marketing (4 vidéos, carrousel, marquee, citations, témoignages, footer) | aucun | publique (attendu) |
| `/auth` | `src/routes/auth.tsx` (203 l.) | Login + onglet Inscription factice | aucun | publique (attendu) |
| `/dashboard` | `src/routes/dashboard.tsx` (344 l.) | Profil, score, alertes, historique | **aucun** | **BROKEN** : accessible anonymement |
| `/analysis` | `src/routes/analysis.tsx` (381 l.) | Création/suppression d'analyse + graphique | **aucun** | **BROKEN** |
| `/routine` | `src/routes/routine.tsx` (516 l.) | Routine AM/PM, conflits, édition, régénération | **aucun** | **BROKEN** |
| `/notifications` | `src/routes/notifications.tsx` (240 l.) | Alertes RabbitMQ + rappels statiques | **aucun** | **BROKEN** |
| `/settings` | `src/routes/settings.tsx` (613 l.) | CRUD utilisateurs, préférences, Fitzpatrick | **aucun** | **BROKEN** |

- `__root.tsx` l.76-101 définit le contexte (`QueryClient`), le shell HTML, le toaster (`sonner` importé directement l.11), le 404 et un error boundary avec remontage Lovable. **Aucune logique d'autorisation**.
- `src/router.tsx` l.5-16 : `createRouter({ routeTree, context: { queryClient }, scrollRestoration: true, defaultPreloadStaleTime: 0 })` — **ni `beforeLoad`, ni redirect, ni contexte d'authentification**.
- Conclusion : les rôles ne sont qu'un **masquage conditionnel de boutons** (`isAdmin` dans les JSX). Cacher un bouton ne protège aucune donnée : le proxy Vite (§6) envoie directement les requêtes à `profil-ms:8081` / `routine-ms:3001`, qui n'ont pas de contrôle JWT (voir `AGENT_HANDOFF.md` §8). Un `curl` direct fonctionne.

---

## 4. Authentification : ROPC artisanale, session en mémoire

Fichiers : `frontend/src/lib/keycloak.ts` (181 l.), `frontend/src/hooks/use-auth.ts` (75 l.), `frontend/src/routes/auth.tsx`.

### 4.1 Flux réel

- `keycloak.ts` l.16-18 : `KEYCLOAK_URL = import.meta.env.VITE_KEYCLOAK_URL ?? ""`, realm `SkinBeautyRealm`, client `skinbeauty-frontend`.
- `keycloak.ts` l.43-45 : URLs relatives `/realms/.../token`, `/userinfo`, `/logout` → proxy Vite vers `http://keycloak:8099` (en Docker). C'est nécessaire car la Gateway vérifie l'issuer `http://keycloak:8099/realms/SkinBeautyRealm` : un token obtenu en direct sur `localhost:8099` serait rejeté (401).
- **`login()` l.52-78 = Resource Owner Password Credentials** : `grant_type: "password"` (l.54), `client_id`, `username`, `password`, `scope: openid profile email`. Le commentaire l.8 annonce « client public, PKCE » et le commentaire l.50 « en production, utiliser Authorization Code + PKCE » : **PKCE n'est pas implémenté**.
- `auth.tsx` l.39 : le nom d'utilisateur est la partie avant `@` de l'email saisi.
- `refreshToken()` l.83-107 : `grant_type=refresh_token` avec rotation ; `getAccessToken()` l.131-140 rafraîchit si `_tokenExpiry` dépassé (marge de −10 s, l.75/102).
- `decodeJwtPayload()` l.160-168 : base64 du payload **sans vérification de signature** ; `getUserRoles()` l.171-176 lit `realm_access.roles`. Acceptable pour l'UI, non faisant foi pour l'autorisation.
- `hasRole()` l.179-181 est exporté mais jamais appelé (code mort).

### 4.2 Session

- **Tokens uniquement en variables de module** : `_accessToken`, `_refreshToken`, `_tokenExpiry` (`keycloak.ts` l.22-24). **Aucun `localStorage`, aucun cookie, aucune persistance** → **F5 = déconnexion**.
- `logout()` l.109-125 révoque le refresh token et remet les variables à `null`, mais **aucun bouton « Se déconnecter » n'appelle cette fonction** (Navbar / AppShell / Settings n'ont pas de lien de déconnexion) → fonctionnalité **MISSING** côté UI.
- `use-auth.ts` l.13-18 expose `{ isLoggedIn, isAdmin, currentUser, loading }`. Le commentaire l.5 annonce `isAuthenticated`, `currentUsername`, `currentUserId` : interface **obsolète**.
- `use-auth.ts` l.28-72 : `useEffect(..., [])` → résolution **unique au montage**, état figé (pas de réaction à un login/logout survenu ailleurs, pas de re-prise après rafraîchissement du token).
- `use-auth.ts` l.51-55 : rapprochement Keycloak ↔ MySQL en comparant `email.split("@")[0]` à `preferred_username`. Les emails MySQL sont `@deepskyn.tn`, ceux de Keycloak `@skinbeauty.tn` (résidu DeepSkyn). Le compte `admin` n'a **aucun profil MySQL** → `currentUser = null`.
- **Conséquence visible** : `selectedUserId` démarre à **1** (Alice) dans `dashboard.tsx` l.30, `analysis.tsx` l.32, `routine.tsx` l.39, `settings.tsx` l.210 et `notifications.tsx` l.30 (`"all"`). Les `useEffect` (dashboard l.34-38, analysis l.43-47, routine l.47-51, settings l.291-296, notifications l.33-40) n'alignent l'identifiant que si `currentUser` existe. **Un admin (et tout visiteur anonyme) consulte donc les données de l'utilisateur 1**, affichées comme les siennes.

### 4.3 Mode démo simulé

`auth.tsx` l.48-64 : si le message d'erreur contient `failed to fetch` / `networkerror` / `network request failed` (l.53-56), l'application affiche « Keycloak indisponible — mode démo activé » **et redirige vers `/dashboard` sans aucun token** (l.58-60). L'utilisateur croit être connecté alors que `isLoggedIn = false` : c'est une **illusion de session**, pas un mode démo maîtrisé.

### 4.4 Inscription factice

`auth.tsx` l.43-47 (branche `mode === "register"`) : unique `toast.success("Compte créé ! …")` puis `setMode("login")`. **Aucun appel à l'API Admin Keycloak, aucun compte créé, aucun champ réellement validé** (le champ prénom l.126-132 n'est même pas inclus dans l'envoi). Le commentaire l.44 le reconnaît (« démo — en production via l'API Admin Keycloak »).

---

## 5. Couche API (`frontend/src/lib/api.ts`, 233 l.)

### 5.1 `apiFetch` (l.75-95)

1. `await getAccessToken()` (l.77) puis injection `Authorization: Bearer <token>` si présent (l.85-87) ;
2. `Content-Type: application/json` **ajouté systématiquement, y compris sur GET et DELETE** (l.79-82) ;
3. erreur `new Error("${res.status}: ${text}")` si `!res.ok` (l.90-93) ;
4. **`return res.json()` inconditionnel (l.94)** → sur une réponse **204 No Content** (`DELETE /utilisateurs/{id}` côté backend, et tout delete renvoyant vide), `res.json()` lève un `SyntaxError: Unexpected end of JSON input`. Le `catch` du composant affiche alors une erreur Django/incompréhensible. Cas concret : `analyseApi.delete` (l.168-171) et `routineApi.delete` (l.219-222 ; le backend renvoie pourtant `{message}` avec un 200, mais le garde-fou reste absent).
5. Aucun `AbortController`, aucun timeout, aucun retry centralisé (le `retry: 1` est répété manuellement dans chaque `useQuery`), aucune gestion de 401 (pas de redirection vers `/auth`).

### 5.2 Appels contournant le JWT

| Fonction | Ligne | Problème |
|---|---|---|
| `utilisateurApi.delete(id)` | `api.ts` l.123-124 | `fetch()` **brut**, sans `getAccessToken()`, sans gestion d'erreur ni `res.ok`. Le bouton « Supprimer » de `settings.tsx` l.404-410 envoie donc une requête **non authentifiée** (elle ne passe que parce que `profil-ms` n'a pas de sécurité). |
| `configApi.getWelcome()` | `api.ts` l.231-233 | `fetch(...).then(r => r.text())`, idem : **pas de JWT**, pas de contrôle `res.ok`. |

### 5.3 Bases et endpoints

Bases : `PROFIL_BASE = import.meta.env.VITE_PROFIL_API_URL ?? ""` (l.15), `ROUTINE_BASE = import.meta.env.VITE_ROUTINE_API_URL ?? ""` (l.16). Dans `.env.local` (ignoré) ces variables sont vides → **chemins relatifs** via le proxy Vite. Le commentaire d'en-tête l.4-5 (« en production via Gateway port 9999 ») est donc faux : **le frontend ne passe jamais par la Gateway**.

**profil-ms** (`api.ts` l.101-183) : `GET/POST /utilisateurs`, `GET/PUT/DELETE /utilisateurs/{id}`, `PUT /utilisateurs/{id}/type-peau`, `GET /utilisateurs/{id}/routine`, `GET /utilisateurs/{id}/conflits`, `POST /utilisateurs/{id}/routine/regenerer`, `GET /analyses`, `GET /analyses/{id}`, `GET /analyses/utilisateur/{userId}`, `POST /analyses`, **`DELETE /analyses/{id}`**, `GET /alertes`, `GET /alertes/utilisateur/{userId}`, `GET /welcome`.

⚠️ **`DELETE /analyses/{id}` n'existe pas dans `AnalyseController`** (`AGENT_HANDOFF.md` §4.4) → le bouton de `analysis.tsx` aboutit à un **405**.

**routine-ms** (`api.ts` l.189-225) : `GET /routines`, `GET /routines/{id}`, `GET /routines/user/{userId}`, `GET /routines/user/{userId}/conflicts`, `POST /routines/generate`, `PUT /routines/user/{userId}/steps`, `DELETE /routines/user/{userId}`, `GET /health`.

**Keycloak** (`keycloak.ts` l.43-45) : token (password / refresh), userinfo, logout.

**Fonctions exportées jamais appelées** (code mort) : `utilisateurApi.getById`, `getRoutine`, `getConflits`, `routineApi.generate`, `health`, `configApi.*`, `hasRole`.

### 5.4 Proxy Vite (`frontend/vite.config.ts`)

- Cibles l.10-12 : `PROFIL_API_TARGET` (défaut `http://localhost:8081`), `ROUTINE_API_TARGET` (`http://localhost:3001`), `KEYCLOAK_TARGET` (`http://localhost:8099`). Variables **Node** `process.env.*`, pas `import.meta.env`.
- Préfixes l.14-25 : `/utilisateurs`, `/analyses`, `/alertes`, `/welcome` → profil ; `/routines`, `/health` → routine ; `/realms` → Keycloak.
- Même objet `proxy` réutilisé pour `server` (l.34-38) **et** `preview` (l.39-43) → le comportement est identique en dev et dans l'image Docker.
- `tanstackStart.server.entry = "server"` (l.28-32) redirige vers `src/server.ts` (wrapper d'erreurs SSR).
- Port `3000`, `strictPort: false` (l.35/40) : en Docker l'hôte expose **8083 → 3000** (Grafana occupe 3000 sur l'hôte).
- ⚠️ Hors `docker-compose`, les valeurs par défaut pointent vers `localhost` **à l'intérieur du conteneur** → services injoignables ; seules les variables injectées par le compose (`PROFIL_API_TARGET=http://profil-ms:8081`, etc.) fonctionnent.

---

## 6. Chaque page et ses anomalies réelles

### 6.1 `/` — Landing (`index.tsx`, 1300 l.)
- Aucun appel API (attendu), mais **marque incohérente** : le footer affiche « Skin<span>Aura</span> » (**l.1260**) alors que la mention légale l.1294 dit « © … SkinBeauty » et que le titre de la page l.27 est « SkinBeauty ». Résidu de marque SkinAura.
- Monolithe de 1300 lignes ; 4 vidéos importées statiquement (l.16-19, ~5,9 Mo) **sans lazy loading** ; `5.mp4` et `hero-serum.jpg` présents dans `assets/` mais jamais importés.
- Allégations marketing non étayées par le code (« Our AI analyzes your melanin levels », l.57 ; « AI Analysis / Glowing skin detected » l.695-696) alors que le « moteur IA » est un système expert déterministe côté `routine-ms` (aucun appel LLM, aucune analyse d'image — `AGENT_HANDOFF.md` §7).
- Boutons sociaux du footer l.1278-1289 : icônes ✦/🌸/◆ sans lien (`aria-label="Social i"`).

### 6.2 `/auth` — Connexion (`auth.tsx`)
- Voir §4.3 (mode démo sans token, l.51-60) et §4.4 (inscription factice, l.43-47).
- Aucun guard : un utilisateur déjà connecté peut revenir sur `/auth`.
- Le libellé « Sécurisé par Keycloak » (l.87) est trompeur : c'est du ROPC maison, pas un flux OIDC complet.

### 6.3 `/dashboard` (`dashboard.tsx`)
- `selectedUserId` **codé en dur à 1** (l.30) ; retombée sur Alice si `currentUser` est `null` (admin/anonyme).
- `latestAnalyse = analyses[0]` (l.62) **sans tri client** ; l'endpoint backend trie par date DESC, mais si le contrat change la « dernière analyse » peut être fausse.
- Cartes « Statut du jour » (l.298-302) : valeurs statiques (`"Voir routine"`, `"Ce soir"`) sans état réel.
- Badge « Live sync » animé (l.78-83) : aucun polling/websocket, donnée figée au chargement.
- Sélecteur admin dupliqué (l.86-104) identique à ceux de `analysis`, `routine`, `notifications`, `settings` (§6.8).

### 6.4 `/analysis` (`analysis.tsx`)
- `selectedUserId = 1` (l.32) ; alignement uniquement si `currentUser` (l.43-47).
- **Suppression d'analyse inopérante** : `deleteMutation` (l.79-88) appelle `analyseApi.delete` → `DELETE /analyses/{id}` inexistant au backend → **405**. La modale de confirmation (l.348-378) est donc satisfaite par un toast d'erreur.
- Formulaire visible pour tous (l.141-186) alors que `POST /analyses` est réservé à `admin` sur la Gateway : le bouton « Soumettre l'analyse » échouerait si le frontend passait par la Gateway — il ne s'en rend pas compte car il contourne la Gateway (et `profil-ms` n'a pas de sécurité).
- Graphique (l.91-99) : `[...analyses].reverse().slice(-7)` inverse l'ordre chronologique puis ne garde que 7 points ; les axes `day: J1…J7` sont des positions, **pas des dates**.
- Import `Edit` (l.9) inutilisé (code mort).

### 6.5 `/routine` (`routine.tsx`)
- **`selectedUserId = 1`** (l.39).
- **Modal « Modifier étapes » globale inopérante** : le bouton l.214-227 fait uniquement `setEditDialogOpen(true)` sans initialiser `editedStep` (qui reste `null`, l.42). Or `handleSaveStep()` l.153-158 commence par `if (!editedStep || editingStepIndex === null) return;` : la modale s'ouvre avec des champs vides et **« Enregistrer » ne fait rien**. Seul le bouton par étape l.358-364 (`handleEditStep`, l.147-151) initialise correctement l'état. Correctif : appeler `handleEditStep(0, steps[0])` (ou retirer le bouton global).
- **`<button>` imbriqués (HTML invalide)** : conteneur l.339-375 contenant les boutons l.358-364 et l.365-373. Risque de warnings React, de comportements clic/hydratation SSR erratiques. Le conteneur doit devenir un `<div role="button">` avec gestion clavier, ou les actions doivent sortir du bouton.
- Cases « faites » (l.117-127) purement locales (`useState`), **non persistées** ; la célébration l.404-427 est donc une animation sans effet métier.
- Bouton « Supprimer » l.230-247 conditionné à `isAdmin` (bon réflexe UI), mais la suppression réelle n'est protégée que par la Gateway contournée (§3).
- Message d'erreur l.288 : « Vérifiez que routine-ms est démarré sur localhost:3001 » — faux dans le conteneur (cible `routine-ms:3001`).
- Import `Input`/dialog OK ; `categoryColor` / `categoryEmoji` (l.129-145) sont des tableaux locaux figés.

### 6.6 `/notifications` (`notifications.tsx`)
- `selectedUserId = "all"` (l.30) ; utilisateur simple aligné sur `currentUser.id` (l.33-40). Sans profil → reste `"all"` et la query filtrée n'est pas activée (`enabled: typeof selectedUserId === "number"`, l.60) → **aucune alerte affichée pour l'admin**.
- **5 « Rappels beauté » statiques codés en dur** (l.67-74 : `"Il y a 2h"`, `"Hier"`, etc.) rendus l.204-237, sans aucun appel backend, avec des horaires et des contenus inventés. `bg-skyaura/40` (l.73) est un résidu de la marque SkinAura dans le code de couleur.
- Tableau des alertes dupliqué de celui du dashboard (l.147-195 ici, l.183-243 dans `dashboard.tsx`).

### 6.7 `/settings` (`settings.tsx`)
- **`enabled: isAdmin` sur la query `utilisateurs` (l.222-227)** : pour un utilisateur simple, `utilisateurs` reste `[]`, donc la **section « Mise à jour du type Fitzpatrick » entière (l.496-587, condition `utilisateurs.length > 0`) est invisible**. Or c'est la seule fonctionnalité de changement de type de peau de l'UI. Correctif : activer la query pour tous (`enabled: true`) et ne masquer que le sélecteur admin (déjà conditionné à `isAdmin` l.521).
- **Préférences factices** : `name = "Elena Rose"` (l.207), `skin = "Combination"` (l.208), `picked = ["Hydration", "Glow"]` (l.209) ; le bouton « Sauvegarder ✨ » (l.472-474) appelle `save()` (l.320) qui ne fait qu'un `toast.success` — **aucune écriture, aucun stockage, aucun rechargement**. Les sélecteurs « Skin type (interface) » et « Objectifs beauté » (l.431-470) sont purement décoratifs.
- CRUD utilisateurs réel (l.229-288, modale l.82-200 avec zod l.69-74) **mais** 4 casts `as any` (l.164 `onValueChange`, l.245 `create`, l.400 `handleEditUser`, l.594 `editingUser`) masquant des écarts de typage.
- `utilisateurApi.delete` (l.262) contourne le JWT (§5.2) ; `onSuccess` l.263-268 remplace `selectedUserId` par `utilisateurs[0]?.id ?? 1` → **retombée sur l'utilisateur 1**.
- Section « Thème » l.477-492 : texte seul (« utilisez la lune dans la navbar »), aucun contrôle local ; le `ThemeToggle` vit dans `components/skin-beauty/`.
- En-tête en anglais (« Your aura », « Settings & preferences », l.328-334) dans une UI majoritairement française.

### 6.8 Duplication transverse
Le sélecteur d'utilisateur est recopié dans **5 routes** : `dashboard.tsx` l.86-104, `analysis.tsx` l.122-139, `routine.tsx` l.252-269, `notifications.tsx` l.90-117, `settings.tsx` l.516-546 (Variante « admin vs non-admin »). Le composant local `Field` est dupliqué dans `auth.tsx` l.193-203 et `settings.tsx` l.603-613. Le tableau d'alertes est dupliqué dans `dashboard.tsx` et `notifications.tsx`. Aucun composant partagé.

---

## 7. Composants shadcn/ui : utilisés vs présents

**Présents** : **46 fichiers** dans `frontend/src/components/ui/` (accordion, alert, alert-dialog, aspect-ratio, avatar, badge, breadcrumb, button, calendar, card, chart, checkbox, collapsible, command, context-menu, dialog, drawer, dropdown-menu, form, hover-card, input, input-otp, label, menubar, navigation-menu, pagination, popover, progress, radio-group, resizable, scroll-area, select, separator, sheet, sidebar, skeleton, slider, sonner, switch, table, tabs, textarea, toggle, toggle-group, tooltip).

**Réellement importés par les routes** (vérifié par recherche de `@/components/ui/` dans `src/routes/`) : **6** — `table` (dashboard, notifications, settings), `dialog` (analysis, routine, settings), `button` (analysis, routine, settings), `input` (routine, settings), `select` (settings), `form` (settings).

**Importés uniquement par d'autres composants `ui/` (code mort depuis les routes)** : `button`, `label`, `separator`, `sheet`, `skeleton`, `tooltip`, `toggle` (via `sidebar.tsx`), `dialog` (via `command.tsx`).

**Jamais référencés depuis les routes** : environ **40 composants** (accordion, alert, alert-dialog, aspect-ratio, avatar, badge, breadcrumb, calendar, card, chart, checkbox, collapsible, command, context-menu, drawer, dropdown-menu, hover-card, input-otp, menubar, navigation-menu, pagination, popover, progress, radio-group, resizable, scroll-area, slider, sonner, switch, tabs, textarea, toggle-group, tooltip direct, sidebar…). À noter : `__root.tsx` l.11 importe `Toaster` depuis **`sonner`** directement, et non depuis `components/ui/sonner.tsx`.

Conséquence : **~25 dépendances Radix et ~40 fichiers de composants sont du code mort** ; `use-mobile.tsx` ne sert qu'à `sidebar.tsx`, lui-même inutilisé.

---

## 8. Build SSR, Dockerfile et tests

### 8.1 Build TanStack Start (SSR)

- `vite build` produit `dist/client` (assets) + `dist/server/server.js` (handler `fetch` SSR). **`dist/client` ne contient PAS d'`index.html`** (vérifié : aucun `frontend/index.html` dans le dépôt). Un serveur statique type nginx afficherait « Welcome to nginx » — d'où le choix de `vite preview`.
- `frontend/Dockerfile` (23 l.) :
  - l.2 / l.12 : `node:22-alpine` (builder + runtime) ;
  - l.4-5 : `COPY package*.json ./` puis **`npm install`** (non reproductible ; devrait être `npm ci` après choix d'un lockfile unique) ;
  - l.7 : `npm run build` ;
  - l.15-21 : la image runtime copie `node_modules`, `dist`, `package.json`, `tsconfig.json`, **`vite.config.ts` et `src/`** — ces deux derniers sont nécessaires car le plugin TanStack Start résout `router`/`routes` au démarrage de Vite ;
  - l.22-23 : `EXPOSE 3000`, `CMD ["npx", "vite", "preview", "--host", "0.0.0.0", "--port", "3000", "--strictPort"]`.
- Le compose racine mappe **8083 → 3000** et injecte `PROFIL_API_TARGET` / `ROUTINE_API_TARGET` / `KEYCLOAK_TARGET`. Le `Dockerfile` et `.dockerignore` sont **non versionnés** (`AGENT_HANDOFF.md` §12.2) — un checkout propre ne peut pas construire l'image frontend.

### 8.2 Tests absents (liste exhaustive)

| Cible | État | Détail |
|---|---|---|
| Frontend | **MISSING** | Aucun fichier `*.test.*` / `*.spec.*`, aucun script `test`, aucune dépendance Vitest/Jest/Testing Library/Playwright dans `package.json`. |
| Composants UI | **MISSING** | Aucun test de rendu ni d'accessibilité (ex. HTML invalide de `routine.tsx` non détecté). |
| Auth / guards | **MISSING** | Aucun test de `login`, `getAccessToken`, `refreshToken`, `useAuth`. |
| Couche API | **MISSING** | Aucun test de `apiFetch` (notamment le cas 204 non couvert). |
| Build Docker | **MISSING** | Aucun test de smoke sur l'image (`curl /`, `/health` via proxy). |
| Backend Java | **BROKEN (qualité)** | 4 tests `contextLoads()` **vides** (`gateway`, `eureka-server`, `config-server`, `profil-ms`) et exécutés en `continue-on-error` dans la CI (`ci-cd.yml` l.52-55). |
| routine-ms (NestJS) | **MISSING** | Aucun script `test` dans `backend/routine-ms/package.json` ; `@nestjs/testing` présent mais inutilisé. |

---

## 9. Tableau de statuts

| # | Élément | Statut | Justification factuelle |
|---|---|---|---|
| 1 | Stack SSR TanStack Start + Vite 8 + React 19 | **DONE** | Config effective (`vite.config.ts` l.27-45), build et `vite preview` présents. |
| 2 | Proxy dev/prod vers profil/routine/Keycloak | **DONE** | `vite.config.ts` l.14-43, mêmes cibles en `server` et `preview`. |
| 3 | Routing file-based 7 pages + shell global | **DONE** | `__root.tsx` + 7 routes + `routeTree.gen.ts` généré. |
| 4 | Connexion Keycloak (ROPC) | **PARTIAL** | `login()` fonctionne (`keycloak.ts` l.52-78), mais flux maison, token en mémoire, ni PKCE ni garde. |
| 5 | Rafraîchissement du token | **PARTIAL** | `refreshToken()` l.83-107 avec rotation, mais pas de persistance ni de synchronisation entre onglets. |
| 6 | Déconnexion exposée à l'UI | **MISSING** | `logout()` l.109-125 jamais appelé ; aucun bouton. |
| 7 | Persistance de session | **MISSING** | Variables de module uniquement (`keycloak.ts` l.22-24) → F5 = logout. |
| 8 | Protection des routes | **BROKEN** | Aucun `beforeLoad`/redirect (`router.tsx`, `__root.tsx`, routes) ; 5 écrans publics. |
| 9 | Mode démo | **BROKEN** | Redirection sans token (`auth.tsx` l.58-60) → illusion de session. |
| 10 | Inscription | **MISSING** | Toast seulement (`auth.tsx` l.43-47). |
| 11 | Préférences Settings | **MISSING** | `save()` = toast (`settings.tsx` l.320). |
| 12 | Couche API centralisée | **PARTIAL** | `apiFetch` injecte le JWT (l.75-95) mais 2 appels le contournent (l.124, l.232). |
| 13 | Gestion des réponses 204 | **BROKEN** | `res.json()` inconditionnel (`api.ts` l.94). |
| 14 | Suppression d'analyse | **BROKEN** | Endpoint backend inexistant → 405 (`analysis.tsx` l.80). |
| 15 | Sélecteur admin | **PARTIAL** | Présent dans 5 routes, dupliqué ; données affichées pour l'admin sans profil = id 1. |
| 16 | Modale « Modifier étapes » globale | **BROKEN** | `editedStep = null` → `handleSaveStep` retourne immédiatement (`routine.tsx` l.42, l.214-227, l.153-158). |
| 17 | HTML des étapes de routine | **BROKEN** | `<button>` imbriqués (`routine.tsx` l.339/358/365). |
| 18 | Changement de type Fitzpatrick (user simple) | **BROKEN** | `enabled: isAdmin` (`settings.tsx` l.222-227) masque la section. |
| 19 | Rappels beauté | **MISSING (fonction réelle)** | 5 entrées codées en dur (`notifications.tsx` l.67-74). |
| 20 | Marque cohérente | **BROKEN** | « SkinAura » au footer (`index.tsx` l.1260), `bg-skyaura` (`notifications.tsx` l.73). |
| 21 | Composants shadcn utilisés | **PARTIAL** | 6 utilisés / 46 présents. |
| 22 | Lockfile unique | **BROKEN** | `package-lock.json` + `bun.lock` ; `npm install` dans le Dockerfile. |
| 23 | Image Docker frontend | **PARTIAL** | `Dockerfile` correct (SSR via `vite preview`) mais non versionné et absent du job `docker-push`. |
| 24 | Tests frontend | **MISSING** | 0 test, 0 runner, 0 couverture. |
| 25 | Mode production sécurisé (via Gateway) | **PROPOSED** | Le front contourne la Gateway ; nécessite refsonte auth (Authorization Code + PKCE, cookies httpOnly) et passage par :9999. |

Légende : **DONE** = vérifié fonctionnel dans le code ; **PARTIAL** = existe mais incomplet/incohérent ; **BROKEN** = présent mais inopérant ou incorrect ; **MISSING** = absent ; **PROPOSED** = cible de la mission, non implémentée.

---

## 10. Correctifs priorisés (chemins + numéros de ligne)

### P0 — Sécurité / bloquants

1. **Ajouter des guards de route** — `frontend/src/router.tsx` l.8-13 (contexte auth + `beforeLoad`), `frontend/src/routes/__root.tsx` l.76-101, et `dashboard.tsx`, `analysis.tsx`, `routine.tsx`, `notifications.tsx`, `settings.tsx` (en-tête de chaque `createFileRoute`). Rediriger vers `/auth` si `!isLoggedIn`. Ne pas considérer le masquage `isAdmin` comme une protection.
2. **Supprimer le mode démo sans token** — `frontend/src/routes/auth.tsx` l.51-60 (remplacer la redirection par un message d'erreur persistant).
3. **Refonte de la session** — `frontend/src/lib/keycloak.ts` l.8, l.22-24, l.43-78 : passer à Authorization Code + PKCE via une librairie OIDC, stocker le refresh dans un cookie `httpOnly`/`Secure`/`SameSite`, exposer un vrai `logout()` et l'appeler depuis la Navbar (`frontend/src/components/skin-beauty/Navbar.tsx` / `AppShell.tsx`).
4. **Arrêter de contourner la Gateway** — `frontend/vite.config.ts` l.10-25 : cibler `http://gateway:9999` pour `/utilisateurs`, `/analyses`, `/alertes`, `/routines`, `/welcome`, `/health` ; garder `/realms` vers Keycloak. Alignement indispensable avec l'issuer `http://keycloak:8099/realms/SkinBeautyRealm` (cf. `AGENT_HANDOFF.md` §8/P0-7).
5. **JWT sur les 2 appels directs** — `frontend/src/lib/api.ts` l.123-124 (`utilisateurApi.delete`) et l.231-233 (`configApi.getWelcome`) : passer par `apiFetch`.

### P1 — Fonctionnel majeur

6. **`res.json()` sur 204** — `frontend/src/lib/api.ts` l.89-95 : lire `res.text()` puis parser seulement si le corps est non vide (retourner `undefined` pour 204).
7. **Modal « Modifier étapes » globale** — `frontend/src/routes/routine.tsx` l.214-227 : initialiser `editedStep`/`editingStepIndex` (ex. `handleEditStep(0, steps[0])`) ou supprimer le bouton ; garder le bouton par étape l.358-364.
8. **Boutons imbriqués** — `frontend/src/routes/routine.tsx` l.339-375 : transformer le bouton conteneur l.339 en `<div>` (avec `role`/clavier) ou extraire les actions l.358-373.
9. **`enabled: isAdmin` sur Settings** — `frontend/src/routes/settings.tsx` l.222-227 : activer la query pour tous, masquer seulement le sélecteur admin l.521-539 ; la section Fitzpatrick l.496 devient alors accessible à un `user`.
10. **Suppression d'analyse 405** — côté backend `backend/profil-ms/.../AnalyseController.java` (ajouter `DELETE /analyses/{id}`) **ou** retirer le bouton `analysis.tsx` l.233-238 et la mutation l.79-88 ; décider contractuellement.
11. **`userId = 1` codé en dur** — `dashboard.tsx` l.30, `analysis.tsx` l.32, `routine.tsx` l.39, `settings.tsx` l.210, `notifications.tsx` l.30 : dériver l'identifiant de la session, et **bloquer l'affichage** tant que `currentUser === null` (compte `admin` sans profil MySQL) au lieu de retomber sur Alice.
12. **CRUD admin réel** — `frontend/src/routes/auth.tsx` l.43-47 (inscription) et `settings.tsx` l.207-209/320 (préférences) : implémenter via l'API Admin Keycloak et un endpoint profil, ou retirer les champs/boutons trompeurs.
13. **Rappels statiques** — `frontend/src/routes/notifications.tsx` l.67-74 : brancher sur un endpoint réel ou les supprimer.
14. **Double lockfile / reproductibilité** — `frontend/package-lock.json` + `frontend/bun.lock`, `frontend/Dockerfile` l.4-5, `.github/workflows/ci-cd.yml` l.104/108 : choisir un seul gestionnaire, committer le lockfile retenu, remplacer `npm install` par `npm ci`. Versionner `frontend/Dockerfile` et `frontend/.dockerignore`.

### P2 — Qualité / dette

15. **Marque** — `frontend/src/routes/index.tsx` l.1260 (« SkinAura » → « SkinBeauty »), `frontend/src/routes/notifications.tsx` l.73 (`bg-skyaura/40`), `frontend/src/styles.css` (variables `skyaura` à renommer).
16. **Duplication** — extraire un composant `UserSelector` partagé depuis les 5 routes (§6.8) et un `Field` partagé depuis `auth.tsx`/`settings.tsx`.
17. **Code mort** — supprimer ~40 composants `ui/` inutilisés et les dépendances Radix associées ; retirer les exports morts de `api.ts` (§5.3) et les imports inutilisés (`Edit` dans `analysis.tsx` l.9).
18. **`as any`** — `settings.tsx` l.164, l.245, l.400, l.594 : typer correctement `Select.onValueChange`, `Omit<Utilisateur,"id">` et `editingUser`.
19. **Tests** — créer `frontend/src/lib/api.test.ts` (cas 204, erreurs, JWT), `frontend/src/lib/keycloak.test.ts`, `frontend/src/hooks/use-auth.test.tsx`, des tests de rendu pour `routine.tsx` (HTML valide, modale) et un smoke Docker ; ajouter un runner (Vitest) et un script `test` dans `frontend/package.json` l.6-13.
20. **Landing** — `frontend/src/routes/index.tsx` l.16-19/46-51 : lazy-loader les vidéos, supprimer `5.mp4`/`hero-serum.jpg` non utilisés, alléger le monolithe.

---

## 11. Conclusion

Le frontend est **fonctionnel en démonstration Docker** (SSR, proxy, pages, appels API et moteur métier branché), mais **n'est pas prêt pour la production** : aucune route n'est protégée, la session est volatile et le mode démo simule une connexion sans token, la Gateway est contournée, deux appels API ne portent pas le JWT et plusieurs fonctionnalités affichées (modale « Modifier étapes », inscription, préférences, rappels) sont inopérantes. La priorité est la refonte auth + guards (P0), puis la correction des anomalies fonctionnelles (P1) et l'ajout de tests (P2-19), avant toute livraison.

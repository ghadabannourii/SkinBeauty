# SkinBeauty — Guide complet du projet

> **But de ce document** : permettre à un ingénieur (ou un assistant IA) qui découvre le dépôt
> de comprendre en une lecture *ce que fait le projet*, *comment il est construit*, *qui fait quoi*,
> *quels sont les cas d'usage réels* et *quelles sont les limites connues*.
>
> Dernière mise à jour : **2026-11-01** (port frontend passé à **8083**, frontend servi par Node/Vite).
>
> Documents complémentaires : [`README.md`](README.md) (démarrage rapide),
> [`ARCHITECTURE_COMPLETE.md`](ARCHITECTURE_COMPLETE.md) (détails d'implémentation historique),
> [`frontend/AGENTS.md`](frontend/AGENTS.md) (projet connecté à Lovable).

---

## Table des matières

1. [Le projet en une page](#1-le-projet-en-une-page)
2. [Carte du dépôt](#2-carte-du-dépôt)
3. [Démarrage, URLs et comptes](#3-démarrage-urls-et-comptes)
4. [Architecture globale](#4-architecture-globale)
5. [Cas d'usage (use cases) détaillés](#5-cas-dusage-use-cases-détaillés)
6. [Les gestions fonctionnelles](#6-les-gestions-fonctionnelles)
7. [Frontend — description détaillée](#7-frontend--description-détaillée)
8. [Backend — description détaillée par service](#8-backend--description-détaillée-par-service)
9. [Modèle de données](#9-modèle-de-données)
10. [Communications et contrats](#10-communications-et-contrats)
11. [Moteur de recommandation (règles)](#11-moteur-de-recommandation-règles)
12. [Sécurité et rôles](#12-sécurité-et-rôles)
13. [Monitoring](#13-monitoring)
14. [Variables d'environnement et ports](#14-variables-denvironnement-et-ports)
15. [Limites connues et pièges](#15-limites-connues-et-pièges)
16. [Dépannage](#16-dépannage)
17. [Où intervenir selon la tâche](#17-où-intervenir-selon-la-tâche)

---

## 1. Le projet en une page

**SkinBeauty** (aussi appelé *DeepSkyn* dans certains packages Java) est une application de
**dermo-cosmétique personnalisée**. L'utilisateur renseigne son profil (type de peau Fitzpatrick I–VI),
suit des **analyses cutanées** (score 0–100, âge réel, âge de la peau) et reçoit une **routine de soin
AM/PM personnalisée**, avec **détection des conflits d'ingrédients** (ex. Rétinol + AHA/BHA).

C'est avant tout un **projet d'architecture microservices** (cours / démonstration) :

| Pilier | Choix |
|---|---|
| Découpage | 2 microservices métier : `profil-ms` (utilisateurs/analyses/alertes) et `routine-ms` (routines + moteur de règles) |
| Communication | **Synchrone** Spring Cloud OpenFeign + **Asynchrone** RabbitMQ (3 queues) |
| Découverte | Eureka Server |
| Configuration | Spring Cloud Config Server (profil `native`) |
| Sécurité | Keycloak (OIDC, rôles `user` / `admin`) + Gateway Resource Server JWT |
| Données | MySQL (profil-ms) + MongoDB (routine-ms) |
| Frontend | React 19 + TanStack Router/Start (SSR) + Tailwind + shadcn/ui |
| Observabilité | Actuator + Prometheus + Grafana |
| Déploiement | Docker Compose (12 services) |

**Ce que le projet n'est pas** : il n'y a **aucun modèle d'IA réel** (pas de LLM, pas de vision).
Le « moteur IA » est un **système expert déterministe** à base de règles (voir §11).

---

## 2. Carte du dépôt

```
SkinBeauty/
├── docker-compose.yml          # 12 services : infra + métier + monitoring + frontend
├── README.md                   # démarrage rapide
├── ARCHITECTURE_COMPLETE.md    # ancienne doc technique détaillée
├── GUIDE_PROJET.md             # ← ce document
├── backend/
│   ├── eureka-server/          # Spring Boot — registre de services (8761)
│   ├── config-server/          # Spring Cloud Config, profil native (8888)
│   │   └── src/main/resources/config/{profil-ms,routine-ms}.properties
│   ├── gateway/                # Spring Cloud Gateway + OAuth2 Resource Server (9999)
│   ├── profil-ms/              # Spring Boot + JPA/MySQL + AMQP + Feign (8081)
│   ├── routine-ms/             # NestJS + Mongoose/MongoDB + AMQP + Swagger (3001)
│   ├── keycloak/               # SkinBeautyRealm-realm.json (realm importé au démarrage)
│   └── monitoring/             # prometheus.yml + provisioning Grafana
└── frontend/                   # TanStack Start (React 19) — port conteneur 3000
    ├── Dockerfile              # build puis `vite preview` (Node)
    ├── vite.config.ts          # ports + proxy /utilisateurs, /analyses, /routines, /realms…
    └── src/
        ├── routes/             # 7 pages (file-based routing)
        ├── components/         # skin-beauty/* (thème) + ui/* (shadcn)
        ├── hooks/use-auth.ts   # utilisateur courant + rôle
        └── lib/{api.ts,keycloak.ts}
```

---

## 3. Démarrage, URLs et comptes

### 3.1 Tout lancer

```bash
docker compose up -d --build          # depuis la racine SkinBeauty/
docker compose ps                     # vérifier l'état
```

Ordre de démarrage imposé par `depends_on` / healthchecks :
`mysql, mongo, rabbitmq` → `eureka-server` → `config-server` → `profil-ms`, `routine-ms` → `gateway` → `frontend`.

> **Prérequis** : libérer le port **3306** (MySQL de XAMPP) — MySQL Docker est exposé sur **3308**.
> Le port **3000** est pris par Grafana, d'où le frontend sur **8083**.

### 3.2 URLs

| Service | URL | Identifiants |
|---|---|---|
| **Frontend** | http://localhost:8083 | voir comptes ci-dessous |
| Gateway (API sécurisée) | http://localhost:9999 | JWT Keycloak |
| profil-ms (direct) | http://localhost:8081 | — (aucune sécurité) |
| routine-ms (direct) | http://localhost:3001 · Swagger `/api-docs` | — (aucune sécurité) |
| Eureka Dashboard | http://localhost:8761 | — |
| Config Server | http://localhost:8888 | — |
| Keycloak (admin) | http://localhost:8099 | `admin` / `admin` |
| RabbitMQ Management | http://localhost:15672 | `guest` / `guest` |
| Prometheus | http://localhost:9090 | — |
| Grafana | http://localhost:3000 | `admin` / `admin` |
| MySQL | `localhost:3308` (base `profil_db`) | `root` / `root` |
| MongoDB | `localhost:27017` (base `routine-db`) | — |

### 3.3 Comptes de connexion (realm `SkinBeautyRealm`)

| Email affiché sur `/auth` | Mot de passe | Rôles | Profil lié (MySQL) |
|---|---|---|---|
| `alice@skinbeauty.tn` | `alice123` | `user` | Alice Dupont — type **I**, analyse score 45 (28 ans / peau 34) |
| `youssef@skinbeauty.tn` | `youssef123` | `user` | Youssef Ben Ali — type **III**, analyse score 72 (35 / 30) |
| `admin@skinbeauty.tn` | `admin123` | `user` + `admin` | **aucun profil** (voir §15) |

Définis dans `backend/keycloak/SkinBeautyRealm-realm.json` (importés automatiquement par
`--import-realm` au premier démarrage de Keycloak).

Le champ EMAIL accepte aussi le **nom d'utilisateur seul** (`alice`, `admin`) :
`frontend/src/routes/auth.tsx:39` coupe la chaîne à `@`.

### 3.4 Données de démonstration (MySQL, créées au premier démarrage de profil-ms)

`backend/profil-ms/.../ProfilMsApplication.java` (si la table est vide) :

| id | Nom | Email | Type | Analyse |
|---|---|---|---|---|
| 1 | Alice Dupont | alice@deepskyn.tn | I | score 45, 28 / 34 ans |
| 2 | Youssef Ben Ali | youssef@deepskyn.tn | III | score 72, 35 / 30 ans |
| 3 | Aminata Traoré | aminata@deepskyn.tn | V | score 88, 22 / 20 ans |
| 4 | Lucas Martin | lucas@deepskyn.tn | II | — |

> Les 4 profils existent, mais seuls **alice** et **youssef** ont un compte Keycloak.

---

## 4. Architecture globale

```
                         ┌────────────────────────────┐
                         │  Navigateur                │
                         │  http://localhost:8083     │
                         └─────────────┬──────────────┘
                                       │ HTTP (SSR + assets)
                         ┌─────────────▼──────────────┐
                         │  frontend (React/TanStack) │   conteneur: 3000 → hôte: 8083
                         │  vite preview (Node)       │
                         └──────┬──────────┬──────────┘
                /utilisateurs…  │          │  /realms/…
                /analyses…      │          │
                /routines…      │          │
        ┌───────────────────────▼──┐   ┌───▼──────────────────────┐
        │ profil-ms (Spring Boot)  │   │ Keycloak (OIDC)          │
        │ :8081 · MySQL profil_db  │   │ :8099 · realm SkinBeauty │
        └───────┬──────────┬───────┘   └──────────────────────────┘
                │          │                      ▲
      Feign sync│          │ AMQP                 │ JWT (issuer)
                │          │                      │
        ┌───────▼──────────▼───────┐   ┌──────────┴───────────┐
        │ routine-ms (NestJS)      │   │ gateway (Spring)     │
        │ :3001 · MongoDB routine  │◄──┤ :9999 · OAuth2 RS    │
        └──────────────────────────┘lb └──────────────────────┘
                ▲                                ▲
                └──────── Eureka (8761) ─────────┘
                          Config Server (8888)

  RabbitMQ (5672 / UI 15672) — exchange direct `skinbeauty.exchange`
    analyse_terminee_queue  → consommée par routine-ms
    profil_maj_queue        → consommée par routine-ms
    conflit_detecte_queue   → consommée par profil-ms
```

### Tableau des services

| Conteneur | Technologie | Port hôte | Rôle |
|---|---|---|---|
| `skinbeauty-frontend` | React 19 / TanStack Start / Vite | **8083** (→ 3000) | UI + proxy API |
| `skinbeauty-gateway` | Spring Cloud Gateway (WebFlux) | 9999 | Point d'entrée sécurisé JWT, routage `lb://` |
| `skinbeauty-profil` | Spring Boot 3 / JPA / OpenFeign | 8081 | CRUD utilisateurs, analyses, alertes |
| `skinbeauty-routine` | NestJS 10 / Mongoose | 3001 | Routines AM/PM, moteur de règles, conflits |
| `skinbeauty-keycloak` | Keycloak 26.3.1 | 8099 | IAM, émission des JWT |
| `skinbeauty-eureka` | Eureka Server | 8761 | Annuaire de services |
| `skinbeauty-config` | Spring Cloud Config (native) | 8888 | Configuration centralisée |
| `skinbeauty-mysql` | MySQL 8 | 3308 (→ 3306) | Base `profil_db` |
| `skinbeauty-mongo` | MongoDB 7 | 27017 | Base `routine-db` |
| `skinbeauty-rabbitmq` | RabbitMQ 3 (management) | 5672 / 15672 | Bus d'événements |
| `skinbeauty-prometheus` | Prometheus 2.51 | 9090 | Collecte métriques Actuator |
| `skinbeauty-grafana` | Grafana 10.4 | 3000 | Dashboards |

---

## 5. Cas d'usage (use cases) détaillés

Légende : **F** = frontend, **P** = profil-ms, **R** = routine-ms, **K** = Keycloak, **MQ** = RabbitMQ.

### UC-01 — Consulter la vitrine (non connecté)
1. **F** `/` (route `index.tsx`, ~1300 lignes) : page marketing (hero vidéo, sections Science/Rituel/Communauté).
2. Aucun appel API. CTA « ENTER » → `/auth`.
*Services : frontend uniquement.*

### UC-02 — Se connecter
1. **F** `/auth` : formulaire EMAIL + MOT DE PASSE.
2. **F** extrait la partie avant `@` → `POST {frontend}/realms/SkinBeautyRealm/protocol/openid-connect/token`
   (`grant_type=password`, client public `skinbeauty-frontend`).
3. Requête proxifiée par Vite vers **K**.
4. **K** renvoie `access_token` + `refresh_token` ; stockés **en mémoire** (`lib/keycloak.ts`).
5. **F** redirige vers `/dashboard` après 500 ms.
6. Si Keycloak est injoignable (erreur réseau) : toast « mode démo » et redirection quand même
   (`auth.tsx:58-60`).

### UC-03 — Consulter son tableau de bord
1. **F** `useAuth()` lit le token en mémoire → rôles (`realm_access.roles`) → `isAdmin`.
2. **F** `GET /realms/.../userinfo` → `preferred_username`.
3. **F** `GET /utilisateurs` → recherche du profil dont l'email *avant @* = username (remplit `currentUser`).
4. **F** charge `GET /analyses/utilisateur/{id}` et `GET /alertes/utilisateur/{id}`.
5. Affichage : bonjour + nom, type Fitzpatrick, score, historique d'analyses, statut du jour, CTA routine.
*Admin : sélecteur d'utilisateurs en haut de page pour consulter n'importe quel profil.*

### UC-04 — Enregistrer une analyse (déclenche la routine automatiquement) ⭐
1. **F** `/analysis` (bloc « Nouvelle analyse ») : score 0–100, âge réel, âge peau.
2. **F** `POST /analyses` avec `{ utilisateur:{id}, score, ageReel, agePeau, dateAnalyse }`.
3. **P** `AnalyseService.save()` : valide l'utilisateur, sauvegarde dans `analyses_cutanees`,
   puis publie sur **MQ** `analyse_terminee_queue`
   `{ userId, skinScore, skinType, realAge, skinAge }`.
4. **R** `AnalyseConsumerService` reçoit le message → `RoutinesService.generateRoutine()`
   → génère AM/PM, détecte les conflits, **upsert MongoDB** (une routine par `userId`).
5. Si un conflit **high** existe → publication `conflit_detecte_queue`.
6. **P** `AlerteConflitListener` insère une ligne dans `alertes_conflits`.
7. Côté UI : toast « Analyse créée — la routine sera générée automatiquement ».

### UC-05 — Consulter sa routine AM/PM
1. **F** `/routine` → `GET /routines/user/{userId}` (routine-ms direct).
2. Onglets **AM / PM**, accordéon des étapes (`order`, `category`, `productName`, `activeIngredient`, `notes`).
3. Cases à cocher locales (non persistées) + progression.
4. Bloc « conflits détectés » si `conflicts.length > 0` (sévérité + recommandation).
5. Si 404 : encart « routine-ms indisponible / créez une analyse pour déclencher la génération ».

### UC-06 — Régénérer sa routine (synchrone, Feign)
1. **F** bouton « Régénérer » → `POST /utilisateurs/{id}/routine/regenerer`.
2. **P** calcule le payload depuis la **dernière analyse** (tri DESC) puis appelle en **Feign**
   `POST http://ROUTINE-MS/routines/generate`.
3. **R** régénère et renvoie la routine ; **P** la relaie telle quelle.
4. En cas d'indisponibilité de routine-ms → **P** renvoie `503`.

### UC-07 — Modifier manuellement les étapes (bouton visible pour tous, écriture `admin` côté Gateway)
1. **F** `/routine` → bouton « Modifier étapes » → dialogue d'édition JSON/structuré.
2. **F** `PUT /routines/user/{userId}/steps` `{ period: "AM"|"PM", steps: [...] }`.
3. **R** remplace le tableau, **recalcule les conflits**, sauvegarde, et publie un conflit **high** si apparu.
4. `lastUpdatedAt` mis à jour.

### UC-08 — Recevoir une alerte de conflit d'ingrédients ⭐
1. Déclencheur : génération auto (UC-04), régénération (UC-06) ou édition (UC-07).
2. **R** `ConflictDetectorService.detectConflicts()` génère toutes les paires d'ingrédients actifs
   (AM + PM) et les compare à la base de règles (§11).
3. Si ≥ 1 conflit `high` → `ConflictProducerService` publie sur **MQ** `conflit_detecte_queue`
   `{ userId, routineId, conflicts[], severity }`.
4. **P** `AlerteConflitListener` construit un résumé textuel par conflit et sauvegarde
   `alertes_conflits` (+ table `alerte_details`).
5. **F** `/notifications` : admin → toutes les alertes ou filtre par utilisateur ; utilisateur → ses alertes
   (`GET /alertes/utilisateur/{id}`), plus des rappels « beauté » statiques côté UI.

### UC-09 — Changer le type de peau (recalcule le SPF)
1. **F** `/settings` → sélection du type Fitzpatrick (section Profil, ou dialogue admin).
2. **F** `PUT /utilisateurs/{id}/type-peau` `{ typePeau: "IV" }`.
3. **P** `UtilisateurService.updateTypePeau()` sauvegarde et publie sur **MQ** `profil_maj_queue`
   `{ userId, newSkinType }`.
4. **R** `ProfilConsumerService` → `updateSkinType()` : régénère les étapes **AM**
   (SPF 50 pour I–II, SPF 30 pour III–VI), recalcule les conflits, sauvegarde.
   *Le score est re-déduit (heuristique Rétinol → 40, sinon 65).*

### UC-10 — Admin : gérer les utilisateurs (CRUD)
1. **F** `/settings` (section « Gestion des utilisateurs », visible si `isAdmin`) :
   tableau Nom / Prénom / Email / Type + boutons Nouveau / Modifier / Supprimer.
2. **F** `POST /utilisateurs`, `PUT /utilisateurs/{id}`, `DELETE /utilisateurs/{id}`.
3. **P** `UtilisateurService` : email unique (contrainte BDD), update partiel des 4 champs.
4. `DELETE` ne supprime **pas** les analyses liées ni la routine Mongo (pas de cascade).

### UC-11 — Admin : supprimer la routine d'un utilisateur
`/routine` → bouton « Supprimer » → `DELETE /routines/user/{userId}` (suppression du document Mongo).

### UC-12 — Exploiter le monitoring
Prometheus scrape `/actuator/prometheus` de `gateway`, `profil-ms`, `eureka-server`, `config-server`
(pas de métriques Node pour `routine-ms`). Grafana 3000 lit Prometheus (datasource provisionnée).

---

## 6. Les gestions fonctionnelles

| Gestion | Où (UI) | Qui | Backend |
|---|---|---|---|
| Authentification / session | `/auth` | tous | Keycloak (password grant), tokens en mémoire |
| Profil & préférences | `/settings` | connecté | surtout local (thème, objectifs) ; type de peau → profil-ms |
| Analyses cutanées | `/analysis` | tous (UI) — `POST /analyses` réservé à `admin` côté Gateway | profil-ms + MQ |
| Routines AM/PM | `/routine`, `/dashboard` | lecture + régénération : tous · suppression : admin | routine-ms |
| Conflits / alertes | `/notifications` | tous (filtré) | profil-ms (lecture) |
| Utilisateurs (annuaire) | `/settings` (admin) | admin | profil-ms CRUD |
| Configuration centralisée | — | ops | config-server (`welcome.message`) |
| Observabilité | Grafana / Prometheus | ops | Actuator |

---

## 7. Frontend — description détaillée

### 7.1 Stack

- **React 19** + **TanStack Start** (SSR) + **TanStack Router** (routing par fichiers) + **TanStack Query** (cache/mutations).
- **Tailwind CSS 4** + **shadcn/ui** (Radix) + `framer-motion` + `lucide-react` + `sonner` (toasts) + `recharts`.
- Build : `vite build` produit `dist/client` (assets) + `dist/server/server.js` (handler `fetch` SSR).
- **Pas de fichiers `.env`** : toutes les URLs API sont **relatives** (`VITE_*` non défini ⇒ chaîne vide).

### 7.2 Routes (`src/routes/`)

| Route | Fichier | Accès | Contenu |
|---|---|---|---|
| `/` | `index.tsx` | public | Vitrine marketing (hero vidéo, piliers, steps, chiffres, témoignages, CTA) |
| `/auth` | `auth.tsx` | public | Connexion Keycloak + onglet Inscription (démo) |
| `/dashboard` | `dashboard.tsx` | connecté | Profil, Fitzpatrick, dernière analyse, historique, statut du jour, sélecteur admin |
| `/routine` | `routine.tsx` | connecté | Rituel AM/PM, accordéon, cases faites, conflits, régénérer / éditer / supprimer (supprimer = admin) |
| `/analysis` | `analysis.tsx` | connecté | Nouvelle analyse + historique + suppression + résultats/objectifs (formulaire visible pour tous ; sélecteur d'utilisateurs réservé admin) |
| `/notifications` | `notifications.tsx` | connecté | Alertes de conflits (temps réel BDD) + rappels beauté statiques |
| `/settings` | `settings.tsx` | connecté | Admin : CRUD utilisateurs · Profil · Thème clair/sombre · Carte session Keycloak |

`__root.tsx` définit le shell global (thème, fond animé `AmbientBackground`, `Toaster`, métadonnées).

### 7.3 Composants

- `components/skin-beauty/` : `Navbar` (variante *marketing* ou *app*), `AppShell`, `GlowRing`, `AmbientBackground`, `ThemeToggle`.
- `components/ui/` : bibliothèque shadcn (button, card, dialog, table, select, tabs, sonner…).

### 7.4 Couche API (`src/lib/api.ts`)

Toutes les fonctions passent par `apiFetch()`, qui :
- appelle `getAccessToken()` et ajoute `Authorization: Bearer <token>` si présent ;
- lève une `Error("<status>: <body>")` si `!res.ok`.

| Objet | Méthodes |
|---|---|
| `utilisateurApi` | `getAll`, `getById`, `create`, `update`, `delete`, `updateTypePeau`, `getRoutine`, `getConflits`, `regenererRoutine` |
| `analyseApi` | `getAll`, `getById`, `getByUtilisateur`, `create`, `delete` |
| `alerteApi` | `getAll`, `getByUtilisateur` |
| `routineApi` | `getAll`, `getById`, `getByUserId`, `getConflicts`, `generate`, `updateSteps`, `delete`, `health` |
| `configApi` | `getWelcome` (vérifie Config Server) |

> ⚠️ `analyseApi.delete` n'a **pas** d'équivalent back-end (voir §15).

### 7.5 Authentification front (`src/lib/keycloak.ts`)

- Constantes : `KEYCLOAK_URL` (vide ⇒ relatif), realm `SkinBeautyRealm`, client `skinbeauty-frontend`.
- `login(username, password)` : **Resource Owner Password Credentials** (démo).
- Tokens en **variables de module** (pas de `localStorage`) ⇒ **un rechargement de page déconnecte**.
- `refreshToken()` avant expiration (marge 10 s), `logout()`, `getUserInfo()`, `getUserRoles()`.
- `useAuth()` (`src/hooks/use-auth.ts`) expose `{ isLoggedIn, isAdmin, currentUser, loading }` et
  résout le profil MySQL en comparant `email.split("@")[0]` au `preferred_username`.

### 7.6 Proxy de développement/production (`vite.config.ts`)

Le frontend n'appelle **pas** la Gateway : il appelle des chemins relatifs, proxifiés vers les services.

| Préfixe | Cible par défaut (dev) | Cible Docker (env) |
|---|---|---|
| `/utilisateurs`, `/analyses`, `/alertes`, `/welcome` | `http://localhost:8081` | `PROFIL_API_TARGET=http://profil-ms:8081` |
| `/routines`, `/health` | `http://localhost:3001` | `ROUTINE_API_TARGET=http://routine-ms:3001` |
| `/realms` | `http://localhost:8099` | `KEYCLOAK_TARGET=http://keycloak:8099` |

Le même objet `proxy` est utilisé pour `server` (dev) **et** `preview` (image Docker).

### 7.7 Image Docker du frontend

`frontend/Dockerfile` : `node:22-alpine` → `npm install` → `npm run build` → stage runtime qui copie
`node_modules`, `dist`, `package.json`, `tsconfig.json`, `vite.config.ts` **et `src/`**, puis :

```bash
npx vite preview --host 0.0.0.0 --port 3000 --strictPort
```

Pourquoi pas nginx ? Le build TanStack Start est **SSR** : `dist/client` ne contient pas d'`index.html`.
Copier ce dossier dans nginx affichait la page « Welcome to nginx ». `src/` est nécessaire car le plugin
TanStack Start résout ses entrées (`router`, `routes`) au démarrage de Vite.

---

## 8. Backend — description détaillée par service

### 8.1 `eureka-server` (8761)

Spring Boot / Spring Cloud Netflix Eureka. Enregistre et expose `GATEWAY`, `PROFIL-MS`, `ROUTINE-MS`,
`CONFIG-SERVER`. Utilisé par la Gateway (`lb://PROFIL-MS`, `lb://ROUTINE-MS`),
par Feign (`@FeignClient(name = "ROUTINE-MS")`) et par le client `eureka-js-client` de routine-ms.

### 8.2 `config-server` (8888)

Profil **native** : les fichiers sont dans le classpath `src/main/resources/config/`.

| Fichier | Contenu |
|---|---|
| `profil-ms.properties` | `welcome.message=Bienvenue sur profil-ms…` |
| `routine-ms.properties` | `welcome.message=Bienvenue sur routine-ms…` |

Consommé en `optional:configserver:` par profil-ms (actif) et gateway (désactivé).
Preuve de fonctionnement : `GET http://localhost:8081/welcome`.

### 8.3 `gateway` (9999)

Spring Cloud Gateway (WebFlux) + OAuth2 Resource Server.

**Routage**

| Route id | Predicate | Cible |
|---|---|---|
| `profil-service` | `Path=/utilisateurs/**,/analyses/**,/alertes/**,/welcome` | `lb://PROFIL-MS` |
| `routine-service` | `Path=/routines/**,/health` | `lb://ROUTINE-MS` |

**Sécurité** : `SecurityConfig.java` + `KeycloakRoleConverter` (lit `realm_access.roles` → `ROLE_user` / `ROLE_admin`).
CSRF désactivé (API stateless). JWT validé contre
`issuer-uri = http://keycloak:8099/realms/SkinBeautyRealm`.

### 8.4 `profil-ms` (8081) — Spring Boot + JPA + AMQP + Feign

**Rôle** : source de vérité pour *qui* est l'utilisateur et *quelles analyses* il a eues.

**Entités**

| Entité | Table | Champs |
|---|---|---|
| `Utilisateur` | `utilisateurs` | `id`, `nom`, `prenom`, `email` (unique), `typePeau` (I–VI) |
| `AnalyseCutanee` | `analyses_cutanees` | `id`, `utilisateur` (ManyToOne EAGER), `score`, `ageReel`, `agePeau`, `dateAnalyse` |
| `AlerteConflit` | `alertes_conflits` + `alerte_details` | `id`, `utilisateurId`, `routineId`, `severite`, `detailsConflits[]`, `dateAlerte` |

**Endpoints**

| Méthode | Chemin | Rôle (gateway) | Effet |
|---|---|---|---|
| GET | `/utilisateurs` | user/admin | Liste |
| GET | `/utilisateurs/{id}` | user/admin | Détail (404 si absent) |
| POST | `/utilisateurs` | **admin** | Création |
| PUT | `/utilisateurs/{id}` | **admin** | Mise à jour (nom, prénom, email, typePeau) |
| DELETE | `/utilisateurs/{id}` | **admin** | Suppression (204) |
| PUT | `/utilisateurs/{id}/type-peau` | authentifié* | Maj type + **MQ `profil_maj_queue`** |
| GET | `/utilisateurs/{id}/routine` | user/admin | **Feign** → routine-ms |
| GET | `/utilisateurs/{id}/conflits` | user/admin | **Feign** → routine-ms |
| POST | `/utilisateurs/{id}/routine/regenerer` | authentifié* | **Feign** → `POST /routines/generate` |
| GET | `/analyses` · `/{id}` · `/utilisateur/{userId}` | user/admin | Lecture |
| POST | `/analyses` | **admin** | Sauvegarde + **MQ `analyse_terminee_queue`** (201) |
| GET | `/alertes` · `/utilisateur/{userId}` | user/admin | Lecture des alertes |
| GET | `/welcome` | user/admin | Message du Config Server |

\* non listé explicitement dans `SecurityConfig` ⇒ tombe dans `anyExchange().authenticated()`.

**Configuration** : `application.properties` (MySQL `mysql:3306/profil_db`, RabbitMQ `rabbitmq:5672`,
Eureka, Config optional, Actuator Prometheus). `application-local.properties` pour un lancement hors Docker.

**RabbitMQ** (`RabbitMQConfig`) : celui qui consomme déclare queue + binding.
`skinbeauty.exchange` (direct) → binding `conflit_detecte_queue` (routing key identique).
`Jackson2JsonMessageConverter` pour le payload JSON.

### 8.5 `routine-ms` (3001) — NestJS + Mongoose + AMQP + Swagger

**Rôle** : produire et maintenir la routine de soin (AM/PM) et les conflits d'ingrédients.

**Endpoints (contrat figé, utilisé par Feign)**

| Méthode | Chemin | Description |
|---|---|---|
| POST | `/routines/generate` | Génère/régénère (201) : moteur de règles + conflits + upsert Mongo |
| GET | `/routines` | Toutes les routines (démo/admin) |
| GET | `/routines/user/{userId}` | Routine complète (404 si aucune) |
| GET | `/routines/user/{userId}/conflicts` | Conflits uniquement |
| PUT | `/routines/user/{userId}/steps` | Remplace AM ou PM + recalcul conflits |
| DELETE | `/routines/user/{userId}` | Supprime la routine |
| GET | `/routines/{id}` | Par `_id` Mongo (route déclarée **en dernier** pour ne pas capter `user`/`generate`) |
| GET | `/health` | `{"status":"UP","service":"routine-ms"}` |
| GET | `/api-docs` | Swagger UI |

**Validation** : `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })`
⇒ tout champ inconnu renvoie **400**.

**Modules** : `RoutinesModule` (contrôleur/service/schéma), `AiEngineModule`
(`RecommendationService`, `ConflictDetectorService`, `knowledge-base/ingredient-rules.ts`),
`MessagingModule` (2 consumers, 1 producer), configs Eureka + RabbitMQ (reconnexion auto, démarrage non bloquant).

### 8.6 `keycloak` (8099)

Image `quay.io/keycloak/keycloak:26.3.1`, `start-dev --import-realm`. Realm `SkinBeautyRealm` :

- rôles realm : `user`, `admin` ;
- client public `skinbeauty-frontend` (pas de secret, password grant utilisé) ;
- `redirectUris` : `http://localhost:3000/*`, `http://localhost:5173/*` (non utilisés par le password grant) ;
- 3 utilisateurs de test (§3.3) ;
- console d'administration : `admin` / `admin`.

---

## 9. Modèle de données

### 9.1 MySQL `profil_db` (généré par Hibernate, `ddl-auto=update`)

```sql
utilisateurs(id PK, nom, prenom, email UNIQUE, type_peau)
analyses_cutanees(id PK, utilisateur_id FK, score, age_reel, age_peau, date_analyse)
alertes_conflits(id PK, utilisateur_id, routine_id, severite, date_alerte)
alerte_details(alerte_id FK, detail)          -- @ElementCollection
```

### 9.2 MongoDB `routine-db`, collection `routines`

```jsonc
{
  "_id": ObjectId,
  "userId": 1,                 // unique + index — clé étrangère LOGIQUE vers profil-ms
  "skinType": "I",             // enum I..VI
  "amSteps": [                 // ordonnées par `order`
    { "order": 1, "category": "cleanser", "productName": "...", "activeIngredient": "Glycerin", "notes": "..." }
  ],
  "pmSteps": [ /* idem */ ],
  "conflicts": [
    { "ingredientA": "Retinol", "ingredientB": "AHA/BHA", "severity": "high", "recommendation": "Alterner les soirs…" }
  ],
  "generatedAt": ISODate,
  "lastUpdatedAt": ISODate
}
```

`category ∈ {cleanser, serum, moisturizer, sunscreen, treatment, toner}` · `severity ∈ {low, medium, high}`.

> **Pas de base relationnelle partagée** : la cohérence entre MySQL et MongoDB est assurée par
> **événements** (RabbitMQ) et par **appels Feign**, pas par une transaction distribuée.

---

## 10. Communications et contrats

### 10.1 Synchrone — OpenFeign (`profil-ms` → `routine-ms`)

| Client (`RoutineClient`) | Appel routine-ms | Utilisé par |
|---|---|---|
| `getRoutine(userId)` | `GET /routines/user/{userId}` | `GET /utilisateurs/{id}/routine` |
| `getConflicts(userId)` | `GET /routines/user/{userId}/conflicts` | `GET /utilisateurs/{id}/conflits` |
| `generateRoutine(dto)` | `POST /routines/generate` | `POST /utilisateurs/{id}/routine/regenerer` |

Gestion d'erreur : `FeignException.NotFound` → 404 ; toute autre exception → **503** « routine-ms indisponible ».

`GenerateRoutineRequestDTO` : `{ userId: Long, skinType: String, skinScore: int, realAge: int, skinAge: int }`.

### 10.2 Asynchrone — RabbitMQ

Exchange **direct** `skinbeauty.exchange`, routing key = nom de la queue.

| Queue | Producteur | Consommateur | Payload | Effet |
|---|---|---|---|---|
| `analyse_terminee_queue` | profil-ms (`AnalyseService.save`) | routine-ms (`AnalyseConsumerService`) | `{userId, skinScore, skinType, realAge, skinAge}` | Génère/écrase la routine |
| `profil_maj_queue` | profil-ms (`UtilisateurService.updateTypePeau`) | routine-ms (`ProfilConsumerService`) | `{userId, newSkinType}` | Met à jour `skinType`, régénère AM (SPF) |
| `conflit_detecte_queue` | routine-ms (`ConflictProducerService`) | profil-ms (`AlerteConflitListener`) | `{userId, routineId, conflicts[], severity}` | Crée une `AlerteConflit` |

Points d'implémentation :
- côté Java : `RabbitTemplate` + `@RabbitListener`, converter Jackson ;
- côté NestJS : `@golevelup/nestjs-rabbitmq` (`@RabbitSubscribe`, `AmqpConnection.publish`) ;
- **celui qui consomme déclare la queue et le binding** (`RabbitMQConfig`) ;
- les erreurs de consommation sont **loguées sans re-raise** pour éviter les boucles de retry.

### 10.3 Séquence complète « analyse → routine → alerte »

```
F                       P (profil-ms)                    MQ                    R (routine-ms)
│ POST /analyses          │                               │                        │
├────────────────────────>│ save MySQL                    │                        │
│                         ├── publish analyse_terminee ──>│                        │
│ 201 { analyse }         │                               ├── deliver ────────────>│ generateRoutine()
│<────────────────────────┤                               │                        │  ├ moteur de règles
│                         │                               │                        │  ├ conflits
│                         │                               │                        │  └ upsert Mongo
│                         │                               │<── publish conflit ────┤ (si severity=high)
│                         │<── deliver + save alerte ─────┤                        │
│ GET /alertes/utilisateur/{id}                           │                        │
├────────────────────────>│                               │                        │
```

### 10.4 Séquence « changement de type de peau »

```
F  PUT /utilisateurs/1/type-peau {typePeau:"IV"}
   → P save + publish profil_maj_queue
   → R updateSkinType() : AM régénérée (SPF 30), conflits recalculés
```

---

## 11. Moteur de recommandation (règles)

Fichier : `backend/routine-ms/src/ai-engine/recommendation.service.ts`.
Déterministe, aucune dépendance externe — idéal en démonstration.

### 11.1 Routine du matin (AM)

| # | Condition | Produit | Ingrédient actif |
|---|---|---|---|
| 1 | toujours | Nettoyant doux à la glycérine | `Glycerin` |
| 2 | `skinScore < 70` | Sérum Vitamine C 15 % | `Vitamin C` |
| 3 | toujours | Crème hydratante acide hyaluronique | `Hyaluronic Acid` |
| 4 | `skinType ∈ {I, II}` | Écran solaire **SPF 50** | `SPF` |
| 4 | sinon (III–VI) | Écran solaire **SPF 30** large spectre | `SPF` |

### 11.2 Routine du soir (PM)

| # | Condition | Produit | Ingrédient actif |
|---|---|---|---|
| 1 | toujours | Huile démaquillante douce | `Jojoba Oil` |
| 2 | `skinScore < 50` | Sérum Rétinol 0,3 % | `Retinol` |
| 2 | sinon | Sérum Niacinamide 10 % + Zinc | `Niacinamide` |
| 3 | toujours | Crème de nuit réparatrice | `Hyaluronic Acid` |

### 11.3 Détection de conflits

Algorithme (`conflict-detector.service.ts`) : concatène les `activeIngredient` AM + PM, génère toutes
les paires `(i, j)` sans répétition, cherche une règle **dans les deux sens** (A+B = B+A), retourne la liste.

Base de règles (`knowledge-base/ingredient-rules.ts`) :

| A | B | Sévérité | Recommandation |
|---|---|---|---|
| Retinol | Vitamin C | medium | moments différents (matin/soir) |
| Retinol | AHA/BHA | **high** | alterner les soirs |
| Retinol | Benzoyl Peroxide | **high** | ne jamais combiner |
| Vitamin C | AHA/BHA | medium | espacer de quelques heures |
| Niacinamide | Vitamin C | low | compatible à dose modérée |
| Retinol | Hyaluronic Acid | low | HA après le rétinol |
| AHA/BHA | Benzoyl Peroxide | medium | en alternance |
| SPF | AHA/BHA | low | SPF après les acides |

> Conséquence : une peau à score < 50 reçoit **Rétinol** (PM) ; si on y ajoute de l'AHA/BHA,
> un conflit **high** déclenche une alerte persistée côté MySQL.

---

## 12. Sécurité et rôles

### 12.1 Rôles

| Rôle realm | Authorities | Usage |
|---|---|---|
| `user` | `ROLE_user` | Lecture (dashboard, routine, alertes, analyses) |
| `admin` | `ROLE_admin` | Écriture : CRUD utilisateurs, création d'analyses |

Extraction : `realm_access.roles` (voir `gateway/.../KeycloakRoleConverter.java`).

### 12.2 Matrice d'accès (Gateway)

| Ressource | GET | POST | PUT | DELETE |
|---|---|---|---|---|
| `/utilisateurs/**` | `user`/`admin` | `admin` | `admin` | `admin` |
| `/analyses/**` | `user`/`admin` | `admin` | — | — |
| `/alertes/**` | `user`/`admin` | — | — | — |
| `/routines/**` | `user`/`admin` | `user`/`admin` | authentifié (fallback) | authentifié (fallback) |
| `/welcome`, `/health` | `user`/`admin` | — | — | — |
| `/actuator/**`, `/eureka/**`, Swagger | public | — | — | — |

### 12.3 Points importants

1. **La Gateway est le seul point de contrôle** des rôles. Le frontend, lui, passe par le **proxy Vite**
   directement vers `profil-ms` / `routine-ms`, qui **n'ont aucune sécurité** (`@CrossOrigin("*")`).
   ⇒ Cacher un bouton dans l'UI ne protège rien ; en démo, un `curl` direct sur 8081 fonctionne.
2. **L'issuer du token dépend de l'hôte utilisé** :
   - via le proxy frontend (`/realms`) → `iss = http://keycloak:8099/...` ⇒ **accepté** par la Gateway ;
   - en direct sur `http://localhost:8099` → `iss = http://localhost:8099/...` ⇒ **rejeté (401)** par la Gateway.
3. Tokens en mémoire : pas de persistance, **F5 = déconnexion**.
4. `logout()` appelle l'endpoint Keycloak de logout avec le refresh token.

---

## 13. Monitoring

`backend/monitoring/prometheus.yml` scrape `/actuator/prometheus` de :
`gateway:9999`, `profil-ms:8081`, `eureka-server:8761`, `config-server:8888`.

Grafana est provisionné par fichiers (`monitoring/grafana/datasources`, `.../dashboards`),
admin `admin`/`admin`, inscription désactivée.

Actuator exposé : `health`, `info`, `prometheus`, `metrics` (+ `refresh` sur profil-ms).

---

## 14. Variables d'environnement et ports

### Ports

| Hôte | Conteneur | Service |
|---|---|---|
| 8083 | 3000 | frontend |
| 9999 | 9999 | gateway |
| 8081 | 8081 | profil-ms |
| 3001 | 3001 | routine-ms |
| 8099 | 8099 | keycloak |
| 8761 | 8761 | eureka |
| 8888 | 8888 | config-server |
| 3308 | 3306 | MySQL |
| 27017 | 27017 | MongoDB |
| 5672 / 15672 | idem | RabbitMQ / UI |
| 9090 | 9090 | Prometheus |
| 3000 | 3000 | Grafana ⚠️ |

### Variables principales (`docker-compose.yml`)

| Service | Variables |
|---|---|
| profil-ms | `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME/PASSWORD`, `SPRING_JPA_HIBERNATE_DDL_AUTO`, `EUREKA_CLIENT_SERVICEURL_DEFAULTZONE`, `SPRING_RABBITMQ_*`, `SPRING_CONFIG_IMPORT` |
| routine-ms | `PORT`, `MONGO_URI`, `EUREKA_HOST`, `EUREKA_PORT`, `RABBITMQ_URI`, `SERVICE_NAME`, `SERVICE_HOST`, `SERVICE_IP` |
| gateway | `EUREKA_CLIENT_SERVICEURL_DEFAULTZONE`, `SPRING_SECURITY_OAUTH2_RESOURCESERVER_JWT_ISSUER_URI`, `..._JWK_SET_URI` |
| frontend | `PROFIL_API_TARGET`, `ROUTINE_API_TARGET`, `KEYCLOAK_TARGET` |

### Dev local (hors Docker)

- profil-ms : `application-local.properties` (MySQL `localhost:3307`, Confluence XAMPP) ;
- routine-ms : `.env` / `.env.example` (`MONGO_URI=mongodb://localhost:27017/...`, Eureka `localhost`) ;
- frontend : `npm install && npm run dev` (port 3000 par défaut, **en conflit avec Grafana** →
  arrêter le conteneur Grafana ou lancer `npm run dev -- --port 4200`) ;
  le proxy vise alors `localhost:8081 / 3001 / 8099`.

---

## 15. Limites connues et pièges

Ces points sont **réels dans le code actuel** ; à corriger avant toute mise en production.

1. **Frontend hors Gateway** — les appels sont relatifs et proxifiés vers 8081/3001/8099.
   Les règles de rôle de la Gateway ne s'appliquent donc pas au trafic de l'UI ; seul l'affichage
   conditionnel (`isAdmin`) masque les actions d'écriture.
2. **Suppression d'analyse** — `analyseApi.delete` existe côté frontend
   (`analysis.tsx:80`) mais `AnalyseController` **n'expose pas** `DELETE /analyses/{id}` ⇒ erreur 405.
3. **Inscription factice** — l'onglet « Inscription » affiche un toast et bascule sur « Connexion » ;
   aucun account n'est créé dans Keycloak (`auth.tsx:44-46`).
4. **`admin` sans profil** — `admin@skinbeauty.tn` n'a pas d'entrée `utilisateurs` ; `currentUser` reste
   `null`, le dashboard retombe sur l'utilisateur 1.
5. **Sélecteur d'utilisateur** — les 4 pages applicatives (`/dashboard`, `/routine`, `/analysis`,
   `/notifications`) alignent `selectedUserId` sur `currentUser.id` dès que le profil est résolu.
   Un compte **sans profil MySQL** (ex. `admin`) retombe donc sur `userId = 1` (Alice).
6. **Incohérence d'emails** — Keycloak `@skinbeauty.tn`, MySQL `@deepskyn.tn` ; le rapprochement se fait
   sur la partie avant `@` (`use-auth.ts:51-55`).
7. **Tokens en mémoire** — rechargement de page ⇒ déconnexion.
8. **Issuer JWT** — tokens obtenus en direct sur `localhost:8099` rejetés par la Gateway (voir §12.3).
9. **Pas de sécurité sur profil-ms/routine-ms** — CORS `*`, endpoints directs non protégés.
10. **Pas de cascade** — supprimer un utilisateur laisse ses analyses et sa routine Mongo orphelines.
11. **`updateSkinType` approxime le score** — déduit 40 ou 65 selon la présence de Rétinol.
12. **Pas de pagination / versioning d'API**, pas de tests d'intégration (seuls les tests de contexte Spring existent).
13. **Monitoring partiel** — routine-ms (Node) n'expose pas de métriques Prometheus.
14. **Docker Compose** : Grafana occupe 3000 (port par défaut de Vite/Grafana classique) ;
    MySQL hôte sur 3308 pour ne pas gêner XAMPP.
15. **Homonyme de nommage** — packages Java `tn.esprit.microservice.profilms`, entités « DeepSkyn »,
    produit « SkinBeauty » : c'est historique, ne pas se fier au nom du package.

---

## 16. Dépannage

| Symptôme | Cause probable | Correctif |
|---|---|---|
| Page blanche / « Welcome to nginx » | ancienne image statique | rebuild (`docker compose up -d --build frontend`) ; le conteneur doit lancer `vite preview` |
| Login : « Identifiants incorrects » | mauvais mot de passe ou utilisateur inconnu | utiliser un compte §3.3 ; le username est la partie avant `@` |
| Login : « Keycloak indisponible — mode démo » | proxy `/realms` ou conteneur Keycloak KO | `docker ps`, vérifier `KEYCLOAK_TARGET`, healthcheck Keycloak (peut rester `unhealthy` quelques minutes) |
| Dashboard vide pour admin | pas de profil MySQL associé | normal (§15.4) ; se connecter avec `alice` |
| `/routine` : « routine-ms indisponible » | pas encore de routine pour ce `userId` | créer une analyse (UC-04) ou « Régénérer » |
| Routine non créée après une analyse | queue/binding manquant, routine-ms KO | RabbitMQ UI → vérifier `analyse_terminee_queue` ; logs `docker logs skinbeauty-routine` |
| Alertes vides malgré un conflit | binding `conflit_detecte_queue` absent | `RabbitMQConfig` doit déclarer la queue **et** le binding |
| `503` sur `/utilisateurs/{id}/routine` | routine-ms arrêté | `docker compose up -d routine-ms` |
| `401` sur la Gateway avec un token valide | issuer `localhost:8099` vs `keycloak:8099` | obtenir le token via le proxy frontend (`/realms`) |
| Port 3306 occupé | MySQL XAMPP | arrêter XAMPP ou utiliser 3308 |
| Port 3000 occupé | Grafana / dev Vite | frontend Docker ⇒ 8083 ; dev ⇒ `--port` explicite |
| Modifications frontend invisibles | image non reconstruite | `docker compose build --no-cache frontend` |

Commandes utiles :

```bash
docker compose ps
docker logs -f skinbeauty-frontend
docker logs -f skinbeauty-routine
curl -s http://localhost:8083/ | head -c 200
curl -s http://localhost:8083/health                 # proxy → routine-ms
curl -s http://localhost:8081/welcome                # Config Server OK
curl -s http://localhost:8083/utilisateurs
```

---

## 17. Où intervenir selon la tâche

| Objectif | Fichier(s) |
|---|---|
| Ajouter une page | `frontend/src/routes/<nom>.tsx` (+ lien dans `components/skin-beauty/Navbar.tsx`) |
| Ajouter un appel API front | `frontend/src/lib/api.ts` |
| Changer les règles AM/PM | `backend/routine-ms/src/ai-engine/recommendation.service.ts` |
| Ajouter un conflit d'ingrédients | `backend/routine-ms/src/ai-engine/knowledge-base/ingredient-rules.ts` |
| Ajouter un champ utilisateur | entité `Utilisateur.java`, `UtilisateurService`, `UtilisateurController`, `api.ts`, `settings.tsx` |
| Ajouter une colonne d'analyse | `AnalyseCutanee.java` (+ front `analysis.tsx`) |
| Ajouter une route Gateway | `backend/gateway/src/main/resources/application.properties` + `SecurityConfig.java` |
| Ajouter un événement MQ | déclarer exchange/queue/binding dans `RabbitMQConfig.java` **et** `rabbitmq.config.ts`, puis producteur/consumer |
| Changer les ports | `docker-compose.yml` + `frontend/vite.config.ts` |
| Changer les comptes de test | `backend/keycloak/SkinBeautyRealm-realm.json` (⚠️ l'import ne rejoue que sur un volume Keycloak vide) |
| Ajouter une métrique | dépendance Actuator (Java) / `/metrics` custom (Node) + `monitoring/prometheus.yml` |

---

### Résumé en trois phrases

SkinBeauty est un **système microservices de routine de soin personnalisée** : un frontend React
discute avec **profil-ms** (utilisateurs/analyses, MySQL) et **routine-ms** (routines, MongoDB), reliés
par **Feign** (synchrone) et **RabbitMQ** (asynchrone), sécurisés par **Keycloak** derrière une **Gateway**.
Le « moteur IA » est un **système expert à règles** : le score de peau choisit les actifs, le type
Fitzpatrick choisit le SPF, et une base de règles détecte les combinaisons d'ingrédients à risque.
Un conflit **high** remonte par la queue `conflit_detecte_queue` et devient une **alerte persistée** côté MySQL, affichée dans `/notifications`.

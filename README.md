<div align="center">

# 🌿 SkinBeauty

**Companion dermatologique intelligent — plateforme microservices**

Du profil cutané à la routine personnalisée : analyses, recommandations, assistant IA et abonnement Premium,
dans une architecture distribuée sécurisée.

![Java 17](https://img.shields.io/badge/Java-17-orange)
![Spring Boot 3.3.5](https://img.shields.io/badge/Spring%20Boot-3.3.5-6DB33F)
![NestJS 11](https://img.shields.io/badge/NestJS-11-E0234E)
![React 19](https://img.shields.io/badge/React-19-61DAFB)
![FastAPI](https://img.shields.io/badge/FastAPI-0.143-009688)
![Docker Compose](https://img.shields.io/badge/Docker-Compose-2496ED)
![Tests](https://img.shields.io/badge/tests-434%20%7C%200%20%C3%A9chec-brightgreen)
![CI](https://img.shields.io/badge/CI-GitHub%20Actions-2088FF)

</div>

![Interface SkinBeauty](docs/screenshots/skinbeauty.png)

<p align="center"><em>Interface web SkinBeauty — tableau de bord et suivi personnalisé.</em></p>

---

> **Document unique et autonome.** Ce `README.md` consolide l'architecture, les diagrammes, la documentation
> de chaque module, les contrats API, la sécurité, l'observabilité et les résultats de tests. Les rapports
> détaillés de `docs/` restent disponibles comme archive de travail ; **le code fait foi** en cas de divergence.

---

## Aperçu

**SkinBeauty** est une plateforme de soin de la peau conçue comme un projet de fin d'études d'ingénieur,
avec une exigence de qualité proche de la production. Elle réunit :

- un **frontend React 19** (TanStack Start, Vite, Tailwind) pour le parcours utilisateur complet ;
- un **cœur métier en microservices** : profils et analyses en Spring Boot, routines et conflits en NestJS ;
- un **service IA FastAPI** optionnel pour l'explication, le RAG et le contrôle qualité d'image ;
- une **infrastructure Docker** complète : Keycloak, RabbitMQ, MySQL, MongoDB, Eureka, Config Server,
  Prometheus, Grafana, Redis et MinIO.

Le projet met l'accent sur trois choses : **la séparation des responsabilités**, **la sécurité de bout en bout**
(Keycloak, JWT, BFF, ownership) et **la vérifiabilité** (434 tests automatisés, CI sans `continue-on-error`,
documentation technique détaillée).

### Chiffres clés

| Indicateur | Valeur |
|---|---|
| Conteneurs Docker | **15 par défaut**, **17** avec `--profile ai` |
| Conteneurs applicatifs | **7 par défaut**, **8** avec l'IA (4 Spring Boot, 2 NestJS, 1 FastAPI, 1 frontend) |
| Microservices métier | **3** : `profil-ms`, `routine-ms`, `ai-service` (optionnel) |
| Tests automatisés | **434 tests, 0 échec** |
| Files RabbitMQ | **3** (analyse, mise à jour profil, conflit) |
| Routes frontend | **12** (publique, authentifiée, admin) |
| Tableaux de bord Grafana | **3** (services, RabbitMQ, IA) |
| Exigences tracées | **95** dans le cahier des charges |

> Le détail des tests et de leur exécution est dans [`docs/TEST_AUDIT.md`](docs/TEST_AUDIT.md).

### Compétences mises en œuvre

- **Architecture distribuée** : microservices Spring Boot / NestJS / FastAPI, Eureka, Config Server,
  Gateway, communication synchrone (OpenFeign) et asynchrone (RabbitMQ).
- **Sécurité applicative** : OAuth 2.0 / OIDC, Authorization Code + PKCE, Keycloak, BFF à cookie
  `HttpOnly`, validation JWT en profondeur, ownership et RBAC.
- **Ingénierie backend** : JPA/Hibernate, Mongoose, Flyway, Resilience4j, validation DTO, gestion
  d'erreurs, webhooks Stripe signés et idempotents.
- **Frontend moderne** : React 19, TanStack Start/Router, Vite 8, Tailwind 4, shadcn/ui, TanStack Query,
  formulaires typés avec Zod.
- **IA appliquée et responsable** : RAG sourcé, outils read-only, garde-fous médicaux, anti-injection,
  vision `QUALITY_ONLY`, séparation stricte entre règles déterministes et LLM.
- **Qualité et DevOps** : 434 tests, CI GitHub Actions, Docker Compose, Prometheus, Grafana, Redis,
  MinIO, documentation technique structurée.

---

## Sommaire

- [Aperçu](#aperçu)
- [Fonctionnalités](#fonctionnalités)
- [Architecture](#architecture)
  - [Vue d'ensemble](#vue-densemble)
  - [Diagramme de déploiement](#diagramme-de-déploiement)
  - [Routage des requêtes](#routage-des-requêtes)
  - [Diagrammes de séquence](#diagrammes-de-séquence)
- [Modules](#modules)
  - [Vue modulaire](#vue-modulaire)
  - [Frontend](#frontend)
  - [Gateway](#gateway)
  - [profil-ms](#profil-ms)
  - [routine-ms](#routine-ms)
  - [BFF](#bff)
  - [ai-service](#ai-service)
  - [Eureka et Config Server](#eureka-et-config-server)
  - [Keycloak](#keycloak)
  - [Monitoring](#monitoring)
- [Stack technique](#stack-technique)
- [Modèle de données](#modèle-de-données)
  - [MySQL](#mysql--profil_db)
  - [MongoDB](#mongodb--routine-db)
  - [SQLite](#sqlite--conversations-ia)
- [API REST](#api-rest)
- [Messagerie asynchrone](#messagerie-asynchrone)
- [Moteur de recommandation et IA](#moteur-de-recommandation-et-ia)
- [Sécurité](#sécurité)
- [Observabilité](#observabilité)
- [Démarrage rapide](#démarrage-rapide)
- [Développement local](#développement-local)
- [Configuration](#configuration)
- [Tests et CI](#tests-et-ci)
- [Structure du dépôt](#structure-du-dépôt)
- [Limites et perspectives](#limites-et-perspectives)
- [Documentation et archive](#documentation-et-archive)

---

## Fonctionnalités

| Domaine | Ce qui est livré |
|---|---|
| **Authentification** | Keycloak `SkinBeautyRealm`, rôles `user` / `admin`, Authorization Code + PKCE. Session persistante optionnelle via BFF (cookie `HttpOnly`, refresh silencieux). |
| **Profil & onboarding** | Création et mise à jour du profil cutané, type de peau Fitzpatrick (I–VI), liaison automatique au `sub` Keycloak. |
| **Analyses cutanées** | Saisie d'analyses (score, âge réel, âge de peau), historique, graphique d'évolution, suppression avec vérification d'ownership. |
| **Routines personnalisées** | Génération AM/PM déterministe, réordonnancement, ajout/suppression d'étapes, historique immuable et suivi journalier. |
| **Conflits d'ingrédients** | 8 règles métier, sévérités `low` / `medium` / `high`, alerte publiée dès qu'un conflit `high` est détecté. |
| **Assistant IA** | Chat explicatif FR/EN/AR, conversations persistées par `sub`, RAG sourcé, 7 outils read-only, garde-fous médicaux. |
| **Vision** | Contrôle qualité d'image (`QUALITY_ONLY`) : signature, dimensions, EXIF, netteté, luminance. **Aucun diagnostic ni score inventé.** |
| **Premium & facturation** | Plans serveur (mensuel / annuel), checkout sandbox ou Stripe, webhook HMAC idempotent, annulation, historique des paiements. |
| **Administration** | Tableau de bord admin en lecture seule : utilisateurs, analyses, abonnements actifs, paiements. |
| **Tableau de bord** | Synthèse du profil, des analyses, de la routine et des alertes. |
| **Notifications** | Alertes de conflit réelles, marquage lu / tout lu, filtres par sévérité. |
| **Paramètres** | Profil persisté, préférences, thème clair/sombre, internationalisation FR/EN/AR (RTL). |

---

## Architecture

### Vue d'ensemble

```mermaid
flowchart TB
  subgraph Client["Navigateur"]
    FE["Frontend React 19<br/>TanStack Start · Vite 8<br/>Tailwind 4 · shadcn/ui"]
  end

  subgraph Edge["Bordure et identité"]
    BFF["BFF NestJS :8084<br/>session HttpOnly · refresh"]
    GW["Gateway :9999<br/>JWT · rôles · routage"]
    KC["Keycloak :8099<br/>SkinBeautyRealm"]
    EUR["Eureka :8761"]
    CFG["Config Server :8888"]
  end

  subgraph Metier["Microservices métier"]
    P["profil-ms :8081<br/>Spring Boot · JPA"]
    R["routine-ms :3001<br/>NestJS · Mongoose"]
    AI["ai-service :8000<br/>FastAPI · profil ai"]
  end

  subgraph Data["Persistance"]
    MYSQL[("MySQL :3308<br/>profil_db")]
    MONGO[("MongoDB :27017<br/>routine-db")]
    SQLITE[("SQLite<br/>conversations")]
    REDIS[("Redis :6379")]
    MINIO[("MinIO :9000")]
    OLLAMA[("Ollama :11434")]
  end

  subgraph Async["Asynchrone"]
    MQ["RabbitMQ :5672<br/>skinbeauty.exchange"]
  end

  OBS["Prometheus :9090<br/>Grafana :3000"]

  FE -->|"OIDC + PKCE"| KC
  FE -->|"/bff"| BFF
  FE -->|"/api · /routines · /utilisateurs"| GW
  BFF -->|"proxy GET /api/**"| GW
  GW --> P
  GW --> R
  GW --> AI
  P <-->|"OpenFeign"| R
  P <-->|"événements"| MQ
  R <-->|"événements"| MQ
  P --> MYSQL
  R --> MONGO
  AI --> SQLITE
  AI --> OLLAMA
  AI -.->|"limiteur distribué"| REDIS
  AI -.->|"images signées"| MINIO
  P -.->|"métriques"| OBS
  R -.->|"métriques"| OBS
  AI -.->|"métriques"| OBS
  EUR -.-> P
  EUR -.-> R
  CFG -.-> P
```

### Diagramme de déploiement

```mermaid
flowchart LR
  subgraph Host["Docker Desktop · réseau interne"]
    subgraph Default["Profil par défaut — 15 conteneurs"]
      D1["frontend :8083→3000"]
      D2["gateway :9999"]
      D3["profil-ms :8081"]
      D4["routine-ms :3001"]
      D5["bff :8084"]
      D6["eureka :8761"]
      D7["config :8888"]
      D8["keycloak :8099"]
      D9["mysql :3308→3306"]
      D10["mongo :27017"]
      D11["rabbitmq :5672 / 15672"]
      D12["redis :6379"]
      D13["minio :9000 / 9001"]
      D14["prometheus :9090"]
      D15["grafana :3000"]
    end
    subgraph AIProfile["Profil ai — +2 conteneurs"]
      A1["ollama :11434"]
      A2["ai-service :8000"]
    end
  end
  Browser["Navigateur"] --> D1
  Browser -->|"OIDC"| D8
```

### Routage des requêtes

Tout le trafic applicatif traverse la **Gateway**, sauf le flux OIDC navigateur (`/realms/**`) et le BFF
optionnel (`/bff/**`). Le proxy Vite applique cette règle en développement comme en production.

| Ordre | Route Gateway | Prédicat | Destination |
|---:|---|---|---|
| 0 | `ai-service` | `Path=/api/v1/ai/**` | `http://ai-service:8000` (hors Eureka) |
| 1 | `profil-service` | `/utilisateurs/**`, `/analyses/**`, `/alertes/**`, `/welcome`, `/api/v1/**` | `lb://PROFIL-MS` |
| 2 | `routine-service` | `/routines/**`, `/health` | `lb://ROUTINE-MS` |

| Préfixe Vite | Cible | Service final |
|---|---|---|
| `/bff` | `BFF_TARGET` (`:8084`) | BFF |
| `/api/v1/ai` | `GATEWAY_TARGET` (`:9999`) | Gateway → ai-service |
| `/api` | `GATEWAY_TARGET` | Gateway → profil-ms / ai-service |
| `/utilisateurs`, `/analyses`, `/alertes`, `/welcome` | `GATEWAY_TARGET` | Gateway → profil-ms |
| `/routines`, `/health` | `GATEWAY_TARGET` | Gateway → routine-ms |
| `/realms` | `KEYCLOAK_TARGET` (`:8099`) | Keycloak |

> La route IA est déclarée **avant** `/api/v1/**` (`order=0`) pour ne pas être capturée par le préfixe
> générique de `profil-ms`. La Gateway valide le JWT, puis chaque service le revalide en défense en profondeur.

### Diagrammes de séquence

**Authentification (Authorization Code + PKCE)**

```mermaid
sequenceDiagram
  autonumber
  actor U as Utilisateur
  participant FE as Frontend
  participant KC as Keycloak
  participant GW as Gateway
  participant P as profil-ms
  U->>FE: Ouvre l'application
  FE->>KC: Authorization Code + PKCE (/realms)
  KC-->>FE: Code d'autorisation
  FE->>KC: Échange code → tokens
  KC-->>FE: access_token + refresh_token
  FE->>GW: GET /api/v1/me/profile (Bearer)
  GW->>GW: Vérifie signature, exp, issuer, rôles
  GW->>P: Transmet la requête
  P->>P: Revalide le JWT, résout le sub
  P-->>FE: Profil
```

**Analyse → routine → alerte**

```mermaid
sequenceDiagram
  autonumber
  actor U as Utilisateur
  participant FE as Frontend
  participant P as profil-ms
  participant MQ as RabbitMQ
  participant R as routine-ms
  participant DB as MongoDB
  U->>FE: Saisit une analyse
  FE->>P: POST /analyses (Bearer)
  P->>P: Valide l'ownership (sub)
  P->>P: Enregistre l'analyse (MySQL)
  P->>MQ: analyse_terminee_queue
  MQ-->>R: Consomme l'événement
  R->>R: Génère AM/PM (règles)
  R->>R: Détecte les conflits
  R->>DB: Upsert routine + historique
  alt Conflit high
    R->>MQ: conflit_detecte_queue
    MQ-->>P: Consomme l'événement
    P->>P: Crée une alerte (MySQL)
  end
  FE->>P: GET /api/v1/alertes
  FE->>R: GET /routines/user/{id}
```

**Assistant IA (RAG + outils)**

```mermaid
sequenceDiagram
  autonumber
  actor U as Utilisateur
  participant FE as Frontend
  participant GW as Gateway
  participant AI as ai-service
  participant LLM as Ollama
  participant DB as SQLite
  U->>FE: Question FR / EN / AR
  FE->>GW: POST /api/v1/ai/chat (Bearer)
  GW->>AI: Forward (JWT revalidé)
  AI->>AI: Auth + quota par sub
  AI->>AI: Garde-fous + anti-injection
  AI->>AI: RAG + outils read-only
  AI->>LLM: Complétion bornée
  LLM-->>AI: Réponse
  AI->>AI: Filtre citations + mention médicale
  AI->>DB: Persiste la conversation (owner_sub)
  AI-->>FE: Réponse + citations
```

**Facturation (sandbox ou Stripe)**

```mermaid
sequenceDiagram
  autonumber
  actor U as Utilisateur
  participant FE as Frontend
  participant P as profil-ms
  participant SP as Stripe / sandbox
  U->>FE: Choisit un plan
  FE->>P: POST /api/v1/billing/checkout {planCode}
  P->>P: Crée un paiement PENDING
  P-->>FE: Checkout
  FE->>SP: Paiement
  SP->>P: POST /api/v1/billing/webhook (signature)
  P->>P: Vérifie HMAC + idempotence event_id
  P->>P: Active Premium
  FE->>P: GET /api/v1/billing/subscription
  P-->>FE: Entitlement premium
```

### Communication inter-services

| Type | Canal | Producteur → consommateur | Usage |
|---|---|---|---|
| Synchrone | OpenFeign + Eureka | `profil-ms` → `routine-ms` | Lire la routine, les conflits, régénérer |
| Synchrone | HTTP interne | `routine-ms` → `profil-ms` | Résoudre le profil depuis le `sub` |
| Asynchrone | RabbitMQ | `profil-ms` ↔ `routine-ms` | Analyse terminée, mise à jour profil, conflit |
| Asynchrone | HTTP (BFF) | `BFF` → `gateway` | Proxy `GET /api/**` avec JWT injecté |
| Sortant | HTTP | `ai-service` → Ollama | Chat, embeddings, tags |

---

## Modules

### Vue modulaire

```mermaid
flowchart LR
  FE["frontend"] --> GW["gateway"]
  GW --> P["profil-ms"]
  GW --> R["routine-ms"]
  GW --> AI["ai-service"]
  P <-->|"Feign"| R
  P <-->|"RabbitMQ"| R
  P --> MYSQL[("MySQL")]
  R --> MONGO[("MongoDB")]
  AI --> SQLITE[("SQLite")]
  AI --> OLLAMA[("Ollama")]
  P --> CFG["config-server"]
  R --> EUR["eureka-server"]
  P --> EUR
  GW --> EUR
  BFF["bff"] --> GW
  KC["keycloak"] --> GW
  KC --> P
  KC --> R
  KC --> AI
  MON["monitoring"] -.-> P
  MON -.-> R
  MON -.-> AI
```

### Frontend

**Rôle** — application web SSR, point d'entrée du parcours utilisateur.

- **Stack** : React 19.2, TanStack Start / Router, Vite 8, Tailwind CSS 4, shadcn/ui, TanStack Query,
  React Hook Form + Zod, Recharts.
- **Routage** : file-based routing TanStack ; le layout racine est `src/routes/__root.tsx`, la route tree est
  générée (`routeTree.gen.ts`).
- **Communication** : toutes les URLs sont relatives et passent par le proxy Vite → Gateway (sauf `/realms`).
- **Auth** : Authorization Code + PKCE ; token en mémoire, ou session BFF si `VITE_BFF_URL=/bff`.
- **Build** : `vite preview` sert le bundle SSR dans le conteneur (port interne `3000`, exposé `8083`).

| Route | URL | Accès | Contenu |
|---|---|---|---|
| `index` | `/` | publique | Landing marketing |
| `auth` | `/auth` | publique | Connexion Keycloak |
| `auth-callback` | `/auth-callback` | publique | Callback PKCE |
| `onboarding` | `/onboarding` | authentifiée | Création du profil cutané |
| `dashboard` | `/dashboard` | authentifiée | Synthèse |
| `analysis` | `/analysis` | authentifiée | Analyses et évolution |
| `routine` | `/routine` | authentifiée | Routine AM / PM |
| `chat` | `/chat` | authentifiée | Assistant IA |
| `notifications` | `/notifications` | authentifiée | Alertes de conflit |
| `settings` | `/settings` | authentifiée | Profil et préférences |
| `subscription` | `/subscription` | authentifiée | Premium et paiements |
| `admin` | `/admin` | `admin` | Back-office lecture seule |

Structure principale :

```text
frontend/
├── src/routes/            # 12 routes + __root.tsx
├── src/components/        # UI et composants métier
├── src/lib/               # api, keycloak, billing, préférences
├── e2e/                   # 5 specs Playwright
├── public/
└── vite.config.ts         # proxy vers Gateway / Keycloak / BFF
```

**Tests** : 76 tests Vitest + Testing Library, typecheck TypeScript et build SSR en CI.

### Gateway

**Rôle** — unique point d'entrée API : validation JWT, mapping des rôles, routage vers les services.

- **Stack** : Spring Cloud Gateway, Spring Security OAuth2 Resource Server.
- **Validation** : signature JWKS, expiration, **liste fermée d'issuers** (`keycloak:8099` et `localhost:8099`).
- **Rôles** : `realm_access.roles` → `ROLE_user` / `ROLE_admin`.
- **Routes** : IA (`order=0`), profil (`order=1`), routine (`order=2`), discovery locator activé.
- **Accès** : `/actuator/**`, `/eureka/**`, Swagger et `POST /api/v1/billing/webhook` publics ;
  `/api/v1/admin/**` réservé à `admin`.
- **Config** : `backend/gateway/src/main/resources/application.properties`.

> La Gateway ne fait pas de contrôle d'ownership : chaque service revérifie l'identité et la propriété
> des ressources (défense en profondeur).

### profil-ms

**Rôle** — source de vérité des profils, analyses, alertes et facturation.

- **Stack** : Java 17, Spring Boot 3.3.5, Spring Data JPA, Flyway, Spring Security, OpenFeign, Resilience4j.
- **Identité** : `keycloak_subject` unique (nullable pour la migration), résolu depuis le `sub` du JWT.
  Aucun `userId` client n'est accepté sur `/api/v1/me/**`, `/api/v1/alertes` et `/api/v1/billing/**`.
- **Ownership** : `CurrentUserService.assertOwnership` protège chaque ressource personnelle ; l'admin
  ne contourne pas les règles métier sensibles.
- **Résilience** : timeouts Feign (1 s / 2 s), circuit breaker Resilience4j (`50 %`, fenêtre 10,
  cooldown 30 s), fallback `503` sans donnée inventée.
- **Persistance** : MySQL `profil_db`, Flyway `V1` → `V3`, `ddl-auto=update` par défaut et `validate`
  avec `SPRING_PROFILES_ACTIVE=prod`.
- **Facturation** : plans serveur, checkout sandbox, Stripe optionnel, webhook HMAC idempotent.

```text
backend/profil-ms/src/main/java/tn/esprit/microservice/profilms/
├── controller/     # Welcome, Utilisateur, Analyse, Alerte, AlerteV1, Me
├── billing/        # plans, checkout, Stripe, abonnements, paiements, webhooks
├── entity/         # Utilisateur, AnalyseCutanee, AlerteConflit
├── repository/     # Spring Data JPA
├── service/        # métier, CurrentUserService, AnalyseService, AlerteService
├── feign/          # RoutineClient (OpenFeign)
├── messaging/      # AlerteConflitListener
├── security/       # AllowedIssuersValidator, KeycloakRoleConverter
└── config/         # Security, RabbitMQ, résilience, Feign
```

**Données** : `utilisateurs`, `analyses_cutanees`, `alertes_conflits`, `alerte_details`, `abonnements`,
`paiements`, `payment_webhook_events`.

**Tests** : 68 tests (contrôleurs, services, sécurité, billing, migrations, résilience).

### routine-ms

**Rôle** — moteur déterministe des routines, détection des conflits, historique et suivi journalier.

- **Stack** : NestJS 11, Mongoose 8, `@golevelup/nestjs-rabbitmq`, Swagger, class-validator.
- **Sécurité** : `CurrentUserGuard` exige un `Bearer` et résout le profil via
  `GET {PROFIL_MS_URL}/api/v1/me/profile` ; `OwnershipGuard` compare le `userId` de la route au `profileId`
  issu du `sub`. Un admin ne contourne pas l'ownership.
- **Moteur** : règles AM/PM déterministes, 8 règles de conflit, version `rule-engine-v1`.
- **Historique** : chaque régénération, édition manuelle ou changement de phototype archive un snapshot
  immuable dans `routine_histories` (`REGENERATED`, `MANUAL_EDIT`, `SKIN_TYPE_UPDATE`).
- **Suivi** : `routine_daily_progress` avec index unique `(userId, date, period)` ; `completed` recalculé
  côté serveur.

```text
backend/routine-ms/src/
├── main.ts                      # HTTP + Swagger + Eureka
├── app.module.ts                # module racine
├── auth/                        # guards, identité, ownership
├── routines/                    # contrôleur, service, DTO, schémas
├── ai-engine/                   # génération AM/PM + conflits
├── messaging/                   # consumers/producer + enveloppe
├── config/                      # Eureka, RabbitMQ
└── health/                      # GET /health
```

**Tests** : 67 tests Jest + Supertest (règles, conflits, guards, ownership/IDOR, historique, progression,
messaging, Eureka).

### BFF

**Rôle** — session persistante optionnelle : le navigateur ne manipule jamais les tokens.

- **Stack** : NestJS 11, store de session en mémoire.
- **Cookie** : `skinbeauty_bff_session`, opaque, `HttpOnly`, `SameSite=Strict`, `Secure` en production,
  TTL `3600 s`.
- **Endpoints** : `POST /auth/session`, `GET /auth/session`, `POST /auth/logout`, `GET /api/*path`.
- **Proxy** : uniquement `GET /api/**` ; le JWT est injecté depuis la session liée au cookie.
- **Activation** : `VITE_BFF_URL=/bff`. Sans cette variable, le frontend conserve le token en mémoire.

> Le store étant en mémoire, le BFF est mono-instance. Une migration Redis est nécessaire avant tout
> déploiement horizontal.

**Tests** : 10 tests Jest + Supertest (session, refresh, cookie, proxy, 401).

### ai-service

**Rôle** — couche explicative optionnelle : chat, RAG sourcé, outils read-only, qualité d'image.

- **Stack** : FastAPI 0.143, Pydantic 2, httpx, PyJWT, SQLite, Ollama, pytest.
- **Activation** : profil Docker `ai` (`ollama` + `ai-service`).
- **Identité** : claim `sub` uniquement ; JWT vérifié (signature, `exp`, issuer, audience) en échec fermé.
- **Conversations** : SQLite `AI_CONVERSATIONS_DB`, index `owner_sub`, suppression en cascade.
- **RAG** : ingestion `pdf` / `txt` / `md`, chunking avec recouvrement, seuil de similarité, citations
  vérifiées, abstention si preuve insuffisante.
- **Outils** : 7 outils read-only, JSON Schema, allowlist par rôle, refus récursif des arguments
  d'identité.
- **Sécurité** : garde-fous médicaux FR/EN/AR, anti-injection `<untrusted_data>`, rate limiting par `sub`.
- **Vision** : `QUALITY_ONLY` strict, aucun diagnostic ni score.

```text
ai-service/
├── app/
│   ├── api/v1/         # routeur, dépendances
│   ├── core/           # config, sécurité, erreurs, middleware, rate limit, circuit breaker
│   ├── services/       # chat, RAG, retrieval, citations, safety, vision, ingestion, Ollama, storage
│   ├── repositories/   # conversations SQLite, vector store, audit
│   ├── tools/          # registre + règles ingrédients read-only
│   ├── schemas/        # Pydantic
│   └── workers/        # suivi d'ingestion en mémoire
├── knowledge_base/     # corpus + jeu d'évaluation (50 cas)
├── scripts/            # check_ollama, ingest_documents, evaluate_rag
└── tests/              # 203 tests pytest
```

**Tests** : 203 tests pytest hors ligne (mocks Ollama/Redis, aucun téléchargement).

### Eureka et Config Server

| Module | Rôle | Détail |
|---|---|---|
| `eureka-server` | Découverte de services | Les services Spring et la Gateway s'y enregistrent ; `routine-ms` utilise un client natif `fetch`. |
| `config-server` | Configuration centralisée | Profil `native`, `classpath:/config`, démarre après Eureka. Utilisé par `profil-ms` (`/welcome`). |

### Keycloak

- **Realm** : `SkinBeautyRealm`, importé depuis `backend/keycloak/SkinBeautyRealm-realm.json`.
- **Client** : public `skinbeauty-frontend`, Authorization Code + PKCE ; ROPC uniquement derrière
  `VITE_ENABLE_ROPC_LOGIN` pour les tests.
- **Rôles** : `user`, `admin`.
- **Comptes de démonstration** : `alice` (user), `youssef` (user), `admin` (user + admin).
  Les mots de passe ne sont pas versionnés ; ils se configurent via l'environnement Keycloak.
- **Port** : `8099` (HTTP dev ; un reverse proxy TLS est requis en production).

### Monitoring

- **Prometheus** : scrape les services Spring (Micrometer), `routine-ms` et `ai-service`.
- **Grafana** : provisionné avec 3 dashboards — `services-runtime.json`, `rabbitmq.json`,
  `ai-service.json` — et une datasource Prometheus.
- **Métriques IA** : `ai_requests_total`, `ai_chat_total`, `ai_ollama_calls_total`,
  `ai_rag_refusals_total`, `ai_tool_denied_total`, `ai_vision_requests_total`.
- **Règle** : aucune donnée personnelle (prompt, image, `sub` brut, token) en étiquette de métrique.

---

## Stack technique

| Couche | Technologies |
|---|---|
| **Frontend** | React 19.2, TanStack Start / Router, Vite 8, Tailwind CSS 4, shadcn/ui, TanStack Query, React Hook Form + Zod, Recharts, Vitest + Testing Library, Playwright |
| **Backend Java** | Java 17, Spring Boot 3.3.5, Spring Cloud 2023.0.3, Spring Cloud Gateway, OpenFeign, Resilience4j, Spring Security OAuth2 Resource Server, JPA/Hibernate, Flyway, Micrometer |
| **Backend Node** | NestJS 11, Mongoose 8, `@golevelup/nestjs-rabbitmq`, Swagger, class-validator, Jest + Supertest |
| **IA** | FastAPI 0.143, Pydantic 2, httpx, PyJWT, SQLite, Ollama, RAG, pytest |
| **Données** | MySQL 8, MongoDB 7, SQLite, Redis 7, MinIO |
| **Infrastructure** | Docker Compose, Eureka, Config Server, Keycloak 26.3.1, RabbitMQ 3-management, Prometheus 2.51, Grafana 10.4.2 |
| **CI/CD** | GitHub Actions (frontend, Java, NestJS, BFF, IA, Playwright, Docker, audit de dépendances) |

---

## Modèle de données

### MySQL — `profil_db`

```mermaid
erDiagram
  UTILISATEURS ||--o{ ANALYSES_CUTANEES : possede
  UTILISATEURS ||--o{ ALERTES_CONFLITS : recoit
  UTILISATEURS ||--o| ABONNEMENTS : souscrit
  UTILISATEURS ||--o{ PAIEMENTS : paie
  ABONNEMENTS ||--o{ PAIEMENTS : genere
  ALERTES_CONFLITS ||--o{ ALERTE_DETAILS : contient
  PAIEMENTS ||--o{ PAYMENT_WEBHOOK_EVENTS : journalise

  UTILISATEURS {
    bigint id PK
    varchar nom
    varchar prenom
    varchar email UK
    varchar type_peau
    varchar keycloak_subject UK
    datetime last_updated_at
  }
  ANALYSES_CUTANEES {
    bigint id PK
    bigint utilisateur_id FK
    int score
    int age_reel
    int age_peau
    date date_analyse
  }
  ALERTES_CONFLITS {
    bigint id PK
    bigint utilisateur_id FK
    varchar routine_id
    varchar severite
    datetime date_creation
    varchar event_id UK
    varchar correlation_id
    bit lu
  }
  ALERTE_DETAILS {
    bigint alerte_id FK
    varchar detail
  }
  ABONNEMENTS {
    bigint id PK
    bigint utilisateur_id UK
    varchar plan_code
    varchar statut
    datetime date_debut
    datetime date_fin
    datetime annule_le
    varchar fournisseur
  }
  PAIEMENTS {
    bigint id PK
    bigint utilisateur_id
    varchar checkout_id UK
    varchar plan_code
    decimal montant
    varchar devise
    varchar statut
    varchar fournisseur
    varchar reference_fournisseur
    datetime date_creation
    datetime date_paiement
  }
  PAYMENT_WEBHOOK_EVENTS {
    varchar event_id PK
    varchar event_type
    varchar checkout_id
    datetime received_at
  }
```

- **Migrations Flyway** : `V1__initial_schema.sql` (tables non destructives), `V2__add_keycloak_subject.sql`
  (colonne + index + unicité conditionnelle), `V3__ensure_evolution_columns.sql` (colonnes d'évolution).
- **Plans** : `PREMIUM_MONTHLY` (« Premium mensuel », 9,99 €, 30 jours) et `PREMIUM_YEARLY`
  (« Premium annuel », 99,00 €, 365 jours) sont des énumérations serveur, pas une table éditable.
- **Idempotence** : `alertes_conflits.event_id` et `payment_webhook_events.event_id` sont uniques.

### MongoDB — `routine-db`

```mermaid
classDiagram
  class Routine {
    +ObjectId _id
    +number userId
    +string skinType
    +RoutineStep[] amSteps
    +RoutineStep[] pmSteps
    +IngredientConflict[] conflicts
    +Date generatedAt
    +Date lastUpdatedAt
  }
  class RoutineHistory {
    +ObjectId _id
    +number userId
    +string routineId
    +string skinType
    +RoutineStep[] amSteps
    +RoutineStep[] pmSteps
    +IngredientConflict[] conflicts
    +string reason
    +string ruleVersion
    +Date generatedAt
    +Date archivedAt
  }
  class RoutineDailyProgress {
    +ObjectId _id
    +number userId
    +string routineId
    +string date
    +string period
    +number[] completedStepOrders
    +number totalSteps
    +boolean completed
  }
  class RoutineStep {
    +number order
    +string category
    +string productName
    +string activeIngredient
    +string notes
  }
  class IngredientConflict {
    +string ingredientA
    +string ingredientB
    +string severity
    +string recommendation
  }
  Routine *-- RoutineStep
  Routine *-- IngredientConflict
  RoutineHistory *-- RoutineStep
  RoutineHistory *-- IngredientConflict
```

- **Collections** : `routines` (1 document par `userId`, index unique), `routine_histories`
  (snapshots immuables), `routine_daily_progress` (index unique `userId + date + period`).
- **Catégories d'étape** : `cleanser`, `serum`, `moisturizer`, `sunscreen`, `treatment`, `toner`.

### SQLite — conversations IA

| Table | Contenu | Contraintes |
|---|---|---|
| `conversations` | Titre, langue, `owner_sub`, `archived_at`, horodatages | Index `owner_sub` |
| `messages` | Rôle, contenu, citations, appels d'outils | Clé étrangère vers `conversations`, cascade |

Toutes les requêtes filtrent par `owner_sub` ; un accès à une conversation d'autrui renvoie `404` ou
`403 OWNERSHIP_DENIED` sans révéler le contenu.

### Identité et isolation

La clé d'identité est **`keycloak_subject`** côté MySQL, **`owner_sub`** côté IA et `userId` (dérivé du
`profileId`) côté MongoDB. Elle garantit l'isolation des données entre utilisateurs et empêche tout
`userId` forgé par le client.

---

## API REST

Bases : Gateway `http://localhost:9999`, `profil-ms` `http://localhost:8081`, `routine-ms`
`http://localhost:3001` (Swagger `/api-docs`), `ai-service` `http://localhost:8000` (ou via Gateway
`/api/v1/ai/**`).

**Authentification** : `Authorization: Bearer <JWT>` Keycloak `SkinBeautyRealm`. Rôles issus de
`realm_access.roles` → `ROLE_user` / `ROLE_admin`. L'identité des routes « moi » est toujours le claim
`sub`.

### profil-ms

| Méthode | Chemin | Objet | Restriction |
|---|---|---|---|
| GET | `/welcome` | Message de config-server | `user` / `admin` |
| GET / POST | `/utilisateurs` | Liste / création | `admin` (`@PreAuthorize`) |
| GET / PUT / DELETE | `/utilisateurs/{id}` | Consultation / remplacement / suppression | Ownership (`allowAdmin=true`) |
| PUT | `/utilisateurs/{id}/type-peau` | Phototype + `profil_maj_queue` | Propriétaire ou `admin` |
| GET | `/utilisateurs/{id}/routine` | Routine via OpenFeign | Ownership strict |
| GET | `/utilisateurs/{id}/conflits` | Conflits via OpenFeign | Ownership strict |
| POST | `/utilisateurs/{id}/routine/regenerer` | Régénération depuis la dernière analyse | Propriétaire ou `admin` |
| GET / POST / PATCH | `/api/v1/me/profile` | Lire / lier (JIT) / mettre à jour mon profil | `sub` du JWT uniquement |
| GET | `/analyses` | Liste des analyses | `admin` |
| GET | `/analyses/{id}` | Une analyse | Ownership vérifié |
| GET | `/analyses/utilisateur/{userId}` | Analyses d'un utilisateur | Ownership vérifié |
| POST | `/analyses` | Crée une analyse + `analyse_terminee_queue` | Utilisateur authentifié |
| DELETE | `/analyses/{id}` | Suppression | Propriétaire |
| GET | `/api/v1/alertes` | Alertes paginées (`lu`, `severite`, `page`, `size`) | `sub` du JWT |
| PATCH | `/api/v1/alertes/{id}/read` | Marque une alerte comme lue | Propriétaire (404 sinon) |
| PATCH | `/api/v1/alertes/read-all` | Marque toutes mes alertes comme lues | Propriétaire |
| GET | `/alertes` | Toutes les alertes (contrat historique) | `admin` |
| GET | `/alertes/utilisateur/{userId}` | Alertes d'un utilisateur | Ownership strict |

### routine-ms

Toutes les routes exigent `Authorization: Bearer` ; `CurrentUserGuard` résout l'identité via
`GET {PROFIL_MS_URL}/api/v1/me/profile`, puis `OwnershipGuard` compare le `userId` au `profileId` issu
du `sub`. Un admin ne contourne pas l'ownership.

| Méthode | Chemin | Objet | Restriction |
|---|---|---|---|
| GET | `/health` | Réponse constante `UP` | Publique (`@Public`) |
| POST | `/routines/generate` | Génère la routine AM/PM, calcule les conflits | Propriétaire du `userId` |
| GET | `/routines` | Liste globale | `admin` |
| GET | `/routines/user/:userId` | Routine complète | Propriétaire |
| GET | `/routines/user/:userId/conflicts` | Conflits d'ingrédients | Propriétaire |
| GET | `/routines/user/:userId/history` | Historique paginé (`page`, `limit`) | Propriétaire |
| GET | `/routines/user/:userId/progress` | Suivi journalier (`date`, `period`) | Propriétaire |
| POST | `/routines/user/:userId/progress` | Upsert du suivi du jour | Propriétaire |
| GET | `/routines/user/:userId/progress/summary` | Synthèse (série, taux, streak) | Propriétaire |
| PUT | `/routines/user/:userId/steps` | Remplace les étapes AM ou PM, recalcule les conflits | Propriétaire |
| DELETE | `/routines/user/:userId` | Supprime la routine (200, pas 204) | Propriétaire |
| GET | `/routines/:id` | Routine par ObjectId Mongo | Ownership vérifié après lecture |

### Facturation

| Méthode | Chemin | Objet | Restriction |
|---|---|---|---|
| GET | `/api/v1/billing/plans` | Catalogue serveur | Authentifié |
| GET | `/api/v1/billing/subscription` | Mon abonnement + entitlement `premium` | `sub` du JWT |
| GET | `/api/v1/billing/payments` | Mes paiements | `sub` du JWT |
| POST | `/api/v1/billing/checkout` | Paiement `PENDING` (corps `planCode` uniquement) | `sub` du JWT |
| POST | `/api/v1/billing/checkout/stripe` | Checkout Stripe | `sub` du JWT |
| PATCH | `/api/v1/billing/subscription/cancel` | Annule le renouvellement, conserve l'accès | `sub` du JWT |
| POST | `/api/v1/billing/webhook` | Webhook sandbox, HMAC `X-Webhook-Signature` | Public, signature obligatoire |
| POST | `/api/v1/billing/webhook/stripe` | Webhook Stripe, `Stripe-Signature` | Public, signature obligatoire |
| GET | `/api/v1/admin/billing/subscriptions` | Abonnements (admin) | `admin` |
| GET | `/api/v1/admin/billing/payments` | Paiements (admin) | `admin` |

Premium n'est activé qu'après un webhook valide. Sans clés Stripe, le checkout reste en **sandbox**.

### ai-service

| Méthode | Chemin | Objet | Restriction |
|---|---|---|---|
| GET | `/health` | État informatif (`UP` / `DEGRADED`) ; `?strict=true` → 503 | Monitoring |
| GET | `/ready` | Readiness stricte (503 si dépendance requise absente) | Orchestrateur |
| GET | `/metrics` | Compteurs agrégés sans PII | Monitoring |
| POST | `/chat` | Assistant, conversation isolée par `sub` | JWT + quota |
| GET / POST | `/conversations` | Liste paginée (`archived`) / création | JWT, `sub` |
| GET / DELETE | `/conversations/{id}` | Lecture / suppression | JWT, ownership |
| PATCH | `/conversations/{id}/archive` | Archivage réversible | JWT, ownership |
| POST | `/knowledge/ingest` | Ingestion multipart auditée | Rôle `admin` |
| POST | `/analysis/explain` | Explication de faits fournis | JWT |
| POST | `/vision/analyze` | Qualité d'image (`QUALITY_ONLY`) | JWT + consentement |

### BFF

| Méthode | Chemin | Objet |
|---|---|---|
| POST | `/auth/session` | Échange les tokens PKCE contre un cookie opaque (`204`) |
| GET | `/auth/session` | Restaure la session, refresh silencieux si besoin |
| POST | `/auth/logout` | Révoque Keycloak (best-effort) + détruit la session |
| GET | `/api/*path` | Proxy GET vers la Gateway avec JWT injecté |
| GET | `/health` | Santé du BFF |

Le frontend appelle ces routes via le préfixe `/bff`.

### Conventions d'erreur

- **ai-service** : corps uniforme `{detail, code, request_id, details, path, timestamp, retryable}` ;
  `request_id` reprend `X-Correlation-Id` si fourni. Validation Pydantic → `400 VALIDATION_ERROR`.
- **routine-ms** : `ValidationPipe({ whitelist, forbidNonWhitelisted, transform })` → `400`
  `{statusCode, message, error}` ; ownership → `403` ; absence → `404`.
- **profil-ms** : `ResponseStatusException` / `ResponseEntity`, format Spring Boot sur les contrôleurs
  historiques.
- **Codes transverses** : `400`, `401`, `403` (`FORBIDDEN` / `OWNERSHIP_DENIED`), `404`, `415`,
  `422`, `429`, `500`, `502`, `503`, `504`.

---

## Messagerie asynchrone

Exchange direct `skinbeauty.exchange` ; la routing key porte le nom de la queue.

| Routing key | Producteur → consommateur | Effet |
|---|---|---|
| `analyse_terminee_queue` | `profil-ms` → `routine-ms` | Génère ou met à jour la routine après une analyse |
| `profil_maj_queue` | `profil-ms` → `routine-ms` | Recalcule la routine après changement de type de peau |
| `conflit_detecte_queue` | `routine-ms` → `profil-ms` | Crée une alerte pour un conflit `high` |

**Enveloppe** (compatible avec les champs métier historiques) :

```json
{
  "eventId": "7c9e6679-7425-40de-944b-e07fc1f90ae7",
  "eventType": "ingredient_conflict_detected",
  "version": 1,
  "occurredAt": "2026-12-11T09:30:00Z",
  "correlationId": "9f1c2b3a-...",
  "userId": 1,
  "routineId": "672f...",
  "conflicts": [],
  "severity": "high"
}
```

**Fiabilité** :

- queue durable + exchange direct explicite (plus d'exchange par défaut) ;
- `conflit_detecte_queue` possède une **DLQ** `conflit_detecte_dlq` via `skinbeauty.dlx` ;
- retry consommateur Spring : 3 tentatives, backoff 1 s, `default-requeue-rejected=false` ;
- **idempotence** : `event_id` unique en base pour les alertes et les webhooks ;
- `correlation_id` propagé pour tracer un événement de bout en bout ;
- consommateurs NestJS avec reconnexion automatique (`reconnectTimeInSeconds: 5`).

---

## Moteur de recommandation et IA

### Un moteur déterministe, pas une boîte noire

La génération de routine est un **système expert** entièrement déterministe, exécuté dans `routine-ms`.
Aucun LLM n'intervient dans la décision.

| Condition | Décision |
|---|---|
| `score < 70` | Sérum **Vitamine C** le matin |
| `score < 50` | **Rétinol** le soir |
| `score ≥ 50` | **Niacinamide** le soir |
| Fitzpatrick **I–II** | Écran solaire **SPF 50** |
| Fitzpatrick **III–VI** | Écran solaire **SPF 30** large spectre |

Huit règles de conflits couvrent les associations à risque :

| Ingrédients | Sévérité |
|---|---|
| Retinol + AHA/BHA | `high` |
| Retinol + Benzoyl Peroxide | `high` |
| Retinol + Vitamin C | `medium` |
| Vitamin C + AHA/BHA | `medium` |
| AHA/BHA + Benzoyl Peroxide | `medium` |
| Niacinamide + Vitamin C | `low` |
| Retinol + Hyaluronic Acid | `low` |
| SPF + AHA/BHA | `low` |

Dès qu'un conflit `high` est présent, une alerte est publiée vers `profil-ms`.

### Le service IA explique, il ne décide pas

Le service FastAPI (`--profile ai`) ajoute une couche explicative :

- **RAG sourcé** : ingestion `pdf` / `txt` / `md`, découpage avec recouvrement, seuil de similarité,
  citations vérifiées et abstention si la preuve est insuffisante ;
- **7 outils read-only** : profil, routine, ingrédients, conflits, historique d'analyse, explication,
  suggestions — validation JSON Schema et allowlist par rôle ;
- **garde-fous médicaux** : refus de diagnostic ou de prescription, orientation vers un professionnel
  en cas de signal d'alerte, mention systématique « ne remplace pas un dermatologue » ;
- **anti-injection** : contexte RAG, historique et sorties d'outils isolés dans `<untrusted_data>` ;
- **conversations isolées** par `sub`, avec persistance SQLite et suppression en cascade ;
- **vision `QUALITY_ONLY`** : contrôle de qualité d'image uniquement, sans score de peau ni diagnostic.

| Outil IA | Lecture |
|---|---|
| `get_user_skin_profile` | Profil cutané |
| `get_current_routine` | Routine courante |
| `get_ingredient_information` | Fiche ingrédient |
| `check_ingredient_conflicts` | Conflits |
| `get_analysis_history` | Historique d'analyses |
| `explain_skin_analysis` | Explication |
| `suggest_routine_improvements` | Suggestions |

### Base de connaissances et évaluation

| Source (`ai-service/knowledge_base/`) | Contenu |
|---|---|
| `skin_knowledge_sample.md` | Fiche cosmétique pédagogique, non validée médicalement |
| `ingredient_rules_sample.md` | Copie en lecture seule des 8 règles déterministes de `routine-ms` |
| `fitzpatrick_sample.md` | Règles cosmétiques par phototype (aucun diagnostic ni score) |
| `golden_dataset.json` | 50 cas : 20 conflits, 15 routines, 10 Fitzpatrick, 5 refus |
| `MODEL_AUDIT.md` | Fiche d'audit vision (aucun modèle déployé) |

Whitelist d'ingestion : `.pdf`, `.txt`, `.md` ; borne `RAG_MAX_SOURCE_BYTES` ; déduplication par
empreinte SHA-256 ; métadonnées obligatoires `license` et `validated_by`. Aucune source non auditée
n'est acceptée ; en production, ces exemples doivent être remplacés par des documents validés.

L'évaluation RAG repose sur **50 cas** (conflits, routines, Fitzpatrick, refus). Les métriques live
(P@5, taux de refus) restent à valider avec Ollama et Chroma réels — c'est assumé et documenté.

---

## Sécurité

| Couche | Mesures |
|---|---|
| **Identité** | Keycloak `SkinBeautyRealm`, rôles `user` / `admin`, client public `skinbeauty-frontend`, Authorization Code + PKCE |
| **Gateway** | Validation JWT (signature, expiration, JWKS, liste fermée d'issuers), mapping des rôles, routes admin protégées |
| **Services** | Revalidation JWT, `CurrentUserService.assertOwnership`, guards NestJS, `sub` comme seule source d'identité |
| **BFF** | Cookie opaque `HttpOnly`, `SameSite=Strict`, `Secure` en production, refresh silencieux, proxy `GET /api/**` |
| **Facturation** | Webhook HMAC / Stripe, signature obligatoire, idempotence par `event_id`, activation Premium uniquement après webhook valide |
| **IA** | JWT fail-closed, rate limiting par `sub`, uploads bornés, anti-injection, citations vérifiées, ownership des conversations |
| **CORS** | Origines explicitement autorisées (Vite, Docker) ; plus de `*` |
| **Secrets** | Aucun secret versionné ; tout passe par `.env` (voir [Configuration](#configuration)) |

Le realm contient trois comptes de démonstration : `alice`, `youssef` et `admin`. Les mots de passe
ne sont pas reproduits dans ce dépôt ; ils se configurent via l'environnement Keycloak.

---

## Observabilité

- **Prometheus** collecte les métriques des services Spring (Micrometer) et les compteurs du service IA
  (`ai_requests_total`, `ai_chat_total`, `ai_ollama_calls_total`, `ai_rag_refusals_total`,
  `ai_tool_denied_total`, `ai_vision_requests_total`).
- **Grafana** est provisionné avec **3 dashboards** : `services-runtime.json`, `rabbitmq.json`,
  `ai-service.json`.
- **Correlation IDs** : `X-Request-Id` / `X-Correlation-Id` traversent les appels et apparaissent dans
  les erreurs uniformes du service IA.
- **Aucune donnée personnelle** (prompt, image, `sub` brut, token) n'est utilisée comme étiquette de
  métrique côté service IA ; les logs se limitent à la méthode, la route, le statut, la durée et le
  `request_id`.

---

## Démarrage rapide

### Prérequis

- Docker Desktop avec Docker Compose v2
- ~8 Go de RAM disponibles pour la pile complète (davantage avec le profil IA)
- Les ports `3000`, `3308`, `5672`, `8081`, `8083`, `8084`, `8099`, `8761`, `8888`, `9000`, `9090`,
  `9999`, `15672`, `27017` libres. En développement local, le frontend et Grafana utilisent tous deux
  `3000` : arrêter Grafana ou changer le port du frontend.

### Lancer la plateforme

```bash
# 1. Copier le modèle de configuration
cp .env.example .env

# 2. Remplacer les CHANGE_ME_* dans .env par des valeurs locales

# 3. Vérifier la configuration Compose
docker compose --env-file .env.example -f docker-compose.yml config --quiet

# 4. Démarrer la pile par défaut (15 services)
docker compose --env-file .env -f docker-compose.yml up --build -d
```

Avec l'assistant IA (17 services, ajoute Ollama et FastAPI) :

```bash
docker compose --env-file .env -f docker-compose.yml --profile ai up --build -d
```

> Les variables `VITE_*` sont injectées **au build** par Vite. Après modification de `.env`,
> relancer `up --build`.

### Points d'entrée

| Interface | URL |
|---|---|
| Application | <http://localhost:8083> |
| Gateway | <http://localhost:9999> |
| Eureka | <http://localhost:8761> |
| Config Server | <http://localhost:8888> |
| Keycloak | <http://localhost:8099> |
| Swagger `routine-ms` | <http://localhost:3001/api-docs> |
| BFF | <http://localhost:8084> |
| RabbitMQ | <http://localhost:15672> |
| Prometheus | <http://localhost:9090> |
| Grafana | <http://localhost:3000> |
| MinIO Console | <http://localhost:9001> |
| AI Service *(profil `ai`)* | <http://localhost:8000/api/v1/ai/health> |
| Ollama *(profil `ai`)* | <http://localhost:11434> |

---

## Développement local

Les services peuvent être lancés individuellement pour itérer sans reconstruire les images.

```bash
# Java — dans l'ordre : Eureka, Config, Profil, Gateway
mvn -f backend/eureka-server/pom.xml spring-boot:run
mvn -f backend/config-server/pom.xml spring-boot:run
mvn -f backend/profil-ms/pom.xml spring-boot:run
mvn -f backend/gateway/pom.xml spring-boot:run

# NestJS
cd backend/routine-ms && npm ci && npm run start:dev
cd backend/bff-service && npm ci --legacy-peer-deps && npm run start:dev

# Frontend (proxy Vite vers la Gateway)
cd frontend && npm ci && npm run dev

# Service IA
cd ai-service
python -m venv .venv
# Windows : .venv\Scripts\activate
pip install -r requirements.txt
python -m uvicorn app.main:app --reload --port 8000
```

Le frontend de développement écoute sur <http://localhost:3000> et proxifie `/realms/**` vers Keycloak
et tout le reste vers la Gateway (`frontend/vite.config.ts`).

---

## Configuration

Toute la configuration passe par des variables d'environnement. Le modèle complet est
[`.env.example`](.env.example) ; aucun secret réel n'est versionné.

| Groupe | Variables principales |
|---|---|
| **MySQL** | `MYSQL_DATABASE`, `MYSQL_ROOT_USERNAME`, `MYSQL_ROOT_PASSWORD` |
| **RabbitMQ** | `RABBITMQ_DEFAULT_USER`, `RABBITMQ_DEFAULT_PASS` |
| **Keycloak** | `KEYCLOAK_ADMIN_USERNAME`, `KEYCLOAK_ADMIN_PASSWORD` |
| **Grafana** | `GRAFANA_ADMIN_USER`, `GRAFANA_ADMIN_PASSWORD` |
| **Facturation** | `BILLING_WEBHOOK_SECRET`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_SUCCESS_URL` |
| **Cache / stockage** | `REDIS_PASSWORD`, `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD` |
| **Frontend (build)** | `VITE_BFF_URL`, `VITE_BILLING_PROVIDER`, `VITE_GOOGLE_SSO_ENABLED` |
| **BFF** | `BFF_CORS_ORIGIN` |
| **IA** | `OLLAMA_*`, `AI_AUTH_*`, `AI_RATE_LIMIT_*`, `AI_REDIS_*`, `AI_STORAGE_*`, `CHROMA_*`, `RAG_*` |

Principes appliqués :

- `cp .env.example .env`, puis remplacer les `CHANGE_ME_*` par des valeurs locales ou des secrets
  d'environnement (GitHub Secrets, Vault…) ;
- le fichier `.env` est exclu du dépôt ;
- la configuration Compose se valide sans secret réel :
  `docker compose --env-file .env.example -f docker-compose.yml config --quiet` ;
- Stripe reste en **sandbox** tant que `STRIPE_SECRET_KEY` et `STRIPE_WEBHOOK_SECRET` sont vides ;
- `VITE_BFF_URL=/bff` active la session persistante ; vide, le comportement historique (tokens en
  mémoire) est conservé ;
- le service IA refuse de démarrer en production si l'authentification est désactivée ou si un quota
  vaut zéro.

---

## Tests et CI

### Total : 434 tests, 0 échec

| Composant | Tests exécutés |
|---|---:|
| Frontend (Vitest + Testing Library) | 76 |
| Java (Eureka 2, Config 2, Profil 68, Gateway 6) | 78 |
| `routine-ms` (Jest + Supertest) | 67 |
| BFF (Jest + Supertest) | 10 |
| `ai-service` (pytest) | 203 |
| **Total** | **434** |

### Commandes

```bash
# Java
mvn -f backend/eureka-server/pom.xml test
mvn -f backend/config-server/pom.xml test
mvn -f backend/profil-ms/pom.xml test
mvn -f backend/gateway/pom.xml test

# NestJS
cd backend/routine-ms && npm ci && npm run build && npm run lint && npm test
cd backend/bff-service && npm ci --legacy-peer-deps && npm run build && npm test

# Frontend
cd frontend && npm ci && npx tsc --noEmit -p tsconfig.json && npm run lint && npm test && npm run build

# IA
cd ai-service && python -m pytest -q
```

### Intégration continue

```mermaid
flowchart LR
  T["Push / Pull request"] --> F["frontend<br/>typecheck · lint · Vitest · build SSR"]
  T --> PW["playwright<br/>5 specs E2E"]
  T --> J["java ×4<br/>eureka · config · profil · gateway"]
  T --> N["nestjs<br/>build · lint · Jest"]
  T --> B["bff<br/>build · Jest"]
  T --> AI["ai-service<br/>pytest 203"]
  T --> D["docker<br/>compose config · builds"]
  T --> S["security<br/>npm audit · pip-audit"]
  F --> G["PR bloquée si un job échoue"]
  PW --> G
  J --> G
  N --> G
  B --> G
  AI --> G
  D --> G
  S --> G
```

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) exécute **8 jobs indépendants** : frontend,
Playwright, Java (matrice 4 services), NestJS `routine-ms`, BFF, service IA, validation
Docker/Compose et audit de dépendances. Aucun job n'utilise `continue-on-error` : un échec bloque la PR.

[`.github/workflows/ci-cd.yml`](.github/workflows/ci-cd.yml) valide la configuration Compose et
conditionne la publication Docker aux secrets `DOCKER_USERNAME` / `DOCKER_PASSWORD`.

**Périmètre honnête** : les 5 specs Playwright sont écrites mais n'ont pas été exécutées dans
l'environnement de rédaction (`NEEDS_VALIDATION`). La couverture frontend mesurée (63,82 % statements)
ne porte que sur 4 fichiers instrumentés, pas sur l'ensemble de l'application.

---

## Structure du dépôt

```text
SkinBeauty/
├── frontend/                        # React 19 / TanStack Start / Vite 8
│   ├── src/routes/                  # 12 routes (public, auth, admin)
│   ├── src/components/              # UI et composants métier
│   ├── src/lib/                     # API, Keycloak, billing, préférences
│   ├── e2e/                         # 5 specs Playwright
│   └── Dockerfile
├── backend/
│   ├── eureka-server/               # Découverte de services
│   ├── config-server/               # Configuration centralisée
│   ├── profil-ms/                   # Profils, analyses, alertes, facturation
│   │   └── src/main/resources/db/migration/  # Flyway V1–V3
│   ├── routine-ms/                  # Routines, conflits, progression
│   ├── gateway/                     # Spring Cloud Gateway + JWT
│   ├── bff-service/                 # Session HttpOnly + proxy
│   ├── keycloak/                    # SkinBeautyRealm-realm.json
│   └── monitoring/                  # Prometheus + 3 dashboards Grafana
├── ai-service/                      # FastAPI : chat, RAG, outils, vision
│   ├── app/                         # api, core, services, repositories, tools
│   ├── knowledge_base/              # corpus et jeu d'évaluation (50 cas)
│   └── tests/                       # 203 tests pytest
├── docs/                            # architecture, audits, rapports, captures
├── scripts/                         # utilitaires
├── .github/workflows/               # ci.yml, ci-cd.yml
├── docker-compose.yml               # 15 services + profil ai (17)
├── docker-compose.test-override.yml # variante E2E locale
├── .env.example                     # modèle de configuration sans secret
└── README.md                        # document unique et autonome
```

---

## Limites et perspectives

Le projet est **démontrable et défendable en l'état**, avec des limites assumées et documentées :

| Limite connue | Impact | Piste d'évolution |
|---|---|---|
| Vision `QUALITY_ONLY` (aucun diagnostic) | Pas de score de peau automatique | Valider un modèle dermatologique avant toute promesse médicale |
| Ollama / Chroma non validés en live | Métriques RAG `NEEDS_VALIDATION` | Exécuter `evaluate_rag.py --live` et mesurer P@5 / refus |
| Store du BFF en mémoire | Session non partagée entre instances | Migrer vers Redis avant scale horizontal |
| Stripe en sandbox par défaut | Paiement réel désactivé | Fournir les clés test/live et configurer le webhook |
| MinIO non provisionné par défaut | Stockage d'images désactivé | Créer le bucket privé et activer `AI_STORAGE_ENABLED` |
| E2E Playwright non exécutés ici | Parcours navigateur non prouvés localement | Exécuter `npm run test:e2e` en CI |
| Pas de TLS/HSTS dans le Compose local | Sécurité de transport locale | Placer la pile derrière un reverse proxy TLS en production |
| Google SSO et SMTP non configurés | Bouton/lien présents, IdP/emails absents | Configurer les IdP et le SMTP Keycloak |
| Conversations IA mono-instance | Pas de réplicas partageant SQLite | Migrer vers une base partagée + politique de rétention |

Les écarts par rapport au cahier des charges initial (Prisma/PostgreSQL/Vertex AI, par exemple) sont
tracés dans [`docs/CDC_TRACEABILITY.md`](docs/CDC_TRACEABILITY.md) et
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

### Décisions d'architecture et arbitrages

| Décision | Justification |
|---|---|
| Conserver Spring Boot + NestJS | Séparation claire entre profil transactionnel (JPA) et routine documentaire (Mongoose) ; démonstration de microservices hétérogènes |
| Ajouter FastAPI | Écosystème Python pour les LLM, embeddings et la vision ; typage Pydantic et tests HTTPX |
| Ollama local plutôt qu'un LLM cloud | Données de santé non envoyées à un tiers, coût nul en dev, reproductibilité hors ligne |
| Règles déterministes + LLM | Les conflits d'ingrédients ne sont jamais délégués au modèle ; le LLM explique seulement |
| MySQL + MongoDB | Conservation de l'existant ; cohérence inter-stores par événements et idempotence |
| PKCE + BFF | Évite le ROPC et les tokens dans `localStorage` ; cookies `HttpOnly` contre le XSS |

---

## Documentation et archive

Ce `README.md` est le **point d'entrée unique** et la documentation technique de référence. Les
rapports détaillés restent dans `docs/` comme archive de travail :

| Document | Contenu |
|---|---|
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Cartographie historique, flux, persistance, écarts |
| [`docs/API_DOCUMENTATION.md`](docs/API_DOCUMENTATION.md) | Inventaire détaillé des endpoints et restrictions |
| [`docs/AI_ARCHITECTURE.md`](docs/AI_ARCHITECTURE.md) | Architecture, routes, sécurité et limites du service IA |
| [`docs/SETUP_AND_DEPLOYMENT.md`](docs/SETUP_AND_DEPLOYMENT.md) | Commandes, ports, variables, durcissement |
| [`docs/TEST_AUDIT.md`](docs/TEST_AUDIT.md) | Résultats réels des 434 tests |
| [`docs/TEST_STRATEGY.md`](docs/TEST_STRATEGY.md) | Stratégie de test par composant |
| [`docs/SECURITY_AUDIT.md`](docs/SECURITY_AUDIT.md) | Audit de sécurité et écarts |
| [`docs/SECURITY_HARDENING.md`](docs/SECURITY_HARDENING.md) | Mesures de durcissement |
| [`docs/CDC_TRACEABILITY.md`](docs/CDC_TRACEABILITY.md) | Traçabilité des 95 exigences |
| [`docs/FINAL_VALIDATION_REPORT.md`](docs/FINAL_VALIDATION_REPORT.md) | Validation finale et état par module |
| [`docs/architecture/API_CONTRACTS.md`](docs/architecture/API_CONTRACTS.md) | Contrats HTTP et événements |
| [`docs/architecture/TARGET_ARCHITECTURE.md`](docs/architecture/TARGET_ARCHITECTURE.md) | Architecture cible et arbitrages |

Les documents historiques à la racine (`GUIDE_PROJET.md`, `ARCHITECTURE_COMPLETE.md`,
`AUDIT_COMPLET.md`, `AGENT_HANDOFF.md`) sont conservés comme archive de travail. En cas de
divergence, **le code et les rapports de `docs/` font foi**.

---

<div align="center">

**SkinBeauty** — projet de fin d'études d'ingénieur

*Conçu et développé avec une exigence de qualité production : architecture microservices,
sécurité OAuth 2.0 / PKCE, tests automatisés et observabilité.*

</div>

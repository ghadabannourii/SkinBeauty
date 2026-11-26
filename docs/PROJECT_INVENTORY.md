# PROJECT_INVENTORY — DeepSkyn / SkinBeauty

> Inventaire établi en Phase 1 sans modification applicative (branche `main`, commit `1f4272c`), puis consolidé le 2026-11-26 après implémentation. Les compteurs du §2 sont ceux de la Phase 1 ; les ajouts figurent dans `docs/IMPLEMENTATION_PLAN.md` et `docs/CDC_TRACEABILITY.md`.
> Sources : lecture du code, exécution réelle des tests et des builds, extraction texte du cahier des charges PDF fourni hors dépôt.
> Aucun secret n'est reproduit dans ce document.

## 1. Sources de vérité identifiées

| Rang | Source | Chemin / référence | Rôle |
|---|---|---|---|
| 1 | Cahier des charges officiel | `C:\Users\ghada\Desktop\4eme_TWIN\PROJECTS_TODO\Project 07 _DeepSkyn – AI-Powered Dermatological Companion.pdf` (3 pages de texte extractible) | Référence fonctionnelle |
| 2 | Documentation technique projet | `README.md`, `GUIDE_PROJET.md`, `AGENT_HANDOFF.md`, `ARCHITECTURE_COMPLETE.md`, `docs/architecture/*`, `docs/FINAL_IMPLEMENTATION_REPORT.md`, `docs/DEPLOYMENT_GUIDE.md` | Référence architecturale déclarée |
| 3 | Code source | `frontend/`, `backend/`, `ai-service/`, `docker-compose.yml` | Preuve de l'implémentation réelle |
| 4 | Tests | Suites exécutées (voir `docs/TEST_AUDIT.md`) | Preuve du comportement vérifié |

### 1.1 Contradiction majeure à arbitrer

Le cahier des charges impose une stack : **React/TypeScript/Tailwind + state manager, NestJS/TypeScript/Prisma, PostgreSQL, Google Vertex AI (Gemini), Cloud Storage, Konnect**.

Le dépôt implémente réellement : **React/TypeScript/Tailwind (TanStack Start), Keycloak, 4 microservices Spring Boot Java 17 (eureka/config/gateway/profil-ms), 1 microservice NestJS (routine-ms), 1 service FastAPI Python (Ollama-like local), SQLite pour les conversations IA, Docker Compose, GitHub Actions**. Il n'existe **ni Prisma, ni PostgreSQL, ni Vertex AI, ni Cloud Storage, ni intégration Konnect** dans le code.

Décision proposée (à valider explicitement) : **conserver l'architecture existante** et documenter la déviation technique, car la reconstruire en Prisma/PostgreSQL/Vertex/Konnect détruirait des fonctionnalités vérifiées et dépasserait le périmètre d'un audit correctif. Les exigences fonctionnelles du cahier restent, elles, applicables et sont tracées dans `docs/CDC_TRACEABILITY.md`.

## 2. Inventaire quantitatif (Phase 1, hors `node_modules`, `dist`, `target`, `coverage`, `.git`)

| Zone | Fichiers | Contenu principal |
|---|---:|---|
| `frontend/` | 118 | routes, composants, hooks, clients API, schémas Zod, tests Vitest/RTL |
| `backend/` | 173 | 4 services Spring Boot + routine-ms NestJS + realm Keycloak + configs |
| `ai-service/` | 146 | FastAPI, schémas Pydantic, repositories, services, outils, tests, scripts |
| `docs/` | 20 | audits, rapports de phase, architecture, évaluation IA |
| `.github/` | 2 | `ci.yml`, `ci-cd.yml` |

Racine : `docker-compose.yml`, `docker-compose.test-override.yml`, `README.md`, `GUIDE_PROJET.md`, `AGENT_HANDOFF.md`, `ARCHITECTURE_COMPLETE.md`, `AUDIT_COMPLET.md`.

## 3. Frontend

- Stack : React + TypeScript, TanStack Router/Start, Tailwind CSS, Vite 8, Vitest 5, ESLint.
- Routes présentes (`frontend/src/routes/`) : `index`, `auth`, `auth-callback`, `onboarding`, `dashboard`, `analysis`, `chat`, `routine`, `notifications`, `settings`, `subscription`, `__root`.
- Composants métier (`frontend/src/components/skin-beauty/`) : `ChatPanel`, `AiMarkdown`, `RequireAuth`, `AppShell`, `Navbar`, `GlowRing`, etc.
- Clients/utilitaires (`frontend/src/lib/`) : `api.ts`, `keycloak.ts` (PKCE + normalisation ROPC), `preferences.ts`, `routine-order.ts`, `routine-progress.ts`, `analysis-chart.ts`.
- Schémas : `frontend/src/schemas/onboarding.ts`.
- Tests courants : **12 fichiers Vitest, 63 tests exécutés avec succès** (51 en Phase 1, 55 avant l'ajout du billing/profil).
- Scripts disponibles : `dev`, `build`, `build:dev`, `preview`, `lint`, `format`, `test`, `test:watch`, `test:coverage`.

## 4. Backend

### 4.1 Services Spring Boot Java 17

| Service | Rôle observé |
|---|---|
| `backend/eureka-server` | Registry Eureka |
| `backend/config-server` | Configuration centralisée |
| `backend/gateway` | API Gateway Spring Cloud Gateway, JWT + allowlist d'issuers, route AI `order=0` |
| `backend/profil-ms` | Profil utilisateur, alertes, validations d'identité, abonnements/paiements sandbox |

Tests Maven courants : eureka 2, config 2, **profil-ms 51**, gateway 6 → **61 tests OK** (48 en Phase 1).

### 4.2 Service NestJS

- `backend/routine-ms` : génération/historique de routines, guard d'identité, événements RabbitMQ.
- Tests Jest exécutés : 6 suites, **53 tests OK**.
- Scripts : `build`, `start`, `start:dev`, `start:prod`, `lint`, `test`, `test:coverage`, `format`.

### 4.3 Identité et configuration

- `backend/keycloak/SkinBeautyRealm-realm.json` : realm, rôles, clients.
- `application.properties` par service : issuer allowlist, JWT, routes, Eureka, RabbitMQ, secret webhook billing fourni par l'environnement.
- Aucun fichier de migration Prisma/Knex/Liquibase identifié ; persistance principalement JPA/TypeORM et SQLite côté AI.

## 5. Service IA (`ai-service/`)

- API : FastAPI, routes sous `/api/v1/ai/**` dont `/health`, `/ready` et `/metrics`.
- Schémas Pydantic : `analysis`, `chat`, `common`, `conversation`, `health`, `knowledge`, `vision`.
- Sécurité : `app/core/security.py` (JWT, issuer allowlist, `sub`, fail-closed), `app/core/middleware.py`, `app/core/errors.py`.
- Providers : `ollama_client.py` (httpx, timeout 45 s, retries, circuit breaker), `vector_store.py` (mémoire par défaut, adaptateur Chroma optionnel désactivé), `retrieval_service.py`, `ingestion_service.py`, `rag_service.py`, `citation_service.py`.
- Conversation : `repositories/conversation_store.py` (SQLite WAL, `owner_sub`, cascade, index).
- Vision : `services/vision_service.py`, strictement `QUALITY_ONLY` ; lectures de fichiers bornées dans `api/v1/router.py`.
- Outils : `tools/registry.py`, `tools/ingredient_rules.py` (7 outils read-only).
- Tests courants : **179 pytest OK** (164 en Phase 1, + 4 limites d'upload, + 2 readiness et + 9 limitation de requêtes).
- Détail complet : voir `docs/AI_AUDIT.md`.

## 6. Données et persistance observées

| Donnée | Stockage réel | Preuve |
|---|---|---|
| Profil / routines / alertes | bases des services Spring/Nest (JPA/TypeORM) | code backend + tests |
| Abonnements / paiements / événements webhook | tables JPA `abonnements`, `paiements`, `payment_webhook_events` | `BillingService.java`, `BillingSecurityTests` (11) |
| Conversations IA | SQLite `conversations` / `messages`, clé `owner_sub` | `conversation_store.py`, tests IDOR/persistance |
| Knowledge base IA | fichiers `ai-service/knowledge_base/` + store mémoire/Chroma optionnel | `ingestion_service.py`, `vector_store.py` |
| Images | contrat `QUALITY_ONLY`, pas de stockage d'image de santé implémenté | `vision_service.py`, rapport Phase 12 |

## 7. Infrastructure

- `docker-compose.yml` : profils `ai`, volumes `ollama_data`/`chroma_data`, healthcheck IA, services backend/frontend. Validation `docker compose config --quiet` et `--profile ai config --quiet` : **OK** (avertissement `version` obsolète).
- `.env.example` présents : racine?, `ai-service/.env.example`, `frontend/.env.example`.
- Workflows : `.github/workflows/ci.yml` (6 jobs indépendants, audits bloquants, JDK 17, validation Compose profil AI) et `ci-cd.yml` (build + publication Docker conditionnée aux secrets).
- Aucun secret n'est stocké dans le dépôt ; les identifiants Docker sont lus depuis les secrets GitHub.

## 8. Ce qui est « généré » vs « à implémenter »

### Généré / déjà présent et vérifié par tests ou exécution

- Architecture microservices + gateway + JWT/issuer allowlist.
- PKCE/ROPC frontend, onboarding, profil, routines et historique de routines.
- Chat IA persistant par `sub`, RAG avec citations et abstention, garde-fous injection.
- Vision `QUALITY_ONLY` validée avec images réelles sous licence, uploads lus de manière bornée.
- Contrat RabbitMQ Java ↔ NestJS explicite, alertes paginées avec suivi de lecture, axe temporel réel des analyses.
- Facturation **sandbox** : catalogue serveur, checkout `PENDING`, webhook HMAC signé/idempotent, entitlement serveur, annulation conservant l'accès.
- `/ready` IA distinct du `/health` informatif.
- CI : lint/typecheck/tests/build/audit Docker + publication sécurisée conditionnelle.
- Documentation de phases 9–12 et rapports d'audit antérieurs (statuts historiques remplacés par les documents canoniques).

### Absent ou non prouvé (à implémenter ou à valider)

- Stack imposée par le CDC : Prisma, PostgreSQL, Vertex AI/Gemini, Cloud Storage, Konnect.
- Google OAuth (UC-02), récupération de mot de passe (UC-05), vérification email (UC-06) : non prouvés dans le code inspecté.
- Analyse cutanée sémantique, score santé, âge peau, détection de pathologies : volontairement absents (pas de modèle validé) — ne pas simuler.
- Fournisseur de paiement réel : backend sandbox prouvé et UI `/subscription` branchée, mais aucun provider externe configuré (`NEEDS_VALIDATION`).
- Administration complète (UC-62..72), RAG complet ≥ 50 cas (UC-73..79), rappels de routine (module 17), audit logs/correlation IDs/métriques complètes (module 18) : voir matrice de traçabilité.
- gold set RAG de 8 cas seulement ; Ollama non exécuté réellement ; Chroma désactivé.
- Secrets d'exécution, TLS/HSTS, rate limiting distribué et quotas IA par plan : risques P0/P1 détaillés dans `docs/SECURITY_AUDIT.md`.

## 9. Méthode de vérification utilisée

- Lecture du PDF via `pdftotext -layout` (le modèle ne lit pas directement les PDF).
- `git status`, `git log`, inventaire `Get-ChildItem`.
- Exécution réelle : frontend `npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run build` ; routine-ms `npm test`, `npm run build`, `npm run lint` ; 4 services Maven `mvn -B test` ; ai-service `python -m pytest -q` ; `docker compose config --quiet` (profil par défaut et `ai`).
- **Total courant : 356 tests exécutés, 0 échec** (`docs/TEST_AUDIT.md`).
- Les fichiers générés par les builds (`dist/`, `target/`, `__pycache__`) ne sont pas considérés comme des preuves fonctionnelles. `frontend/src/routeTree.gen.ts` est généré par TanStack : la version versionnée reflète le build courant (elle inclut `/subscription`) mais n'est pas une preuve de test.

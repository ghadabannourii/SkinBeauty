# Rapport de tests final — SkinBeauty / DeepSkyn

> **Date** : 2026-11-20 · **Dernière exécution** : 00:35 UTC (run GitHub Actions `44638826563`)
> **Règle appliquée** : seules les commandes réellement exécutées sont reportées. Aucun test n'a été ignoré, désactivé ou falsifié. Aucun `contextLoads()` vide ne subsiste. Aucun `continue-on-error` n'est utilisé pour masquer un échec.

---

## 1. Synthèse globale

| Couche | Commande | Résultat | Tests |
|---|---|---|---|
| `profil-ms` (Spring Boot) | `mvn test -B -q` | ✅ exit 0 | **28** |
| `gateway` | `mvn test -B -q` | ✅ exit 0 | **4** |
| `eureka-server` | `mvn test -B -q` | ✅ exit 0 | **2** |
| `config-server` | `mvn test -B -q` | ✅ exit 0 | **2** |
| `routine-ms` (NestJS) | `npm test` | ✅ 6 suites / 6 | **49** |
| Frontend (Vitest/RTL) | `npm run test:coverage` | ✅ 3 fichiers / 3 | **11** |
| `ai-service` (Pytest/HTTPX) | `python -m pytest -q` | ✅ exit 0 | **151** |
| **TOTAL** | — | **0 échec, 0 erreur, 0 skip** | **247** |

Environnement : Windows 11, JDK Temurin 21.0.13, Maven 3.9.11, Node 24.13.1 / npm 11.8.0 en local (CI : Node 24 pour le frontend, Node 20 pour NestJS/security), Python 3.14.5 local (CI cible 3.11), Docker Compose v5.4.0.

**Audits de dépendances réels (2026-11-20)** : `npm audit --audit-level=high` → **0 vulnérabilité** dans `frontend/` et `backend/routine-ms/` ; `pip-audit -r ai-service/requirements.txt --strict` → **0 vulnérabilité**.

---

## 2. Détail par couche

### 2.1 Java — Spring Boot

| Service | Fichiers de tests | Tests | Ce qui est réellement vérifié |
|---|---|---|---|
| `profil-ms` | `ProfilMsApplicationTests` (5), `IdentitySecurityTests` (13), `RabbitMQReliabilityTests` (5), `AlertReadAndPaginationTests` (5) | 28 | Binding RabbitMQ, mapping entité, identité `sub`, JIT non destructif, IDOR, admin non prioritaire, enveloppe/idempotence/DLQ, filtres et pagination des alertes |
| `gateway` | `GatewayApplicationTests` (4) | 4 | Prédicat `/api/v1/**`, convertisseur de rôles, configuration JWT — ancien `contextLoads()` supprimé |
| `eureka-server` | `EurekaServerApplicationTests` (2) | 2 | `register-with-eureka=false`, `fetch-registry=false`, `enable-self-preservation=false` |
| `config-server` | `ConfigServerApplicationTests` (2) | 2 | Mode natif et profil de configuration |

Les rapports Surefire (`target/surefire-reports/*.txt`) confirment `Failures: 0, Errors: 0` pour les 4 services.

### 2.2 NestJS — `routine-ms`

`npm run build` ✅ · `npm run lint` ✅ (0 erreur) · `npm test` ✅ **6 suites, 49 tests**.

La montée vers NestJS 11 (resté CommonJS) et `@golevelup/nestjs-rabbitmq@7` a supprimé `eureka-js-client` (chaîne `request` non maintenue) au profit d'un client Eureka natif `fetch`, couvert par 5 tests dédiés. `RabbitMQModule.forRootAsync` a été remplacé par `forRoot(getRabbitMQConfig())` : cette configuration est synchrone et lit déjà `process.env`.

| Suite | Tests | Couverture fonctionnelle |
|---|---|---|
| `auth/guards.spec.ts` | 8 | `CurrentUserGuard` (401), `OwnershipGuard` (403), `@Public`, ordre des guards |
| `auth/identity.service.spec.ts` | 6 | Résolution via `GET /api/v1/me/profile`, propagation Bearer, erreurs |
| `auth/ownership.integration.spec.ts` | 14 | Supertest HTTP : 401/403/200 sur routes privées, admin, **historique, progress, summary** |
| `messaging/event-envelope.spec.ts` | 2 | UUID v4 unique, type/version/horodatage/corrélation |
| `config/eureka.config.spec.ts` | 5 | `SERVICE_HOST`/`SERVICE_IP`, payload d'inscription, heartbeat PUT, ré-enregistrement sur 404, erreurs réseau non propagées |
| `routines/routine-history.service.spec.ts` | 14 | Archivage, `generatedAt` invariant, pagination bornée, validation calendaire, anti-IDOR `routineId`, `completed` recalculé, série |

Le log `[IdentityService] Réponse /me/profile invalide` affiché pendant les tests est **attendu** : il provient du cas de test qui vérifie le rejet d'une réponse d'identité incomplète.

### 2.3 Frontend — Vitest / Testing Library

`npx tsc --noEmit -p tsconfig.json` ✅ · `npm run lint` ✅ **0 erreur** (10 avertissements `react-refresh/only-export-components`, majoritairement préexistants dans `src/components/ui/*`) · `npm run test:coverage` ✅ **11 tests** · `npm run build` ✅ (SSR TanStack Start : `dist/client`, `dist/server`). Montées appliquées : TanStack Start correctif, `zod@4`, `vitest@5`, `@vitest/coverage-v8@5`.

| Fichier | Tests | Couverture |
|---|---|---|
| `RequireAuth.test.tsx` | 4 | 96 % statements — visiteur non connecté, login requis, onboarding, utilisateur connecté |
| `use-auth.test.tsx` | 2 | 68,75 % — dérivation depuis `/me/profile`, `needsOnboarding` |
| `api.test.ts` | 5 | 50,84 % — gestion 204/erreurs, en-têtes |

**Couverture globale (v8 sous Vitest 5, honnête)** : 43,42 % statements · 34,37 % branches · 29,68 % functions · 45,28 % lines. La baisse apparente par rapport aux 55,18 % de Vitest 3 vient du changement de calcul de couverture de la version majeure (76/175 instructions vs l'ancien dénominateur), pas d'une suppression de test : les 11 tests restent verts.

- `keycloak.ts` : **0 %** car entièrement mocké dans les tests — chiffre réel, non masqué.
- Cible 80 % du cahier : **non atteinte**, revendiquée comme telle.
- `frontend/coverage/` est ignoré par Git (`.gitignore` mis à jour).

**Correctif pendant la vérification finale** : une erreur Prettier dans `RequireAuth.test.tsx:59` (signature `toHaveAttribute` sur plusieurs lignes) a été corrigée ; lint repassé de 1 erreur à 0.

### 2.4 AI — Pytest / HTTPX

`cd ai-service && python -m pytest -q` → **151 passed in 1.11s**, 0 failed, 0 skipped.

| Module | Tests | Domaine |
|---|---|---|
| `test_auth.py` | 10 | JWT, échec fermé, admin vs user |
| `test_config.py` | 12 | Configuration, validations, refus prod sans auth |
| `test_health_metrics.py` | 8 | Health, dégradé, métriques sans PII, correlation-ID |
| `test_conversations_idor.py` | 10 | Isolation par `sub` |
| `test_chat.py` | 12 | Chat, citations, 503 sans LLM, outils |
| `test_safety.py` | 21 | Diagnostic/prescription FR·EN·AR, red flags, filtre |
| `test_prompt_injection.py` | 7 | Injection FR/EN/AR, RAG, outils, fuite de prompt |
| `test_tools.py` | 17 | 7 outils read-only, schema, audit |
| `test_rag.py` | 28 | Ingestion, chunking, retrieval, citations |
| `test_vision.py` | 12 | Qualité d'image, consentement, pas de diagnostic |
| `test_explain_and_scripts.py` | 14 | Explication, scripts CLI, régression d'import |

Aucun service externe requis. Détail et métriques : `docs/AI_EVALUATION_REPORT.md`.

### 2.5 Docker / CI

| Commande | Résultat |
|---|---|
| `docker compose -f docker-compose.yml config --quiet` | ✅ (avertissement préexistant : clé `version` obsolète) |
| `docker compose -f docker-compose.yml config --services` | ✅ 12 services inchangés par défaut |
| `docker compose -f docker-compose.yml --profile ai config --services` | ✅ 14 services (ajoute `ollama`, `ai-service`) |
| `docker build -t skinbeauty/ai-service:verify ./ai-service` | ✅ image construite, sortie 0 |
| `python -c "import yaml; yaml.safe_load(open('.github/workflows/ci.yml'))"` | ✅ 6 définitions de jobs (9 exécutions avec la matrice Java ×4) : frontend, java, nestjs, ai, docker, security |
| `git diff --check` | ✅ 0 erreur de whitespace |

### 2.6 Exécution GitHub Actions réelle (2026-11-19)

Run [`44638826563`](https://github.com/ghadabannourii/mini_projet/actions/runs/44638826563) sur `backend+fastAPI` (commit `5578e6d`), workflow **SkinBeauty CI**, déclenché par `push` — **conclusion finale : `success`**, 9 jobs sur 9 verts :

| Job | Résultat |
|---|---|
| AI service (Pytest) | ✅ success — 151 tests |
| Java ×4 (profil-ms, gateway, eureka-server, config-server) | ✅ success — 36 tests |
| NestJS routine-ms (build, lint, Jest) | ✅ success — 49 tests |
| Frontend (typecheck, lint, Vitest, build SSR) | ✅ success — 11 tests |
| Docker (compose config + builds) | ✅ success |
| **Security (dependency audit)** | ✅ **success** — `npm audit` frontend/routine-ms et `pip-audit` IA : 0 vulnérabilité |

**Historique honnête du run** : le premier essai a échoué uniquement sur `Java (gateway)` (`Could not find artifact ... in central` pour 7 artefacts pourtant disponibles en HTTP 200 — incident de résolution Maven Central transitoire après restauration du cache). Un `rerun-failed-jobs` a été demandé via l'API GitHub ; le job est passé au 2ᵉ essai et la conclusion globale est devenue `success`. **Aucun test n'a été désactivé ni masqué**, aucun `continue-on-error` n'a été ajouté.

Les runs précédents (`44626474275`, `44627164184`) étaient rouges sur le seul job `Security` (29 vulnérabilités npm dont 8 critiques). La remédiation réelle a consisté à : mettre à jour TanStack/`zod@4`/`vitest@5` côté frontend ; remplacer `eureka-js-client` par un client natif `fetch`, migrer routine-ms vers NestJS 11 + `@golevelup/nestjs-rabbitmq@7` avec un override ciblé de `glob@14` ; porter `pytest@9.0.3` / `pytest-asyncio@1.5.0` côté IA. Le job `Security` n'a jamais été assoupli.

---

## 3. Tests NON exécutés (lacunes assumées)

| Type | État | Impact |
|---|---|---|
| Playwright E2E (login, logout, 401/403, onboarding, DnD) | **0 test** | Les parcours navigateur réels avec Keycloak ne sont pas validés |
| Testcontainers (MySQL/MongoDB/RabbitMQ réels) | **0 test** | Les repositories sont testés avec mocks, pas contre de vraies bases |
| Intégration Ollama / ChromaDB serveur | **0 appel réel** | Timeout, qualité des réponses et persistance non mesurés |
| GitHub Actions — job `Security` | ✅ **vert** (0 vulnérabilité) | Les audits couvrent les versions épinglées ; un scan de secrets/DAST reste hors périmètre |
| Jeu doré RAG ≥ 50 cas | **8 cas seulement** | Cibles P@5 ≥ 0,80 / refus ≥ 0,90 non validées |
| Scan de secrets / DAST / charge | **0** | Surface d'attaque dynamique non évaluée |

Ces absences sont des **risques résiduels explicites**, pas des réussites déguisées.

---

## 4. Regression checks (phases précédentes)

| Contrôle | Constat |
|---|---|
| 5 tests JUnit initiaux de `profil-ms` | ✅ toujours verts au sein des 28 |
| 3 `contextLoads()` vides (gateway/eureka/config) | ✅ remplacés par 8 tests réels |
| 23 tests `routine-ms` initiaux | ✅ toujours verts au sein des 49 |
| 11 tests Vitest frontend | ✅ verts après retraits des sélecteurs cross-user et correctif Prettier |
| Correctifs protégés préexistants (`RabbitMQConfig.java`, `AnalyseCutanee.java`, `eureka.config.ts`) | ✅ présents, non écrasés |
| Pile Docker historique (12 services) | ✅ inchangée par l'ajout du profil `ai` |
| Matrice des exigences | ✅ 11 + 23 + 3 + 9 + 0 = 46 lignes |

---

## 5. Conclusion

**247 tests automatisés passent, 0 échec** (36 Java + 49 NestJS + 11 Vitest + 151 Pytest), et la CI GitHub [`44638826563`](https://github.com/ghadabannourii/mini_projet/actions/runs/44638826563) est **verte sur 9 jobs / 9** avec 0 vulnérabilité de dépendance connue. La couverture est réelle mais inégale : excellente sur les contrôles de sécurité (identité, ownership, garde-fous IA), partielle sur le frontend (43,42 % de statements sous Vitest 5), absente sur E2E et intégration. Aucun résultat n'a été obtenu en désactivant un test ou en masquant une erreur. Le seuil de qualité atteint autorise une **démonstration PFE** ; il ne constitue pas une certification production.

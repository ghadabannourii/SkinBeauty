# Rapport de tests final — SkinBeauty / DeepSkyn

> **Date** : 2026-11-20 · **Dernière exécution historique** : 00:35 UTC (run GitHub Actions `44638826563`)
> **Mise à jour 2026-11-26** : les sections 1–5 décrivent l'état historique au 2026-11-20 (le chiffre 151 y est celui de l'époque, pas le total courant). Les phases 9–12 puis une première consolidation ont porté la régression à **339 tests exécutés, 0 échec** (détail §§6–8) ; ce rapport reste un instantané historique. La synthèse courante rejouée est **356 tests, 0 échec** dans `docs/TEST_AUDIT.md` et `docs/TEST_STRATEGY.md`. Pour les statuts actuels, voir aussi `docs/CDC_TRACEABILITY.md`.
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
| `test_vision.py` | 16 | Qualité d'image, consentement, question non interprétée, pas de diagnostic |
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

---

## 6. Régressions des phases 9 et 10 (2026-11-26)

| Couche | Commande | Résultat | Tests |
|---|---|---|---|
| `profil-ms` | `mvn -q test` | ✅ exit 0 | **38** |
| `gateway` | `mvn -q test` | ✅ exit 0 | **6** |
| `routine-ms` | `npm test -- --runInBand` + `npm run build` | ✅ 6 suites / 6, build OK | **53** |
| Frontend | `npm test -- --run`, `npx tsc --noEmit`, `npm run lint`, `npm run build` | ✅ 41/41, tsc 0 erreur, lint 0 erreur / 6 avertissements préexistants, build OK | **41** |
| `ai-service` | `python -m pytest -q` | ✅ exit 0 | **160** |
| **TOTAL exécuté en phase 10** | — | **0 échec** | **298** |

`eureka-server` et `config-server` (2 tests chacun) n'ont pas été relancés lors de la phase 10 ; leurs derniers résultats verts restent ceux de la section 2.1. La somme 298 ne les inclut donc pas.

### Régressions de la phase 11 (2026-11-26)

| Couche | Commande | Résultat | Tests |
|---|---|---|---|
| `profil-ms` | `mvn -q test` | ✅ exit 0 | **38** |
| `gateway` | `mvn -q test` | ✅ exit 0 | **6** |
| `routine-ms` | `npm test -- --runInBand` + `npm run build` | ✅ 6 suites / 6, build OK | **53** |
| Frontend | `npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run build` | ✅ 49/49 (10 fichiers), tsc 0 erreur, lint 0 erreur / 6 avertissements préexistants, build OK | **49** |
| `ai-service` | `python -m pytest -q` | ✅ 164 passed | **164** |
| Sécurité dépendances | `npm audit --audit-level=high` (frontend) | ✅ 0 vulnérabilité | — |
| **TOTAL exécuté en phase 11** | — | **0 échec** | **310** |

`eureka-server` et `config-server` ne sont toujours pas relancés ; la somme 310 ne les inclut pas. Les 12 tests supplémentaires sont : 4 Pytest (`test_vision.py`), 2 Vitest (`api.test.ts`), 3 Vitest (`AiMarkdown.test.tsx`) et 3 Vitest (`ChatPanel.test.tsx`).

### Régressions de la phase 12 (2026-11-26)

| Couche | Commande | Résultat | Tests |
|---|---|---|---|
| `profil-ms` | `mvn -q test` | ✅ exit 0 | **38** |
| `gateway` | `mvn -q test` | ✅ exit 0 | **6** |
| `routine-ms` | `npm test -- --runInBand` | ✅ 6 suites / 6 | **53** |
| Frontend | `npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run build` | ✅ 51/51 (10 fichiers), tsc 0 erreur, lint 0 erreur / 6 avertissements préexistants, build OK | **51** |
| `ai-service` | `python -m pytest -q` | ✅ 164 passed | **164** |
| Sécurité dépendances | `npm audit --audit-level=high` (frontend) | ✅ 0 vulnérabilité | — |
| CI lockfile | `npx npm@10.8.2 ci --dry-run` et `npm ci --dry-run` (frontend) | ✅ exit 0 avec npm 10 et npm 11 | — |
| CI workflows | `yaml.safe_load` sur `.github/workflows/*.yml` | ✅ 2 fichiers valides | — |
| **TOTAL exécuté en phase 12** | — | **0 échec** | **312** |

Les 2 tests Vitest supplémentaires sont dans `pkce.test.ts` (`normalizeRopcUsername`) et corrigent la troncature de l'email en mode ROPC démonstration. Détail des preuves live (images Wikimedia, probe Gateway, navigateur, logs, SQLite) : `docs/implementation/PHASE_12_REPORT.md`.

### Preuves live complémentaires

| Contrôle | Résultat |
|---|---|
| `sb_verify_phase2.py` (pile live, MongoDB) | ✅ `ORDER_PERSISTED [1,2,3,4]`, `PROGRESS_PERSISTED [1]`, `RESULT OK` |
| `sb_issuer_probe.py` (deux issuers Keycloak) | ✅ `401` → `200` sur profil-ms, routine-ms et Gateway |
| Parcours PKCE navigateur + MySQL | ✅ compte créé, `POST /me/profile` 201, ligne id 15 |
| `sb_phase10_probe.py phase1` (Gateway + JWT réel) | ✅ `401` sans token, `201`, chat `REFUSAL`, messages `['user','assistant']`, archive |
| `docker compose restart ai-service` puis `phase2` | ✅ conversations/messages/archives relus, `DELETE 204`, `GET 404`, `RESULT OK` |
| Proxy Vite `/api/v1/ai/**` → Gateway | ✅ `200` avec Bearer JWT |
| Parcours navigateur `/chat` | ✅ conversation backend, refus de sécurité affiché, suppression via l'UI |
| `git diff --check` | ✅ 0 erreur |

Les lacunes de la section 3 restent ouvertes : aucun Playwright, aucun Testcontainers, aucun appel Ollama/Chroma réel, jeu doré RAG de 8 cas. Le chatbot vérifié en navigateur exerce uniquement le chemin de **refus de sécurité** backend ; aucune réponse générée par un modèle n'est revendiquée. La phase 11 ajoute le parcours vision `QUALITY_ONLY` avec question non interprétée, couvert par Vitest/RTL et par les tests Pytest, sans appel Groq ni diagnostic. Détails : `docs/implementation/PHASE_9_REPORT.md`, `docs/implementation/PHASE_10_REPORT.md` et `docs/implementation/PHASE_11_REPORT.md`.

---

## 8. Consolidation finale (2026-11-26)

| Couche | Commande | Résultat | Tests |
|---|---|---|---|
| `profil-ms` | `mvn -B test` | ✅ 0 échec | **51** |
| `gateway` | `mvn -B test` | ✅ 0 échec | **6** |
| `eureka-server` | `mvn -B test` | ✅ 0 échec | **2** |
| `config-server` | `mvn -B test` | ✅ 0 échec | **2** |
| `routine-ms` | `npm test` | ✅ 6 suites | **53** |
| Frontend | `npm test` | ✅ 11 fichiers | **55** |
| Frontend typage/lint/build | `npx tsc --noEmit`, `npm run lint`, `npm run build` | ✅ 0 erreur, 6 avertissements préexistants, build client + SSR OK | — |
| `ai-service` | `python -m pytest -q` | ✅ 0 échec | **170** |
| Compose | `docker compose config --quiet` et `--profile ai config --quiet` | ✅ OK | — |
| **TOTAL de cette consolidation (historique)** | — | **0 échec** | **339** |

Les ajouts depuis la phase 12 sont : 13 tests `profil-ms` (11 billing + 2 contrat RabbitMQ), 4 tests frontend (2 API alertes + 2 graphique), 1 fichier Vitest (`analysis-chart.test.ts`) et 6 tests Pytest (4 limites d'upload + 2 readiness). Le rapport détaillé et les statuts associés sont dans `docs/TEST_AUDIT.md` et `docs/CDC_TRACEABILITY.md`.

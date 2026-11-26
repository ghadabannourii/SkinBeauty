# Stratégie de tests — SkinBeauty

> Synthèse de la suite **réellement exécutée dans l'arbre courant** : **356 tests, 0 échec** (frontend 63, Java 61, routine-ms 53, ai-service 179). Les chiffres historiques et les périmètres audités sont détaillés dans `docs/TEST_AUDIT.md`, `docs/AI_EVALUATION_REPORT.md` et `docs/TEST_REPORT.md` ; ce document ne les duplique pas. Aucun secret ni mot de passe de démonstration n'est reproduit.

## 1. Pyramide présente et commandes exactes

| Couche | Commande exacte | Résultat exécuté | Nature |
|---|---|---|---|
| Frontend | `cd frontend && npm test` (`vitest run --config vitest.config.ts`, `frontend/package.json:13`) | **63** tests | Vitest + Testing Library / jsdom, composants, hooks, client API. |
| Java — eureka-server | `cd backend/eureka-server && mvn -B test` | **2** | JUnit 5 / Surefire. |
| Java — config-server | `cd backend/config-server && mvn -B test` | **2** | JUnit 5 / Surefire. |
| Java — profil-ms | `cd backend/profil-ms && mvn -B test` | **51** | JUnit 5 : identité, facturation, alertes, issuers, RabbitMQ. |
| Java — gateway | `cd backend/gateway && mvn -B test` | **6** | JUnit 5 : prédicat `/api/v1/**`, rôles, configuration JWT. |
| routine-ms | `cd backend/routine-ms && npm test` (`jest --runInBand --config jest.config.js`, `backend/routine-ms/package.json:16`) | **53** | Jest + Supertest : ownership, historique, guards, enveloppe d'événements. |
| ai-service | `cd ai-service && python -m pytest -q` | **179 passed** | Pytest + HTTPX ASGI, entièrement hors ligne. |
| **Total** | — | **356** | `63 + (2 + 2 + 51 + 6) + 53 + 179`. |

Vérifications complémentaires documentées dans `docs/TEST_AUDIT.md:9-22` : typage, lint et build frontend ; build et lint routine-ms ; validation Compose ; elles ne sont pas des tests unitaires supplémentaires. La CI est définie dans `.github/workflows/ci.yml:28-165` (jobs frontend, java ×4, nestjs, ai, docker, security) ; aucun résultat de run live récent n'est revendiqué ici.

| Vérification | Commande de référence |
|---|---|
| Typage frontend | `cd frontend && npx tsc --noEmit -p tsconfig.json` |
| Lint frontend | `cd frontend && npm run lint` |
| Build frontend | `cd frontend && npm run build` |
| Build / lint routine-ms | `cd backend/routine-ms && npm run build` / `npm run lint` |
| Compose | `docker compose -f docker-compose.yml config --quiet` et `docker compose -f docker-compose.yml --profile ai config --quiet` |

Ces commandes sont des garde-fous de compilation/configuration ; seul le tableau §1 constitue le total de 356 tests exécutés.

## 2. Suite ai-service : répartition réelle

Configuration : `ai-service/pytest.ini:1-7` (`testpaths = tests`, `asyncio_mode = auto`, `addopts = -ra`) ; versions épinglées `pytest==9.0.3` et `pytest-asyncio==1.5.0` (`ai-service/requirements.txt:11-12`). Commande unique : `cd ai-service && python -m pytest -q`.

| Fichier | Tests | Domaine |
|---|---:|---|
| `tests/test_auth.py` | 14 | JWT, échec fermé, rôles, JWKS sans réseau. |
| `tests/test_chat.py` | 12 | Chat, citations, refus, 503 sans LLM, outils. |
| `tests/test_config.py` | 12 | Valeurs par défaut, validations, refus de configuration en production. |
| `tests/test_conversation_persistence.py` | 5 | SQLite, WAL, cascade, relecture. |
| `tests/test_conversations_idor.py` | 10 | Isolation par `sub`, 403 sans fuite de contenu, pagination. |
| `tests/test_explain_and_scripts.py` | 14 | `/analysis/explain`, scripts CLI, régression d'import. |
| `tests/test_health_metrics.py` | 8 | `UP`/`DEGRADED`, `?strict=true`, métriques sans PII, corrélation. |
| `tests/test_prompt_injection.py` | 7 | Injection FR/EN/AR, RAG, outils, fuite du prompt système. |
| `tests/test_rag.py` | 28 | Ingestion, SHA-256, extensions, chunking, retrieval, citations. |
| `tests/test_rate_limit.py` | 9 | 429 et enveloppe, isolation par `sub`, buckets indépendants, expiration, désactivation, configuration invalide, refus production. |
| `tests/test_readiness.py` | 2 | `/ready` = `health(strict=True)`. |
| `tests/test_safety.py` | 21 | Diagnostic/prescription FR·EN·AR, signaux d'alerte, filtre de sortie. |
| `tests/test_tools.py` | 17 | 7 outils read-only, JSON Schema, allowlist, audit sans PII. |
| `tests/test_upload_limits.py` | 4 | Lecture bornée des fichiers (`limite + 1` octets). |
| `tests/test_vision.py` | 16 | `QUALITY_ONLY`, consentement, 1–5 images, EXIF, question non interprétée. |
| **Total** | **179** | — |

Les tests paramétrés sont comptés par cas Pytest collectés. Le détail des scripts et des métriques RAG est dans `docs/AI_EVALUATION_REPORT.md`.

## 3. Règles d'isolation et de mock

- `ai-service/tests/conftest.py:29-45` : fixture `autouse=True` `reset_state` qui nettoie `dependency_overrides`, vector store, SQLite `:memory:`, client Ollama, registre d'outils, limiteur, métriques, journal d'audit, jobs d'ingestion et fetcher JWKS. Aucun état ne fuit d'un cas à l'autre.
- `settings` : `OLLAMA_ENABLED=false`, `AI_AUTH_ENABLED=false`, `AI_ENVIRONMENT=test` (`:48-56`) ; `auth_settings` utilise un jeton HS256 signé **en mémoire de test uniquement** (`:59-71`) — la production exige RS256/JWKS. Aucune valeur de secret n'est à reporter dans un test ou un document.
- `make_client` construit un `httpx.AsyncClient` sur `httpx.ASGITransport(app=app)` : aucun serveur HTTP n'est démarré (`:74-113`). `token_factory` émet des jetons locaux ; `dev_client` couvre le mode dev ; `mock_llm` remplace tout appel Ollama par une sortie déterministe (`:122-160`) ; `seeded_store` ingère un corpus minimal pour que le retrieval récupère réellement un chunk (`:163-184`).
- Aucun test n'exige Ollama, Keycloak, Chroma, SMTP, RabbitMQ ou HTTP externe. Les monkeypatches couvrent notamment OpenCV, les informations JPEG, `time.monotonic`, les fetchers JWKS et les sorties LLM non sûres.
- Les tests de limitation utilisent `reset_rate_limiter()` et le temps monkeypatché pour prouver l'expiration de fenêtre, l'isolation par `sub`, l'indépendance des buckets `chat`/`vision`, la désactivation par quota zéro et le refus de quota zéro en production (`ai-service/app/core/rate_limit.py:27-76`).
- Java mock RabbitMQ/Eureka ; routine-ms utilise Supertest sans dépendances externes. Voir `docs/TEST_AUDIT.md:83-88`.

Règle transversale : la fixture `autouse` s'applique à **tous** les tests AI, y compris ceux qui n'utilisent pas explicitement `make_client`. Un test qui introduit un singleton doit être accompagné de son remise à zéro ; un test qui exige un service externe doit rester hors de cette suite et être marqué `NEEDS_VALIDATION` dans la documentation.

## 4. Ce que couvre chaque couche

- **Frontend** : rendu Markdown sécurisé, panneau de chat, PKCE/ROPC, normalisation du nom d'utilisateur, client API (profil, billing, admin), page `/subscription`, axe temporel des analyses, tri/progression des routines, onboarding. Non couvert : parcours navigateur complet, quotas Premium, rendu des listings admin, navigation clavier, responsive (`docs/TEST_AUDIT.md`).
- **Java** : isolation d'identité, entitlement de facturation sandbox, alertes et pagination, allowlist d'issuers, contrat et fiabilité RabbitMQ, configuration gateway (`docs/TEST_AUDIT.md:46-48`).
- **routine-ms** : 6 suites — historique, ownership HTTP, guards, identité, Eureka, enveloppe d'événements (`docs/TEST_AUDIT.md:42-44`).
- **ai-service** : couches config/sécurité/erreurs, santé et readiness, conversations et IDOR, chat/sûreté/injection, RAG et citations, outils, vision et limites de téléversement, explications et scripts, limitation de requêtes. Les refus de sécurité et la dégradation sans LLM sont vérifiés, pas une qualité clinique.

## 5. Ajouter un test

1. **AI** : créer `ai-service/tests/test_<domaine>.py` (motif `test_*.py` de `pytest.ini`) ; réutiliser `make_client`, `settings`/`auth_settings`, `token_factory`, `mock_llm` et `seeded_store` plutôt que d'introduire un serveur ou un réseau.
2. Vérifier que la fixture `reset_state` couvre tout nouvel état global ; dans le cas contraire, ajouter le nettoyage dans `tests/conftest.py`. Ne jamais écrire de secret ni de donnée de santé dans un fixture.
3. Pour un nouveau quota, étendre les cas de `test_rate_limit.py` avec le temps monkeypatché, puis vérifier le câblage `dependencies=[Depends(...)]` dans `app/api/v1/router.py` et la validation de production dans `app/core/config.py`.
4. Pour le frontend, Java ou routine-ms, suivre les motifs existants des suites citées en §1 ; mocker tout provider externe.
5. Exécuter la commande exacte du §1 **dans le répertoire du composant** et enregistrer le résultat observé dans `docs/TEST_AUDIT.md`. Ne pas modifier les comptes historiques de `docs/TEST_REPORT.md`.

## 6. Non couvert / risques résiduels

| Lacune | État |
|---|---|
| Ollama réel (modèles téléchargés, timeouts, qualité de génération) | `NEEDS_VALIDATION` : aucun appel live validé dans ces suites. |
| ChromaDB serveur / persistance vectorielle | Non exécuté ; `CHROMA_ENABLED=false` par défaut et paquet absent. |
| Webhook de paiement provider réel | Sandbox vérifié ; aucun provider externe configuré. |
| Exécution GitHub Actions live | Workflow présent mais run courant non revendiqué : `NEEDS_VALIDATION`. |
| Jeu golden RAG ≥ 50 cas | Absent : 8 cas seulement ; cibles provisoires non validées (`docs/AI_EVALUATION_REPORT.md`). |
| E2E navigateur (Playwright) | Aucune suite ; parcours UI→API→persistance non prouvés de bout en bout. |
| Testcontainers (MySQL/MongoDB/RabbitMQ réels), DAST, scan de secrets, charge | 0 test ; voir `docs/TEST_REPORT.md:126-137` pour l'historique de ces risques. |

Ces absences limitent ce que les chiffres verts autorisent à revendiquer :

- Les 179 tests AI prouvent des contrats, des refus et des chemins dégradés, pas la qualité d'une génération réelle.
- Le contrat `QUALITY_ONLY` est vérifié côté backend ; aucune suite ne valide un modèle de vision, sa fiche ou ses métriques par sous-groupe.
- Les quotas sont testés en processus unique ; un déploiement à plusieurs réplicas n'a ni état partagé ni test de concurrence distribuée.
- L'absence de parcours E2E signifie que l'intégration navigateur → Gateway → AI n'est pas couverte par une suite reproductible, même si des preuves live historiques existent dans `docs/TEST_REPORT.md:204-217`.
- Les cibles RAG provisoires (jeu de 8 cas) ne doivent pas être présentées comme atteintes ; protocole et réserves : `docs/AI_EVALUATION_REPORT.md`.

## 7. Comptes documentés à ne pas traiter comme courants

Ces chiffres sont des jalons historiques, pas le résultat de l'arbre courant (§1).

| Chiffre | Où il apparaît | Statut |
|---:|---|---|
| **151** | `docs/TEST_REPORT.md:19,78,157` ; `docs/AI_EVALUATION_REPORT.md:13,38` | Phase initiale, avant les ajouts de conversations, readiness et limites de lecture. |
| **155** | Absent de `docs/TEST_REPORT.md` ; `docs/FINAL_IMPLEMENTATION_REPORT.md:189`, `docs/implementation/PHASE_9_REPORT.md:117`, `docs/implementation/PHASE_10_REPORT.md:127` | Étape intermédiaire PyTest (155 → 160). |
| **310** | `docs/TEST_REPORT.md:184`, `docs/implementation/PHASE_11_REPORT.md:81`, `docs/FINAL_IMPLEMENTATION_REPORT.md:97` | Régression phase 11, hors eureka/config relancés. |
| **312** | `docs/TEST_REPORT.md:200`, `docs/implementation/PHASE_12_REPORT.md:141`, `docs/FINAL_IMPLEMENTATION_REPORT.md:18,207` | Régression phase 12, hors eureka/config relancés. |
| **151 / 155 / 160 / 164 / 170 / 310 / 312 / 339 / 55 / 51 / 49** | `docs/TEST_REPORT.md`, `docs/AI_EVALUATION_REPORT.md`, `docs/implementation/PHASE_*.md`, `docs/FINAL_IMPLEMENTATION_REPORT.md` | Jalons historiques (dont l'instantané 339 du 2026-11-26), jamais le total courant ; la synthèse rejouée est **179 / 63 / 356** dans `docs/TEST_AUDIT.md`. |

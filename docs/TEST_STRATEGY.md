# Stratégie de tests — SkinBeauty

> Synthèse de la suite **réellement exécutée dans l'arbre courant** : **434 tests, 0 échec** (frontend 76, routine-ms 67, BFF 10, Java 78, ai-service 203). Les périmètres audités et les jalons historiques sont détaillés dans `docs/TEST_AUDIT.md` ; ce document ne transforme aucun jalon en résultat courant. Aucun secret ni mot de passe de démonstration n'est reproduit.

## 1. Pyramide présente et commandes exactes

| Couche | Commande exacte | Résultat exécuté | Nature |
|---|---|---|---|
| Frontend | `cd frontend && npm test` (`vitest run --config vitest.config.ts`) | **76** tests / 14 fichiers | Vitest + Testing Library / jsdom, composants, hooks, client API, admin, billing, BFF |
| Java — eureka-server | `cd backend/eureka-server && mvn -B test` | **2** | JUnit 5 / Surefire. |
| Java — config-server | `cd backend/config-server && mvn -B test` | **2** | JUnit 5 / Surefire. |
| Java — profil-ms | `cd backend/profil-ms && mvn -B test` | **68** | JUnit 5 : identité, facturation sandbox et Stripe, alertes, issuers, RabbitMQ, Flyway/fallback Resilience4j. |
| Java — gateway | `cd backend/gateway && mvn -B test` | **6** | JUnit 5 : prédicat `/api/v1/**`, rôles, configuration JWT. |
| routine-ms | `cd backend/routine-ms && npm test` | **67** / 7 suites | Jest + Supertest : ownership, historique, guards, enveloppe d'événements, mutation des étapes. |
| BFF | `cd backend/bff-service && npm install --legacy-peer-deps && npm test` | **10** / 2 suites | Jest + Supertest : cookie opaque, F5, refresh Keycloak mocké, logout, proxy 401/502. |
| ai-service | `cd ai-service && python -m pytest -q` | **203 passed** | Pytest + HTTPX ASGI, entièrement hors ligne. |
| **Total** | — | **434** | `76 + 67 + 10 + (2 + 2 + 68 + 6) + 203`. |

Vérifications complémentaires documentées dans `docs/TEST_AUDIT.md` : typage, lint, build et couverture frontend ; build/lint routine-ms et BFF ; validation Compose avec `--env-file .env.example` ; YAML des workflows. La CI est définie dans `.github/workflows/ci.yml` (jobs frontend, java ×4, nestjs, bff, ai, playwright, docker, security) ; aucun résultat de run live récent n'est revendiqué ici.

| Vérification | Commande de référence |
|---|---|
| Typage frontend | `cd frontend && npx tsc --noEmit -p tsconfig.json` |
| Lint frontend | `cd frontend && npm run lint` (0 erreur, 6 avertissements préexistants) |
| Build frontend | `cd frontend && npm run build` |
| Couverture frontend | `cd frontend && npm run test:coverage` (4 fichiers instrumentés) |
| Build / lint routine-ms | `cd backend/routine-ms && npm run build` / `npm run lint` |
| Build BFF | `cd backend/bff-service && npm run build` |
| Compose | `docker compose --env-file .env.example -f docker-compose.yml config --quiet` (et `--profile ai`) |

Ces commandes sont des garde-fous de compilation/configuration ; seul le tableau §1 constitue le total de 434 tests exécutés.

## 2. Suite ai-service : répartition réelle

Configuration : `ai-service/pytest.ini` (`testpaths = tests`, `asyncio_mode = auto`, `addopts = -ra`) ; versions épinglées dans `ai-service/requirements.txt`. Commande unique : `cd ai-service && python -m pytest -q`. Répartition obtenue par `pytest --collect-only -q` :

| Fichier | Tests | Domaine |
|---|---:|---|
| `tests/test_auth.py` | 14 | JWT, échec fermé, rôles, JWKS sans réseau. |
| `tests/test_chat.py` | 12 | Chat, citations, refus, 503 sans LLM, outils. |
| `tests/test_config.py` | 18 | Valeurs par défaut, validations, refus de configuration en production, options Redis/stockage. |
| `tests/test_conversation_persistence.py` | 5 | SQLite, WAL, cascade, relecture. |
| `tests/test_conversations_idor.py` | 10 | Isolation par `sub`, 403 sans fuite de contenu, pagination. |
| `tests/test_explain_and_scripts.py` | 17 | `/analysis/explain`, scripts CLI, régression d'import, évaluateur RAG. |
| `tests/test_health_metrics.py` | 8 | `UP`/`DEGRADED`, `?strict=true`, métriques sans PII, corrélation. |
| `tests/test_prompt_injection.py` | 7 | Injection FR/EN/AR, RAG, outils, fuite du prompt système. |
| `tests/test_rag.py` | 28 | Ingestion, SHA-256, extensions, chunking, retrieval, citations. |
| `tests/test_rate_limit.py` | 9 | 429 et enveloppe, isolation par `sub`, expiration, configuration invalide. |
| `tests/test_rate_limit_redis.py` | 8 | Client Redis factice : clé partagée, TTL, repli mémoire. |
| `tests/test_readiness.py` | 2 | `/ready` = `health(strict=True)`. |
| `tests/test_safety.py` | 21 | Diagnostic/prescription FR·EN·AR, signaux d'alerte, filtre de sortie. |
| `tests/test_storage_service.py` | 7 | URL signée HMAC 1 h, entrées invalides refusées. |
| `tests/test_tools.py` | 17 | 7 outils read-only, JSON Schema, allowlist, audit sans PII. |
| `tests/test_upload_limits.py` | 4 | Lecture bornée des fichiers (`limite + 1` octets). |
| `tests/test_vision.py` | 16 | `QUALITY_ONLY`, consentement, 1–5 images, EXIF, question non interprétée. |
| **Total** | **203** | — |

Les tests paramétrés sont comptés par cas Pytest collectés. Le protocole RAG et ses réserves sont dans `docs/AI_VALIDATION_REPORT.md`.

## 3. Règles d'isolation et de mock

- `ai-service/tests/conftest.py` : fixture `autouse=True` `reset_state` qui nettoie `dependency_overrides`, vector store, SQLite `:memory:`, client Ollama, registre d'outils, limiteur (y compris le client Redis factice), métriques, journal d'audit, jobs d'ingestion et fetcher JWKS. Aucun état ne fuit d'un cas à l'autre.
- `settings` : `OLLAMA_ENABLED=false`, `AI_AUTH_ENABLED=false`, `AI_ENVIRONMENT=test`. Le jeton HS256 sert uniquement aux tests en mémoire ; la production exige RS256/JWKS. Aucune valeur de secret n'est à reporter dans un test ou un document.
- `make_client` construit un `httpx.AsyncClient` sur `httpx.ASGITransport(app=app)` : aucun serveur HTTP n'est démarré. `mock_llm` remplace tout appel Ollama par une sortie déterministe ; `seeded_store` ingère un corpus minimal.
- Le BFF mock Keycloak et la gateway : cookie, refresh réussi/échoué et proxy 401/502 sont vérifiés sans realm en ligne.
- Les tests Java mockent RabbitMQ/Eureka ; les tests Stripe mockent `HttpClient` et vérifient la signature HMAC avec une clé factice. routine-ms utilise Supertest sans dépendances externes.
- Aucun test n'exige Ollama, Keycloak, Chroma, SMTP, RabbitMQ, Redis, MinIO, Stripe ou HTTP externe.

Règle transversale : la fixture `autouse` s'applique à **tous** les tests AI, y compris ceux qui n'utilisent pas explicitement `make_client`. Un test qui introduit un singleton doit être accompagné de son remise à zéro ; un test qui exige un service externe doit rester hors de cette suite et être marqué `NEEDS_VALIDATION` dans la documentation.

## 4. Ce que couvre chaque couche

- **Frontend** : rendu Markdown sécurisé, panneau de chat, PKCE/ROPC, restauration BFF derrière `VITE_BFF_URL`, normalisation du nom d'utilisateur, client API (profil, routine, billing, admin), pages `/subscription` et `/admin` (KPI réels, erreurs, masquage non-admin), axe temporel des analyses, tri/progression des routines, onboarding. Couverture mesurée à 63,82 % statements sur 4 fichiers instrumentés uniquement.
- **Java** : identité et entitlement sandbox, checkout/webhook Stripe mockés, alertes et pagination, allowlist d'issuers, contrat et fiabilité RabbitMQ, fallback Resilience4j, configuration gateway.
- **routine-ms** : 7 suites — historique, ownership HTTP, guards, identité, Eureka, enveloppe d'événements, ajout/suppression d'étapes avec réindexation et recalcul des conflits.
- **BFF** : cookie opaque `HttpOnly`/`SameSite=Strict`/`Secure` en production, session restaurée après F5, refresh silencieux, logout et proxy `GET /api/**`.
- **ai-service** : config/sécurité/erreurs, santé et readiness, conversations et IDOR, chat/sûreté/injection, RAG et citations, outils, vision et limites de téléversement, limiteur Redis factice, URLs signées, explications et scripts. Aucune qualité clinique n'est revendiquée.

## 5. Ajouter un test

1. **AI** : créer `ai-service/tests/test_<domaine>.py` ; réutiliser `make_client`, `settings`/`auth_settings`, `token_factory`, `mock_llm` et `seeded_store` plutôt que d'introduire un serveur ou un réseau.
2. Vérifier que la fixture `reset_state` couvre tout nouvel état global ; dans le cas contraire, ajouter le nettoyage dans `tests/conftest.py`. Ne jamais écrire de secret ni de donnée de santé dans un fixture.
3. Pour un nouveau quota ou une nouvelle option Redis/stockage, vérifier le câblage dans `app/api/v1/router.py` et la validation de production dans `app/core/config.py`.
4. Pour le frontend, Java, routine-ms ou le BFF, suivre les motifs existants des suites citées en §1 ; mocker tout provider externe.
5. Exécuter la commande exacte du §1 **dans le répertoire du composant** et enregistrer le résultat observé dans `docs/TEST_AUDIT.md`. Ne pas modifier les comptes historiques des rapports de phase.

## 6. Non couvert / risques résiduels

| Lacune | État |
|---|---|
| Ollama réel (modèles téléchargés, timeouts, qualité de génération) | `NEEDS_VALIDATION` : aucun appel live validé dans ces suites. |
| ChromaDB serveur / persistance vectorielle | Non exécuté ; `CHROMA_ENABLED=false` par défaut et paquet absent. |
| Webhook de paiement provider réel et session Stripe live | `NEEDS_VALIDATION` : sandbox et signature HMAC mockés. |
| Session BFF avec realm Keycloak réel | `NEEDS_VALIDATION` : refresh/révocation mockés, store en mémoire. |
| Redis / MinIO réels | `NEEDS_VALIDATION` : client et URLs signées testés avec mocks. |
| Exécution GitHub Actions live | Workflow présent mais run courant non revendiqué : `NEEDS_VALIDATION`. |
| Jeu golden RAG ≥ 50 cas | 50 cas écrits ; P@5 ≥ 0,700 et Refus ≥ 0,500 non mesurés (`docs/AI_VALIDATION_REPORT.md`). |
| E2E navigateur (Playwright) | 5 specs écrites, non exécutées ici (navigateurs/services indisponibles). |
| Couverture frontend globale ≥ 60 % | `NEEDS_VALIDATION` : 4 fichiers instrumentés seulement. |
| Flyway sur MySQL réel / pannes Feign réelles | `NEEDS_VALIDATION` : tests unitaires du fallback et de la configuration uniquement. |
| Testcontainers, DAST, scan de secrets, charge | 0 test ; voir `docs/TEST_REPORT.md` pour l'historique de ces risques. |

Ces absences limitent ce que les chiffres verts autorisent à revendiquer :

- Les 203 tests AI prouvent des contrats, des refus et des chemins dégradés, pas la qualité d'une génération réelle.
- Le contrat `QUALITY_ONLY` est vérifié côté backend ; aucune suite ne valide un modèle de vision, sa fiche ou ses métriques par sous-groupe.
- Les quotas ne sont pas différenciés par plan ; un déploiement à plusieurs réplicas BFF perdrait les sessions (store mémoire).
- Les parcours Playwright non exécutés signifient que l'intégration navigateur → Gateway → AI n'est pas couverte par une suite reproductible ici.
- Les cibles RAG provisoires (50 cas) ne doivent pas être présentées comme atteintes.

## 7. Comptes documentés à ne pas traiter comme courants

Les chiffres **151, 155, 160, 164, 170, 179, 310, 312, 339, 63, 53, 51, 49** apparaissent dans `docs/TEST_REPORT.md`, `docs/AI_EVALUATION_REPORT.md`, `docs/implementation/PHASE_*.md` et `docs/FINAL_IMPLEMENTATION_REPORT.md`. Ce sont des jalons historiques, jamais le total courant : la synthèse rejouée est **434 tests, 0 échec** dans `docs/TEST_AUDIT.md`.

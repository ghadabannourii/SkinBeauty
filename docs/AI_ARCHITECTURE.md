# Architecture du service IA — SkinBeauty

> État courant de `ai-service/` (fondations). Ce document décrit le code présent dans l'arbre de travail, sans revendiquer de validation production. Pour les audits détaillés et les mesures historiques, voir `docs/AI_AUDIT.md`, `docs/AI_EVALUATION_REPORT.md`, `docs/architecture/API_CONTRACTS.md` et `ai-service/README.md`. La configuration exhaustive est dans `ai-service/.env.example`.

## 1. Positionnement et flux de requête

Le service est une application FastAPI autonome : il n'a pas de dépendance d'amorçage vers `profil-ms` ou `routine-ms` (`ai-service/README.md:3-6`). Toutes les routes sont sous le préfixe `/api/v1/ai` (`ai-service/app/api/v1/router.py:49`).

Flux observé :

```text
Client → proxy/Gateway → routeur FastAPI
       → middleware corrélation + métriques
       → authentification (JWT / dev) + éventuel limiteur
       → service applicatif → repositories + Ollama
       → réponse uniforme (ou enveloppe d'erreur)
```

- Le middleware ajoute un `request_id`, journalise uniquement méthode/route/statut/durée et renvoie l'en-tête `X-Request-Id` (`ai-service/app/core/middleware.py:65-87`).
- L'identité est résolue depuis le claim `sub` du JWT vérifié ; aucun `userId` de requête n'est accepté (`ai-service/app/core/security.py:174-187`).
- `/chat` enchaîne : décision de sécurité **avant** tout appel LLM, historique borné, outils autorisés, RAG sourcé, puis persistance du message assistant avec citations/appels d'outils (`ai-service/app/services/chat_service.py:110-178`).
- Les erreurs sont converties dans une enveloppe commune (`ai-service/app/core/errors.py:67-86`).

Séquences notables, sans détailler les schémas (voir `docs/architecture/API_CONTRACTS.md`) :

1. `/chat` : validation Pydantic → `sub` → limiteur → `ChatService.chat` → `analyze_input` → outils → retrieval → LLM → filtre de sortie → citations → persistance (`router.py:155-168`, `chat_service.py:110-178`).
2. `/knowledge/ingest` : rôle `admin` → métadonnées obligatoires → lecture bornée → `IngestionService.ingest` → `IngestJobStore.finish` (`router.py:250-304`).
3. `/vision/analyze` : `sub` → limiteur → contrôle du nombre de fichiers → lecture bornée de chaque image → `VisionService.analyze` (`router.py:318-354`).
4. `/ready` : aucune authentification, aucun quota ; sonde Ollama non levante puis `health(strict=True)` (`router.py:135-146`, `ollama_client.py:80-92`).

## 2. Carte des routes réellement définies

Douze décorateurs de route sont présents dans `ai-service/app/api/v1/router.py` (lignes indiquées). Les codes d'erreur détaillés sont dans `docs/architecture/API_CONTRACTS.md` et `ai-service/README.md`.

| # | Route | Auth / dépendance | Comportement vérifié |
|---|---|---|---|
| 1 | `GET /health` (`:103`) | publique | `200`, `UP`/`DEGRADED` ; `?strict=true` → `503 SERVICE_UNAVAILABLE`. Inclut `ollama`, `chroma`, `version`, `devMode`. La dégradation dépend d'Ollama, **pas** de Chroma. |
| 2 | `GET /ready` (`:135`) | publique | Appelle littéralement `health(strict=True)` (`:146`) : `200` seulement si Ollama est disponible, sinon `503`. C'est la sonde d'orchestration ; `/health` reste informatif. |
| 3 | `GET /metrics` (`:149`) | publique | `text/plain`, compteurs agrégés sans étiquette PII. |
| 4 | `POST /chat` (`:155`) | `get_auth_context` + `Depends(limit_chat)` | `200` avec `ANSWER`/`REFUSAL`/`REFERRAL`/`INSUFFICIENT_EVIDENCE` ; `400`, `401`, `403` (`FORBIDDEN`/`TOOLS_DISABLED`), `404`, `403 OWNERSHIP_DENIED`, `429`, `503` si Ollama est absent (aucune réponse inventée). |
| 5 | `GET /conversations` (`:171`) | `get_auth_context` | `page >= 1`, `pageSize` 1..100, `archived` ; liste filtrée par `ctx.sub`. |
| 6 | `POST /conversations` (`:196`) | `get_auth_context` | `201`, conversation créée pour le `sub` authentifié. |
| 7 | `GET /conversations/{id}` (`:209`) | `get_auth_context` | Lecture avec messages ; `404` ou `403 OWNERSHIP_DENIED` sans fuite de contenu. |
| 8 | `PATCH /conversations/{id}/archive` (`:222`) | `get_auth_context` | Archivage/désarchivage réversible, même contrôle d'appartenance. |
| 9 | `DELETE /conversations/{id}` (`:237`) | `get_auth_context` | `204`, mêmes sémantiques `404`/`403`. |
| 10 | `POST /knowledge/ingest` (`:250`) | `require_roles("admin")` | `202` avec `COMPLETED`/`DUPLICATE` ; ingestion **synchrone** (`jobId` local, aucun `PENDING` durable) ; `415` extension non supportée, `422` si aucun texte/PDF utilisable. |
| 11 | `POST /analysis/explain` (`:307`) | `get_auth_context` | `200 EXPLAINED` ; `422 INSUFFICIENT_EVIDENCE` sans snapshot ou phrase non soutenue ; `503` si Ollama indisponible. `analysisId`/`routineId` restent des références non résolues (aucun adaptateur). |
| 12 | `POST /vision/analyze` (`:318`) | `get_auth_context` + `Depends(limit_vision)` | `200 QUALITY_ONLY` uniquement ; `imageQuality` `ACCEPTED`/`REJECTED`/`PARTIAL` ; `400` nombre/volume, `403 CONSENT_REQUIRED`, `415` PNG/JPEG, `422` taille/corruption/question > 500 caractères, `429`. |

**Réserve sur le healthcheck Compose** : `docker-compose.yml:308` sonde encore `/api/v1/ai/health`. Un service `DEGRADED` (Ollama absent) peut donc être déclaré « healthy » par Compose alors que `/ready` renverrait `503`. Le point de décision pour l'orchestrateur est `/ready`, pas `/health` (`ai-service/app/api/v1/router.py:141-146`).

## 3. Configuration

`Settings` est un `BaseSettings` Pydantic dont les champs portent les noms des variables d'environnement (`ai-service/app/core/config.py`). Validations : URL `http(s)` pour Ollama et le stockage, `redis://`/`rediss://` pour `AI_REDIS_URL`, `AI_REDIS_DB` dans `[0,15]`, timeout/cooldown strictement positifs, retries/`top_k`/`chunk_tokens` ≥ 1, température dans `[0,1]`, similarité dans `[-1,1]`, overlap ≥ 0 et inférieur aux tokens de chunk, limites de taille ≥ 1, quotas ≥ 0, fenêtre > 0, `AI_AUTH_ENABLED=false` interdit en production, quota zéro interdit en production, `AI_DEV_SUB` non vide.

Aperçu des groupes (valeurs et commentaires complets : `ai-service/.env.example` et la section 2 de `ai-service/README.md`) :

| Groupe | Variables (valeur d'exemple non secrète) | Criticité |
|---|---|---|
| Ollama | `OLLAMA_BASE_URL=http://ollama:11434`, `OLLAMA_CHAT_MODEL=llama3.1:8b`, `OLLAMA_EMBEDDING_MODEL=nomic-embed-text`, `OLLAMA_TIMEOUT_SECONDS=45`, `OLLAMA_MAX_RETRIES=2`, `OLLAMA_TEMPERATURE=0.2`, `OLLAMA_KEEP_ALIVE=5m`, `OLLAMA_ENABLED=true` | **Critique** : l'URL d'Ollama doit être restreinte au réseau interne ; aucun téléchargement automatique. |
| Authentification | `AI_AUTH_ENABLED=true`, `AI_JWT_PUBLIC_KEY=` (vide), `AI_JWKS_URL=` (vide), `AI_JWT_ALGORITHM=RS256`, `AI_JWT_ISSUER`, `AI_JWT_AUDIENCE`, `AI_DEV_SUB`, `AI_ENVIRONMENT=dev`, `AI_CONVERSATIONS_DB=./data/conversations.sqlite3` | **Critique** : échec fermé sans clé/JWKS ; mode dev interdit en production. Aucune clé ni secret n'est codé en dur ni reproduit ici. |
| Limitation de requêtes | `AI_RATE_LIMIT_CHAT_PER_MINUTE=60`, `AI_RATE_LIMIT_VISION_PER_MINUTE=20`, `AI_RATE_LIMIT_WINDOW_SECONDS=60`, `AI_REDIS_URL=` (vide), `AI_REDIS_DB=0` | **Critique** : quotas à réduire par environnement ; zéro interdit en production. Redis vide = limiteur mémoire local. |
| Stockage privé d'images | `AI_STORAGE_ENABLED=false`, `AI_STORAGE_ENDPOINT=`, `AI_STORAGE_BUCKET=`, `AI_STORAGE_ACCESS_KEY=`, `AI_STORAGE_SECRET_KEY=` (tous vides par défaut) | **Critique** : secrets fournis par l'environnement ; configuration incomplète = aucun stockage et réponse vision inchangée. |
| Outils | `AI_TOOLS_ENABLED=true`, `AI_CIRCUIT_BREAKER_THRESHOLD=3`, `AI_CIRCUIT_BREAKER_COOLDOWN_SECONDS=30` | **Critique** : registre désactivable, refus centralisé des outils non autorisés. |
| Vector store / RAG | `CHROMA_ENABLED=false`, `CHROMA_PERSIST_DIR`, `CHROMA_COLLECTION`, `RAG_TOP_K=5`, `RAG_MIN_SIMILARITY=0.35`, `RAG_CHUNK_TOKENS=800`, `RAG_CHUNK_OVERLAP=120`, `RAG_MAX_SOURCE_BYTES=2000000`, `RAG_MAX_CONTEXT_CHARS=12000` | Standard : Chroma absent par défaut, stockage mémoire non persistant. |
| Autres limites | `AI_MAX_MESSAGE_CHARS=4000`, `AI_MAX_HISTORY_TURNS=10`, `AI_VERSION=0.1.0-foundations` | Standard. |

## 4. Sécurité, erreurs et métriques

- **JWT** : signature, `exp`, audience si configurée, liste fermée d'issuers, clé PEM ou JWKS résolue par `kid` avec cache en processus et timeout de 10 s. Sans `AI_JWT_PUBLIC_KEY` ni `AI_JWKS_URL`, les requêtes protégées échouent en `503 AUTH_CONFIG_ERROR` (`ai-service/app/core/security.py:37-129`). Les rôles proviennent de `realm_access.roles`, `roles` ou `resource_access`, avec repli `{user}` (`:158-171`). Le mode `AI_AUTH_ENABLED=false` attribue `user` + `admin` à `AI_DEV_SUB` et est interdit en production (`:174-178`).
- **Erreurs** : enveloppe `{detail, code, request_id, details, path, timestamp, retryable}` (`ai-service/app/core/errors.py:67-86`). `RequestValidationError` → `400 VALIDATION_ERROR` (`:124-140`) ; toute exception non prévue → `500 INTERNAL_ERROR`, avec journalisation du seul type et du `request_id` (`:152-160`).
- **Métriques** : `ai_requests_total{route,status}`, `ai_chat_total{status}`, `ai_ollama_calls_total{outcome}`, `ai_rag_refusals_total`, `ai_tool_denied_total`, `ai_vision_requests_total` (`ai-service/app/core/middleware.py:26-47`). Aucun `sub`, prompt, image, token ou donnée de santé n'est utilisé comme étiquette. `X-Correlation-Id` est tronqué à 128 caractères ou remplacé par un UUID4 (`:68-79`).

Codes et familles de `code` produits (`ai-service/app/core/errors.py:89-104`) :

| Statut | Codes courants |
|---:|---|
| `400` | `VALIDATION_ERROR` (champ inconnu, taille, nombre de fichiers). |
| `401` / `403` | `UNAUTHENTICATED` ; `FORBIDDEN`, `TOOLS_DISABLED`, `OWNERSHIP_DENIED`, `CONSENT_REQUIRED`. |
| `404` / `415` | `NOT_FOUND` ; `UNSUPPORTED_MEDIA_TYPE`. |
| `422` | `INSUFFICIENT_EVIDENCE`, `VALIDATION_ERROR`, `INGESTION_UNAVAILABLE`. |
| `429` / `500` / `502` / `503` | `RATE_LIMITED`, `INTERNAL_ERROR`, `UPSTREAM_ERROR`, `SERVICE_UNAVAILABLE` ou `AUTH_CONFIG_ERROR`. |

## 5. Repositories, services, outils et workers

- **Conversations** : `SqliteConversationStore` est le store de production (`AI_CONVERSATIONS_DB`, WAL, clé étrangère en cascade, index `owner_sub`) ; toutes les opérations filtrent par `sub`, avec `404`/`403` sans révéler le contenu ; historique borné par `AI_MAX_HISTORY_TURNS` (`ai-service/app/repositories/conversation_store.py:1-12`, `:81-95`). Une implémentation mémoire reste disponible pour les consommateurs historiques.
- **Vector store** : `InMemoryVectorStore` calcule une similarité cosinus pure Python ; `ChromaVectorStore` optionnel convertit le score en `1 - distance` (`ai-service/app/repositories/vector_store.py:21-30`, `:50-67`, `:82-137`). `chromadb` n'est pas installé par défaut.
- **Journal d'audit** : en mémoire, empreinte SHA-256 tronquée à 12 caractères du `sub`, jamais de `sub` brut, prompt, token ou image (`ai-service/app/repositories/audit_log.py:29-61`).
- **Services** : `ChatService` applique la sûreté avant le LLM et persiste la réponse (`chat_service.py:110-178`) ; l'ingestion accepte `pdf`/`txt`/`md`, dédup par SHA-256, segmente avec recouvrement et exige `license` + `validated_by` ; le retrieval s'abstient sous `RAG_MIN_SIMILARITY` (`ai-service/app/services/retrieval_service.py:18-50`) ; le RAG construit un contexte borné dans `<untrusted_data>`, neutralise les URL et supprime les phrases non citables (`ai-service/app/services/rag_service.py:40-126`). `SafetyService` fournit refus/renvoi FR·EN·AR et un prompt système hiérarchique. `VisionService` vérifie signature, troncature, dimensions ≥ 256, EXIF et, si OpenCV est présent, netteté ≥ 100 / luminance 40–220 ; sinon `passed=None` (`ai-service/app/services/vision_service.py:29-42`, `:153-200`).
- **LLM** : `OllamaClient` n'appelle que `/api/chat`, `/api/embeddings`, `/api/tags` (jamais `/api/pull`) ; timeout, retries bornés, circuit breaker, métriques et `OllamaProtocolError` → `502` si la complétion est vide (`ai-service/app/services/ollama_client.py:24-107`). `DeterministicEmbedder` est un repli **lexical** par hachage, pas un modèle neuronal.
- **Outils** : 7 outils read-only — `get_user_skin_profile`, `get_current_routine`, `get_ingredient_information`, `check_ingredient_conflicts`, `get_analysis_history`, `explain_skin_analysis`, `suggest_routine_improvements` (`ai-service/app/tools/registry.py:229-284`). Validation JSON Schema, allowlist par rôle, refus d'enregistrement des outils destructifs, rejet récursif des arguments d'identité (`userId`/`sub`), `available=false` plutôt qu'une donnée inventée quand aucun adaptateur n'existe (`:23-72`, `:124-138`).
- **Workers/jobs** : `IngestJobStore` est un suivi en mémoire ; l'ingestion est synchrone et le statut rendu est `COMPLETED`/`DUPLICATE`. Aucun worker RabbitMQ/Celery n'est prétendu (`ai-service/app/workers/jobs.py:1-5`).

### 5.1 Garde-fous concrets de l'ingestion et des citations

- Extensions acceptées : `.pdf`, `.txt`, `.md` ; toute autre extension est refusée avant extraction (`ai-service/app/services/ingestion_service.py:22-43`).
- L'extraction PDF dépend de `pypdf` ; sans ce paquet, l'ingestion PDF répond `422 INGESTION_UNAVAILABLE`, sans texte fabriqué (`:59-77`).
- Le texte est normalisé (NFC, retrait d'en-têtes/pieds de page simples), puis découpé par phrases/sections avec chevauchement (`RAG_CHUNK_OVERLAP`), sans tokenizer externe (`:46-56`, `:80-110`).
- L'empreinte SHA-256 sert à la déduplication ; les métadonnées `license` et `validated_by` sont exigées par le schéma d'ingestion (`router.py:250-280`).
- Une citation n'est émise que si le marqueur correspond à un chunk réellement récupéré **et** si la phrase est lexicalement soutenue (score de containment ≥ 0,5) ; sinon la phrase est supprimée (`ai-service/app/services/citation_service.py:35-41`, `:63-94`).
- Si aucune phrase ne survit, `RagService` renvoie `INSUFFICIENT_EVIDENCE` et `ChatService` répond sans inventer de texte (`rag_service.py:110-117`, `chat_service.py:144-147`).

## 6. Limitation de requêtes

Implémentée dans `ai-service/app/core/rate_limit.py` et câblée uniquement sur `/chat` et `/vision/analyze` (`router.py`, dépendances `limit_chat` / `limit_vision`).

| Route | Dépendance | Variable | Défaut | Fenêtre | Production |
|---|---|---|---|---|---|
| `POST /chat` | `limit_chat` | `AI_RATE_LIMIT_CHAT_PER_MINUTE` | `60` | `AI_RATE_LIMIT_WINDOW_SECONDS=60` | quota `0` refusé au démarrage |
| `POST /vision/analyze` | `limit_vision` | `AI_RATE_LIMIT_VISION_PER_MINUTE` | `20` | idem | quota `0` refusé au démarrage |

Deux stores partagent le même contrat `check(bucket, sub, limit, window_seconds)` et la même enveloppe d'erreur `AIError(429, "RATE_LIMITED", retryable=True, details=[{field: "retry_after", reason: ...}])` :

- **Sans `AI_REDIS_URL`** : fenêtre glissante locale par clé `(bucket, sub)`, `threading.Lock` et `time.monotonic()` (comportement historique, `app/core/rate_limit.py`).
- **Avec `AI_REDIS_URL`** : sorted set Redis partagé entre réplicas, décision atomique par script Lua (`ZREMRANGEBYSCORE`, `ZCARD`, `ZADD`, `PEXPIRE` = TTL de la fenêtre). La clé `ai:ratelimit:v1:{bucket}:{sha256(sub)}` ne contient jamais le `sub` en clair. Le driver `redis` est importé paresseusement : aucune dépendance pip obligatoire. `AI_REDIS_DB` est validé dans `[0, 15]`.

Une limite ≤ 0 désactive le contrôle hors production. Les buckets `chat` et `vision` restent indépendants. Aucune étiquette `sub` n'entre dans les métriques ou les logs.

**Fail-open explicite et limité au limiteur** : si le paquet `redis`, la connexion, le `ping` ou l'`eval` échouent, la requête est autorisée et un avertissement sans `sub` est journalisé ; le repli mémoire prend le relais. Ce comportement ne s'applique **pas** à l'authentification, à Ollama ni au stockage d'images.

### 6.1 Stockage privé optionnel des images

`app/services/storage_service.py` signe des URL PUT S3/MinIO avec AWS Signature V4 : requête canonicalisée (`PUT`, URI, query triée, `host`, `UNSIGNED-PAYLOAD`), HMAC-SHA256 en chaîne (`AWS4` + secret → date → région → `s3` → `aws4_request`) et `X-Amz-Expires=3600`. Aucune dépendance pip : seul `urllib.request` est utilisé pour le PUT. Les clés d'objet sont dérivées de l'identifiant d'analyse assaini, de la date et d'une empreinte SHA-256 du contenu, jamais du nom de fichier ni du `sub`.

`POST /vision/analyze` appelle `StorageService.store_images` uniquement si `AI_STORAGE_ENABLED=true` **et** si `AI_STORAGE_ENDPOINT`, `AI_STORAGE_BUCKET`, `AI_STORAGE_ACCESS_KEY`, `AI_STORAGE_SECRET_KEY` sont tous renseignés. Sinon, aucune image n'est transmise et le contrat `QUALITY_ONLY` reste inchangé (`detectedFeatures=[]`, `confidence=null`, `modelVersion=none`, `recommendations=[]`, `questionStatus=NOT_INTERPRETED`). Aucune URL signée n'est renvoyée au client et aucun historique d'analyse n'est fabriqué. Contrairement au limiteur, un échec de stockage n'est pas masqué : il répond `503 SERVICE_UNAVAILABLE`.

## 7. Limites explicites

- Aucune inférence vision, score, pathologie ou âge de peau ; pas de fiche de modèle audité (`knowledge_base/MODEL_AUDIT.md`) ; `/vision/analyze` reste `QUALITY_ONLY`.
- Aucun adaptateur vers `profil-ms`/`routine-ms` : `/analysis/explain` exige un snapshot fourni par l'appelant ; les outils sans source répondent `available=false`.
- Pas de base conversationnelle partagée entre réplicas, ni politique de rétention, ni audit d'accès aux conversations.
- Chroma non installé par défaut : vector store en mémoire, non persistant ; PDF optionnel ; pas de streaming SSE, ni modération externe, ni téléchargement automatique de modèle.
- L'évaluation RAG repose sur 50 cas (20 conflits, 15 routines, 10 Fitzpatrick, 5 refus). Le mode par défaut est hors ligne et ne déclare jamais les cibles P@5 ≥ 0,700 / Refus ≥ 0,500 comme atteintes ; état **NEEDS_VALIDATION** tant que `--live` n'a pas exécuté Ollama et Chroma réels (`docs/AI_VALIDATION_REPORT.md`). Historique : `docs/AI_AUDIT.md` et `docs/AI_EVALUATION_REPORT.md`.

> Les statuts et comptes courants sont dans `docs/AI_AUDIT.md` et `docs/TEST_STRATEGY.md` (203 tests IA exécutés, 434 au total). Les chiffres 151/155/160/164/170/179 cités dans les rapports de phase sont historiques.

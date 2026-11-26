# SkinBeauty AI Service (fondations phases 3–6)

Service FastAPI **autonome**, sans dépendance d'amorçage vers `profil-ms` ou
`routine-ms`. Il ajoute un assistant explicatif FR/EN/AR, un pipeline RAG
sourcé, un registre d'outils contrôlé, une mémoire par `sub` et un contrôle de
qualité d'image **sans diagnostic**.

> État réel : socle de démonstration/testé hors ligne. Ce n'est **pas** un
> service prêt pour la production : voir « Limitations » en fin de document.

## 1. Démarrage

```bash
cd ai-service
python -m venv .venv && .venv\Scripts\activate   # Windows
pip install -r requirements.txt
cp .env.example .env                              # à adapter
python -m uvicorn app.main:app --reload --port 8000
```

Tests (aucun serveur, aucun Ollama, aucun téléchargement, aucun Chroma) :

```bash
cd ai-service
python -m pytest -q
```

Scripts :

```bash
python scripts/check_ollama.py
python scripts/ingest_documents.py --file knowledge_base/skin_knowledge_sample.md \
  --source-id skin-sample-v1 --title "Fiche PFE" --version 1.0 --language fr \
  --license "PFE-interne" --validated-by "equipe-pfe"
python scripts/evaluate_rag.py                    # smoke-test hors ligne, 50 cas, NEEDS_VALIDATION
python scripts/evaluate_rag.py --live             # exige Ollama + Chroma réels (voir docs/AI_VALIDATION_REPORT.md)
```

Docker :

```bash
docker build -t skinbeauty-ai .
docker run --rm -p 8000:8000 --env-file .env skinbeauty-ai
```

## 2. Configuration (variables d'environnement)

| Variable | Défaut | Rôle |
|---|---|---|
| `OLLAMA_BASE_URL` | `http://ollama:11434` | Endpoint Ollama interne |
| `OLLAMA_CHAT_MODEL` | `llama3.1:8b` | Modèle d'explication |
| `OLLAMA_EMBEDDING_MODEL` | `nomic-embed-text` | Modèle d'embeddings |
| `OLLAMA_TIMEOUT_SECONDS` | `45` | Timeout par appel |
| `OLLAMA_MAX_RETRIES` | `2` | Reprises bornées (backoff court) |
| `OLLAMA_TEMPERATURE` | `0.2` | Génération relativement déterministe |
| `OLLAMA_ENABLED` | `true` | `false` = mode dégradé / tests |
| `OLLAMA_KEEP_ALIVE` | `5m` | Rétention mémoire du modèle |
| `CHROMA_PERSIST_DIR` / `CHROMA_COLLECTION` | `./.chroma` / `skin_knowledge_v1` | Persistance Chroma |
| `CHROMA_ENABLED` | `false` | `false` = vector store mémoire |
| `RAG_TOP_K` / `RAG_MIN_SIMILARITY` | `5` / `0.35` | Retrieval seuillé |
| `RAG_CHUNK_TOKENS` / `RAG_CHUNK_OVERLAP` | `800` / `120` | Chunking par phrases |
| `RAG_MAX_SOURCE_BYTES` / `RAG_MAX_CONTEXT_CHARS` | `2 000 000` / `12 000` | Bornes |
| `AI_AUTH_ENABLED` | `true` | Vérification JWT obligatoire |
| `AI_JWT_PUBLIC_KEY` / `AI_JWKS_URL` | vides | Clé PEM ou JWKS Keycloak (échec fermé) |
| `AI_JWT_ALGORITHM` / `AI_JWT_ISSUER` / `AI_JWT_AUDIENCE` | `RS256` / `""` / `""` | Validation du token |
| `AI_DEV_SUB` | `dev-local-sub` | **Uniquement** si `AI_AUTH_ENABLED=false` (interdit en production) |
| `AI_ENVIRONMENT` | `dev` | `production` + auth désactivée → refus au démarrage |
| `AI_MAX_MESSAGE_CHARS` / `AI_MAX_HISTORY_TURNS` | `4000` / `10` | Bornes conversation |
| `AI_CONVERSATIONS_DB` | `./data/conversations.sqlite3` | Base SQLite des conversations (`:memory:` **uniquement** pour les tests). Ouverte au démarrage : un chemin non inscriptible fait échouer le service |
| `AI_RATE_LIMIT_CHAT_PER_MINUTE` / `AI_RATE_LIMIT_VISION_PER_MINUTE` | `60` / `20` | Quotas par `sub` (`0` interdit en production) |
| `AI_RATE_LIMIT_WINDOW_SECONDS` | `60` | Fenêtre glissante |
| `AI_REDIS_URL` / `AI_REDIS_DB` | vides / `0` | Limiteur **distribué** optionnel ; vide = mémoire locale. `redis` est optionnel (import paresseux). Si Redis tombe, le limiteur seul autorise la requête (fail-open journalisé) |
| `AI_STORAGE_ENABLED` | `false` | Active le stockage privé des images **uniquement si les 4 variables ci-dessous sont présentes** |
| `AI_STORAGE_ENDPOINT` / `AI_STORAGE_BUCKET` | vides | Endpoint S3/MinIO et bucket privé (URLs PUT signées SigV4, 1 h) |
| `AI_STORAGE_ACCESS_KEY` / `AI_STORAGE_SECRET_KEY` | vides | Identifiants factices en tests, jamais versionnés ; config incomplète = aucune image stockée |
| `AI_TOOLS_ENABLED` | `true` | Registre désactivable |
| `AI_VERSION` | `0.1.0-foundations` | Version renvoyée par `/health` |

Aucun secret n'est codé en dur. Le JWT est vérifié (signature, `exp`, issuer,
audience) ; l'identité est le **claim `sub`**, jamais un `userId` de requête.
Aucun token n'est écrit dans localStorage par ce service (le frontend doit
rester en BFF/PKCE et stocker le token en mémoire). Les réponses indiquent
`devMode: true` quand l'authentification est désactivée.

## 3. Endpoints `/api/v1/ai/**`

| Méthode | Chemin | Description |
|---|---|---|
| GET | `/health` | État du service (`UP`/`DEGRADED`), Ollama et vector store ; `?strict=true` → 503 si dégradé |
| GET | `/metrics` | Compteurs agrégés Prometheus-like, **sans PII** |
| POST | `/chat` | Assistant (conversation créée si absente) |
| GET/POST | `/conversations` | Liste paginée (`?archived=true`) / création |
| GET/DELETE | `/conversations/{id}` | Lecture / suppression, ownership `sub` strict |
| PATCH | `/conversations/{id}/archive` | `{"archived": true|false}` — archivage réversible, ownership `sub` strict |
| POST | `/knowledge/ingest` | Ingestion multipart audité (rôle admin) |
| POST | `/analysis/explain` | Explication de faits fournis par l'appelant |
| POST | `/vision/analyze` | Qualité d'image uniquement (1–5 images, consentement requis, `question?` non interprétée) |

Erreurs uniformes : `{"detail", "code", "request_id", "details", "path", "timestamp", "retryable"}`.
`request_id` reprend `X-Correlation-Id` si fourni. Les erreurs de validation
Pydantic produisent un **400** `VALIDATION_ERROR` (conformément au contrat
`/api/v1` du projet) et refusent tout champ inconnu — dont `userId`.

## 4. Comportements de sécurité

- **Séparation déterministe / probabiliste** : `routine-ms` reste source de
  vérité des conflits ; le LLM n'aide qu'à expliquer. Le snapshot de rules dans
  `app/tools/ingredient_rules.py` est en lecture seule et ne crée aucune alerte.
- **Garde-fous** : mention « ne constitue pas un diagnostic et ne remplace pas
  un dermatologue » ajoutée par le backend dans toutes les réponses ; refus de
  diagnostic / prescription ; signaux d'alerte (lésion changeante, saignement,
  douleur, infection, réaction sévère, grossesse, nourrisson) → orientation vers
  un professionnel, sans conseil de traitement ; détection FR/EN/AR.
- **Prompt injection** : RAG, historique et sorties d'outils sont enveloppés
  dans `<untrusted_data>` après neutralisation ; les lignes d'instruction sont
  retirées ; les motifs d'injection côté utilisateur déclenchent un refus sans
  appel LLM.
- **Citations** : seuls des chunks réellement récupérés peuvent être cités ;
  les phrases non soutenues et les marqueurs fabriqués sont supprimés. Si rien
  ne reste, le service refuse de répondre (aucune invention).
- **Outils** : 7 outils en lecture seule, validation JSON Schema, liste blanche
  par rôle, aucun argument d'identité accepté (`userId`, `sub`, …), audit sans
  PII. Le LLM **demande**, le backend **décide**.
- **Vision** : `QUALITY_ONLY`, `detectedFeatures=[]`, `confidence=null`,
  `modelVersion=none`, `recommendations=[]`, aucun score/pathologie/âge de peau.
  Aucune inférence tant qu'aucun modèle n'a été audité (voir
  `knowledge_base/MODEL_AUDIT.md`). Le champ `question` est accepté
  (≤ 500 caractères) mais renvoie `questionReceived=true` et
  `questionStatus="NOT_INTERPRETED"` : son texte n'est ni renvoyé ni stocké ni
  transmis à un modèle. Si le stockage privé est entièrement configuré, les
  images sont déposées dans le bucket via des URLs signées ; aucun historique
  d'analyse n'est créé et le corps de réponse reste identique. Sinon, aucune
  image n'est envoyée.
- **Identité / logs** : `sub` haché dans l'audit, aucun prompt, token, image ou
  donnée de santé dans les logs/métriques.

## 5. Mode dégradé

- Sans Ollama (`OLLAMA_ENABLED=false`, timeout ou circuit ouvert) : `/chat` et
  `/analysis/explain` renvoient **503** `SERVICE_UNAVAILABLE` sans texte inventé ;
  `/health` reste disponible et indique `DEGRADED` (ou 503 avec `?strict=true`).
- Sans ChromaDB : vector store mémoire automatique (non persistant).
- Sans OpenCV : format, taille, dimensions, intégrité et EXIF sont toujours
  vérifiés ; netteté/luminosité sont marquées `passed=null` (non mesurées).
- Sans pypdf : l'ingestion PDF est refusée explicitement ; `.txt`/`.md` restent
  utilisables.
- Sans `AI_REDIS_URL` (ou si Redis est indisponible) : limiteur mémoire par
  processus, fail-open **uniquement pour ce limiteur** ; auth, LLM et stockage
  ne bénéficient d'aucun repli silencieux.
- Sans configuration complète `AI_STORAGE_*` : `/vision/analyze` reste
  `QUALITY_ONLY` sans déposer la moindre image.

## 6. Limitations honnêtes

1. **Conversations persistées mais mono-instance** : SQLite (`AI_CONVERSATIONS_DB`,
   tables `conversations`/`messages` indexées par `owner_sub`, cascade au DELETE)
   survit au redémarrage du conteneur ; plusieurs réplicas partageant le même
   fichier ne sont **pas** supportés. Aucune politique de rétention, ni audit
   d'accès aux conversations, ni base partagée en production. Le vector store
   RAG reste, lui, en mémoire (`CHROMA_ENABLED=false`).
2. **Ingest 202 synchrone** : `jobId` est un suivi local (`app/workers/jobs.py`),
   pas une vraie tâche RabbitMQ/Celery.
3. **Embeddings de repli lexicaux** (`DeterministicEmbedder`) : ils servent aux
   tests/démos hors ligne ; les similarités doivent être recalibrées avec le
   modèle Ollama. Le jeu doré contient 50 cas mais le mode par défaut du script
   reste hors ligne : les cibles P@5 ≥ 0,700 et Refus ≥ 0,500 sont
   **NEEDS_VALIDATION**, jamais déclarées atteintes sans `--live` (voir
   `docs/AI_VALIDATION_REPORT.md`).
4. **Pas d'adaptateurs profil-ms / routine-ms** : `/analysis/explain` exige un
   `snapshot` de faits fourni par l'appelant ; sans snapshot, 422. Les outils
   qui liraient ces services répondent `available=false` plutôt que d'inventer.
5. **Rate limiting distribué optionnel** (Redis) ; pas de modération externe ni
   de streaming SSE dans cette fondation. Le stockage d'images reste optionnel
   et ne produit aucune interprétation clinique.
6. **Aucun modèle vision validé** : aucun diagnostic, score ou prédiction
   pathologique n'est produit, volontairement.

Depuis la phase 10, le frontend appelle ces routes via la Gateway
(`/api/v1/ai/**`, route `order=0`) et le service est déployé par le profil
Compose `ai`. Voir `docs/implementation/PHASE_10_REPORT.md` pour les preuves
d'exécution (API, redémarrage, navigateur) et les limitations restantes.

# AI_AUDIT — DeepSkyn / SkinBeauty

> Audit du service `ai-service/`, établi en Phase 1 le 2026-11-26 puis consolidé le 2026-11-26 après implémentation. Remplace `docs/audit/AI_AUDIT.md` qui affirmait à tort « 0 ligne Python / 0 appel LLM » alors que le service complet existe.
> Preuves courantes : lecture du code et `python -m pytest -q` → **203 tests OK** (dont 4 tests de limites de lecture, 2 tests de readiness, 9 tests de limitation locale et 8 tests Redis factice, 7 tests d'URL signée). Les chiffres **164**, **170** et **179** cités dans les rapports de phase sont antérieurs à ces ajouts. Détail : `docs/TEST_AUDIT.md`.

## 1. Routes réelles (`ai-service/app/api/v1/router.py`)

| Route | Auth | Statut |
|---|---|---|
| `GET /health` | publique | `IMPLEMENTED` (vérifie Ollama à la demande ; `strict=false` par défaut → `DEGRADED` reste 200) |
| `GET /ready` | publique | `IMPLEMENTED` (`strict=true` → 503 si Ollama indisponible ; point de décision pour l'orchestrateur) |
| `GET /metrics` | publique | `IMPLEMENTED` (compteurs sans PII) |
| `POST /chat` | JWT `sub` | `IMPLEMENTED` |
| `GET/POST /conversations` | JWT `sub` | `IMPLEMENTED` |
| `GET/DELETE /conversations/{id}`, `PATCH .../archive` | JWT + ownership | `IMPLEMENTED` |
| `POST /knowledge/ingest` | `require_roles("admin")` | `IMPLEMENTED` |
| `POST /analysis/explain` | JWT `sub` | `IMPLEMENTED` (explication contrôlée, pas d'invention de score) |
| `POST /vision/analyze` | JWT `sub` | `PARTIALLY_IMPLEMENTED` (`QUALITY_ONLY`) |

**Absent** : endpoint de statut des modèles, debug retrieval, statut des jobs d'ingestion, streaming SSE. Le `/ready` initially signalé comme absent est désormais implémenté et testé.

## 2. Sécurité IA

- `core/security.py` : signature JWT, expiration, audience, **liste fermée d'issuers**, `sub` comme identité, fail-closed sans clé/JWKS. Mode dev `AI_DEV_SUB` interdit en production.
- `core/middleware.py` : logs méthode/route/statut/durée/`request_id` uniquement ; correlation-ID ; ni corps, ni PII.
- `core/errors.py` : erreurs uniformes, aucune stack brute dans la réponse.
- `repositories/conversation_store.py` : SQLite WAL, tables `conversations`/`messages`, index `owner_sub`, `ON DELETE CASCADE`, filtre propriétaire sur **toutes** les opérations. Tests IDOR : `test_conversations_idor.py` (10).
- `tools/registry.py` : 7 outils read-only, JSON Schema, allowlist par rôle, refus explicite de `userId`. 17 tests.
- `safety_service.py` : refus diagnostic/prescription FR/EN/AR, signaux d'alerte, patterns d'injection, disclaimer serveur. 21 tests sécurité + 7 injection. Limite : détection **regex-based**, pas de modération externe.
- `core/rate_limit.py` : fenêtre glissante par `sub` sur `POST /chat` (60/min) et `POST /vision/analyze` (20/min), buckets indépendants, 429 `RATE_LIMITED` avec `retry_after`, aucune clé `sub` dans les métriques ; quotas configurables et interdits à zéro en production. `test_rate_limit.py` (9). Limite : état **en mémoire par processus**, non distribué, quotas non différenciés Standard/Premium.
- `api/v1/router.py::upload_images` : nombre d'images vérifié avant toute lecture, `size` déclaré contrôlé, puis lecture bornée à `limite + 1` octets avant matérialisation. `test_upload_limits.py` (4) prouve qu'aucun octet superflu n'est lu.

## 3. Fournisseurs et RAG

| Brique | État | Détail |
|---|---|---|
| Client Ollama | `IMPLEMENTED` | `httpx.AsyncClient`, `/api/chat`, `/api/embeddings`, `/api/tags`, timeout 45 s, 2 retries, circuit breaker 3/30 s |
| Exécution Ollama réelle | `NEEDS_VALIDATION` | aucun appel réel validé ; `scripts/check_ollama.py` vérifie sans téléchargement |
| Embeddings | `PARTIALLY_IMPLEMENTED` | `OllamaEmbedder` si activé, sinon hachage sha256 lexical **explicitement non sémantique** |
| Chroma | `PARTIALLY_IMPLEMENTED` | adaptateur présent, `CHROMA_ENABLED=false`, `chromadb` absent de `requirements.txt`, non validé |
| Groq | `MISSING` | aucune référence code/config ; mentionné uniquement comme « non utilisé » dans les docs |
| Ingestion | `IMPLEMENTED` | whitelist extensions, dédup SHA256, chunking, métadonnées `language`/`version` ; lectures bornées |
| Retrieval | `PARTIALLY_IMPLEMENTED` | seuillage + dédup, mais pas de filtres métadonnées ni MMR |
| Citations / abstention | `IMPLEMENTED` | contexte dans `<untrusted_data>`, validation des citations, filtre de sortie, refus si preuve insuffisante |
| Évaluation RAG | `NEEDS_VALIDATION` | `scripts/evaluate_rag.py` + **50 cas** dans `golden_dataset.json` ; P@5 ≥ 0,700 et Refus ≥ 0,500 non mesurés sans Ollama/Chroma réels (`docs/AI_VALIDATION_REPORT.md`) |

## 4. Vision — pas de faux diagnostic

`services/vision_service.py` vérifie réellement : signature PNG/JPEG, troncature, dimensions, EXIF, taille max 5 Mo, 1–5 images, consentement obligatoire. OpenCV optionnel ; sans OpenCV, `passed=null`. Les corps sont lus de manière bornée dans le routeur avant validation (`test_upload_limits.py`, 4 tests).

**Toujours** : `detectedFeatures=[]`, `confidence=null`, `modelVersion="none"`, `recommendations=[]`. La question (≤ 500 caractères) est normalisée mais **non échoée, non stockée, non transmise** ; `questionStatus="NOT_INTERPRETED"`. Aucun score de santé, grade de pathologie, Skin Age ou prédiction. 16 tests de vision + 4 tests de limites de lecture. Preuve live dans `docs/implementation/PHASE_12_REPORT.md` (3 images Wikimedia sous licence, FR/EN/AR, via Gateway).

## 5. Verdict et travaux résiduels

`IMPLEMENTED` : API FastAPI, JWT/ownership, conversations persistantes, garde-fous de base, health/ready/metrics, uploads bornés, rate limiting local par `sub`.
`PARTIALLY_IMPLEMENTED` : vision `QUALITY_ONLY`, RAG hors-ligne lexical, tool calling sans adaptateurs, Chroma désactivé, rate limiting non distribué et non différencié par plan.
`NEEDS_VALIDATION` : Ollama réel, Chroma, métriques P@5/Refus sur les 50 cas, stockage MinIO et Redis réels.
`MISSING` : Groq (volontairement), modération externe, modèle dermatologique validé.

Priorités : (1) exécuter `evaluate_rag.py --live` avec Ollama/Chroma et mesurer P@5 ≥ 0,700 / Refus ≥ 0,500 ; (2) filtres `language`/`version` + MMR ; (3) activer Redis et lier les quotas à l'entitlement Premium ; (4) provisionner le bucket MinIO et valider les URLs signées ; (5) maintenir `QUALITY_ONLY` tant qu'aucun modèle validé n'existe.

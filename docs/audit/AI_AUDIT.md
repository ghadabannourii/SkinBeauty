# Audit IA — SkinBeauty : état réel et état cible

> **Document historique (Phase 0, 2026-11-19).** Pour l'état courant et les statuts vérifiés après implémentation, consulter `docs/AI_AUDIT.md`, `docs/CDC_TRACEABILITY.md` et `docs/IMPLEMENTATION_PLAN.md`. Ce fichier est conservé comme trace de l'audit initial et ses statuts `DONE/PARTIAL/MISSING` ne remplacent pas la matrice courante.
>
> **Audit réalisé le 2026-11-19**
>
> - Périmètre : dépôt `C:\Users\ghada\Desktop\4eme_TWIN\SkinBeauty`, hors `node_modules`, `target`, `dist`, `.git`.
> - Sources de vérité : `AGENT_HANDOFF.md` (§4‑5, §7, §13), `GUIDE_PROJET.md` (§11, §15), et le code effectivement présent dans `backend/routine-ms/src/ai-engine/**`, `backend/routine-ms/src/routines/**`, `backend/routine-ms/src/messaging/**`, `frontend/src/lib/api.ts`, `backend/profil-ms/src/main/java/**/controller/**`.
> - Règle appliquée : **le code fait foi** en cas de contradiction avec un document. Aucun fichier source n'a été modifié pour produire cet audit.
> - Légende des statuts : **DONE** = présent et vérifié dans le code · **PARTIAL** = présent mais incomplet · **BROKEN** = présent mais défectueux · **MISSING** = totalement absent · **PROPOSED** = cible de la mission, non implémentée.
>
> Documents connexes : `docs/audit/REQUIREMENTS_TRACEABILITY.md`, `docs/architecture/TARGET_ARCHITECTURE.md`, `docs/architecture/API_CONTRACTS.md`.

---

## 1. Synthèse exécutive

**Verdict : au 2026-11-19, SkinBeauty ne contient aucun composant d'intelligence artificielle au sens LLM / vision / RAG.** Le qualificatif « IA » dans le code (`ai-engine`, `GenerateRoutineDto.skinScore` décrit comme « calculé par l'IA », commentaires des README) désigne un **système expert déterministe à base de règles** : aucune inférence probabiliste, aucun modèle entraîné, aucun appel réseau externe, aucune donnée non structurée traitée.

Ce système expert est **fonctionnel et auditable** (4 règles AM, 3 règles PM, 8 règles de conflit, diffusion RabbitMQ des conflits graves), mais il présente trois défauts de logique métier documentés plus bas : le score deviné dans `updateSkinType` (40/65), la réinitialisation de `generatedAt` à chaque régénération, et la détection de conflits sur toutes les paires AM+PM sans tenir compte du moment d'application.

La mission de transformation vise à **ajouter**, sans reconstruire l'existant, un service FastAPI autonome branché sur Ollama (LLM local) et ChromaDB (RAG), un assistant conversationnel FR/EN/AR avec garde-fous médicaux, un tool calling contrôlé, une mémoire persistée par utilisateur et une brique de vision par ordinateur limitée à la qualité d'image tant qu'aucun modèle validé n'est retenu. Toutes ces briques sont **MISSING** et **PROPOSED** à ce jour.

| Indicateur | Valeur observée |
|---|---|
| Appels LLM / modèle de langage | **0** |
| Modèles de vision / fichiers de poids | **0** |
| Base vectorielle / embeddings | **0** |
| Prompts système, conversations, citations | **0** |
| Règles déterministes actives | **4 AM + 3 PM + 8 conflits** |
| Lignes de code Python dans le dépôt | **0** |
| Tests du moteur de règles | **0** (4 tests Java `contextLoads()` vides ailleurs, aucun test NestJS) |

---

## 2. État actuel — preuves dans le code

### 2.1 Le « moteur IA » est un système expert déterministe

Fichier : `backend/routine-ms/src/ai-engine/recommendation.service.ts`. Le commentaire d'en-tête l'énonce explicitement : « Aucun appel externe (LLM, API) n'est effectué — la logique est entièrement déterministe ».

**Routine du matin (AM) — 4 règles appliquées dans `generateAmSteps(skinType, skinScore)` :**

| # | Condition | Catégorie | Produit | `activeIngredient` |
|---|---|---|---|---|
| 1 | Toujours | `cleanser` | Nettoyant doux à la glycérine | `Glycerin` |
| 2 | `skinScore < 70` | `serum` | Sérum éclat à la Vitamine C 15 % | `Vitamin C` |
| 3 | Toujours | `moisturizer` | Crème hydratante à l'acide hyaluronique | `Hyaluronic Acid` |
| 4a | `skinType ∈ {I, II}` | `sunscreen` | Écran solaire SPF 50 protection maximale | `SPF` |
| 4b | Sinon (`III`–`VI`) | `sunscreen` | Écran solaire SPF 30 large spectre | `SPF` |

**Routine du soir (PM) — 3 règles appliquées dans `generatePmSteps(_skinType, skinScore)` :**

| # | Condition | Catégorie | Produit | `activeIngredient` |
|---|---|---|---|---|
| 1 | Toujours | `cleanser` | Huile démaquillante douce | `Jojoba Oil` |
| 2a | `skinScore < 50` | `treatment` | Sérum Rétinol 0,3 % (débutant) | `Retinol` |
| 2b | Sinon | `serum` | Sérum Niacinamide 10 % + Zinc 1 % | `Niacinamide` |
| 3 | Toujours | `moisturizer` | Crème de nuit réparatrice | `Hyaluronic Acid` |

Deux limites factuelles : le paramètre du PM est nommé `_skinType` et **n'est pas utilisé** (seul le score commande le traitement) ; les seuils 70 et 50 sont des constantes en dur, sans calibration, sans confiance et sans version de modèle. Le `skinScore` lui-même est **saisi manuellement** dans le frontend (`frontend/src/routes/analysis.tsx`, champ `score` envoyé à `POST /analyses`) — il n'est donc pas calculé par une IA.

### 2.2 Détection de conflits : 8 règles, toutes les paires AM+PM

- Base de règles : `backend/routine-ms/src/ai-engine/knowledge-base/ingredient-rules.ts` (`INGREDIENT_RULES`, 8 entrées, champs figés car consommés tels quels par profil-ms via RabbitMQ).

| Ingrédient A | Ingrédient B | Sévérité | Recommandation (extrait) |
|---|---|---|---|
| Retinol | Vitamin C | `medium` | moments différents (matin/soir) |
| Retinol | AHA/BHA | **`high`** | alterner les soirs |
| Retinol | Benzoyl Peroxide | **`high`** | ne jamais combiner |
| Vitamin C | AHA/BHA | `medium` | espacer de quelques heures |
| Niacinamide | Vitamin C | `low` | compatible à dose modérée |
| Retinol | Hyaluronic Acid | `low` | HA après le rétinol |
| AHA/BHA | Benzoyl Peroxide | `medium` | utiliser en alternance |
| SPF | AHA/BHA | `low` | SPF après les acides |

- Algorithme : `backend/routine-ms/src/ai-engine/conflict-detector.service.ts`. Il concatène les `activeIngredient` de **AM + PM**, génère toutes les paires `(i, j)` avec `j > i`, cherche une règle dans les deux sens, et retourne les conflits. `hasHighSeverityConflict()` teste `severity === 'high'`. Aucune exception n'est levée.
- Conséquence **BROKEN** : les paires sont formées sans tenir compte de la période d'application, de l'écart temporel, de la concentration, des allergies ou de la sensibilité. Un ingrédient présent le matin et un autre le soir sont traités comme une association simultanée, ce qui contredit certaines recommandations (« utiliser à des moments différents »). Des doublons de conflits apparaissent si un même actif est présent plusieurs fois.
- Module : `backend/routine-ms/src/ai-engine/ai-engine.module.ts` fournit et exporte seulement `RecommendationService` et `ConflictDetectorService`. Il n'existe aucun module LLM, RAG, prompt ou vision.

### 2.3 Orchestration et effets de bord observés

Fichier : `backend/routine-ms/src/routines/routines.service.ts`.

- `generateRoutine(dto)` (l.57‑113) : AM + PM → conflits → `findOneAndUpdate({userId}, …, {new:true, upsert:true, runValidators:true})` → publication `conflit_detecte_queue` si conflit `high`.
- **`generatedAt` réinitialisé (BROKEN, l.94)** : le document upserté reçoit `generatedAt: new Date()` à chaque régénération, alors que le schéma (`backend/routine-ms/src/routines/schemas/routine.schema.ts` l.98) le décrit comme « Date de génération initiale de la routine ». L'historique de première génération est donc perdu.
- **`updateSkinType` devine le score (BROKEN, l.214‑246)** : le message `profil_maj_queue` ne contient que `{userId, newSkinType}`. Le service en déduit `inferredSkinScore = routine.pmSteps.some(s => s.activeIngredient === 'Retinol') ? 40 : 65`, régénère seulement les étapes AM (SPF), recalcule les conflits et met `lastUpdatedAt` à jour. Le score réel de la dernière analyse n'est ni transmis ni relu. Ce défaut est répertorié **P1‑15** dans `AGENT_HANDOFF.md`.
- `updateSteps()` (l.173‑205) remplace AM ou PM, recalcule les conflits et republie si `high` ; `deleteByUserId()` (l.256) supprime le document.
- **forwardRef présent** : `RoutinesModule` importe `forwardRef(() => MessagingModule)` (`routines.module.ts` l.24) et `MessagingModule` importe `forwardRef(() => RoutinesModule)` (`messaging.module.ts` l.31). Les injections sont également wraps dans `forwardRef` : `@Inject(forwardRef(() => ConflictProducerService))` dans `routines.service.ts` l.37, et `@Inject(forwardRef(() => RoutinesService))` dans `analyse-consumer.service.ts` l.25 et `profil-consumer.service.ts` l.24. Cela casse la dépendance circulaire mais **augmente le couplage** : le moteur de règles ne peut pas être extrait tel quel vers un service autonome sans refactorisation.
- Messaging (`backend/routine-ms/src/messaging/**`) : les deux consommateurs `catch` les erreurs et **ne les relancent pas** (anti retry infini, mais perte silencieuse) ; `ConflictProducerService.publishHighConflict()` publie sur `skinbeauty.exchange` avec `routingKey = conflit_detecte_queue` et `catch` non bloquant. Côté Java, `AnalyseService.save()` et `UtilisateurService.updateTypePeau()` utilisent `convertAndSend(queue, payload)` sur l'**exchange par défaut** (`AGENT_HANDOFF.md` P1‑1), et le binding `conflit_detecte_queue` déclaré dans `backend/profil-ms/.../config/RabbitMQConfig.java` n'est **pas commité** (P0‑1). Ces défauts ne sont pas de l'IA, mais ils compromettent tout pipeline événementiel futur (RAG/vision inclus).

### 2.4 Ce qui n'existe pas (preuves d'absence)

| Recherche | Résultat |
|---|---|
| Fichiers `*.py`, `requirements.txt`, `pyproject.toml`, `uvicorn`, `FastAPI`, `Pydantic` | aucun |
| `OLLAMA_*`, `ollama`, `langchain`, `llama_index`, `chromadb`, `openai` | aucun dans le code (uniquement mentionné dans `docs/audit/REQUIREMENTS_TRACEABILITY.md` et `docs/architecture/TARGET_ARCHITECTURE.md`, documents de cible) |
| `cv2`, OpenCV, modèle/dataset de vision, upload d'image | aucun ; le frontend n'envoie que score/âges (`api.ts` → `analyseApi.create`) |
| Prompt système, tokenizer, nombre de tokens, température | aucun |
| Tables/collection de conversations ou messages | aucune (MySQL : `utilisateurs`, `analyses_cutanees`, `alertes_conflits`, `alerte_details` ; MongoDB : `routines`) |
| Citations, source_id, score de similarité, évaluation RAG | aucun |
| Garde-fou médical, refus, mention « ne remplace pas un dermatologue » dans le flux de génération | aucun (la mention n'existe que dans la landing marketing, `AGENT_HANDOFF.md` R‑26) |
| Version d'API `/api/v1` | aucune (voir `docs/architecture/API_CONTRACTS.md`) |

---

## 3. État cible détaillé selon la mission

Tout ce chapitre est **PROPOSÉ**. Les valeurs numériques sont des points de départ à valider expérimentalement, pas des résultats mesurés.

### 3.1 Principes directeurs

1. **Conserver** les 5 microservices existants, MySQL, MongoDB, RabbitMQ, Eureka, Config, Keycloak, Gateway et le frontend.
2. **Ajouter** `ai-service` (FastAPI) autonome : démarrage indépendant, dégradation gracieuse si Ollama/ChromaDB indisponibles, aucune dépendance d'amorçage vers profil-ms ou routine-ms.
3. **Séparer déterministe et probabiliste** : `routine-ms` reste source de vérité pour les conflits et la sécurité ; le LLM **explique**, il ne décide jamais seul d'un actif ou d'une alerte.
4. **Identité = `sub` Keycloak**, pas le matching par préfixe d'email ni le fallback `userId = 1` (Alice) décrit dans `AGENT_HANDOFF.md` P1‑8.
5. **Aucune donnée de santé dans les métriques ou logs** ; correlation ID propagé, PII minimisée.

### 3.2 Service FastAPI autonome

| Élément | Spécification proposée |
|---|---|
| Emplacement | `ai-service/` (nouveau, hors périmètre des fichiers modifiés par cet audit) |
| Runtime | Python 3.11+, `fastapi`, `pydantic v2`, `uvicorn`, `httpx`, `pytest` |
| Arborescence | `app/{core,api/v1,schemas,services,repositories,models,tools,workers}` + `scripts/` + `tests/` |
| Configuration | `app/core/config.py` via `BaseSettings` (variables `OLLAMA_*`, `CHROMA_*`, `RAG_*`, `AI_*`) ; validation au démarrage, valeurs par défaut sûres |
| Endpoints | `/api/v1/ai/health`, `/api/v1/ai/chat`, `/api/v1/ai/conversations`, `/api/v1/ai/knowledge`, `/api/v1/ai/analysis/explain`, vision (voir §3.10) — contrats détaillés dans `docs/architecture/API_CONTRACTS.md` |
| Robustesse | timeout par appel LLM, nombre de retries borné, circuit breaker simple, mode dégradé (réponse « indisponible » ou explication rule-based sans invention), `/health` distinct de la disponibilité Ollama |
| Tests | `pytest` + `HTTPX` (endpoints), tests des garde-fous, tests RAG sur jeu doré, mocking d'Ollama en CI |

### 3.3 Ollama configurable

Toutes les variables ci-dessous sont **PROPOSÉES** ; aucune n'existe aujourd'hui dans le dépôt.

| Variable | Rôle | Valeur initiale proposée |
|---|---|---|
| `OLLAMA_BASE_URL` | Endpoint Ollama (conteneur interne) | `http://ollama:11434` |
| `OLLAMA_CHAT_MODEL` | Modèle de génération | à choisir et documenter (ex. `llama3.1:8b`), licence/VRAM à valider |
| `OLLAMA_EMBEDDING_MODEL` | Modèle d'embeddings | ex. `nomic-embed-text`, licence à vérifier |
| `OLLAMA_TIMEOUT_SECONDS` | Timeout par requête | 30–60 s |
| `OLLAMA_MAX_RETRIES` | Reprises sur erreur transitoire | 2 avec backoff |
| `OLLAMA_TEMPERATURE` | Determinism relatif | 0,2 (variante « explication ») |
| `OLLAMA_KEEP_ALIVE` | Rétention mémoire du modèle | optionnel, documenté |
| `OLLAMA_ENABLED` | Désactivation en tests/CI | `false` en CI |

Comportements exigés : health check au démarrage **non bloquant**, vérification que les modèles configurés existent, **aucun téléchargement automatique à la requête**, script `scripts/check_ollama.py`, journalisation sans prompt ni données personnelles. Le mode dégradé doit être testé : si Ollama est absent, `/chat` répond avec un code d'erreur explicite (503/504) ou une explication déterministe marquée comme telle, jamais une réponse inventée.

### 3.4 Comparaison LangChain vs LlamaIndex et recommandation

Les deux bibliothèques sont **PROPOSÉES** ; aucune n'est installée.

| Critère | LangChain | LlamaIndex |
|---|---|---|
| Orchestration prompt / chaînes | Point fort : contrôle fin du prompt, des étapes et du contexte injecté | Orienté « index → réponse », contrôle plus indirect |
| Tool calling / agents | Écosystème riche, interface outils explicite, facile à envelopper dans un registre maison | Support présent mais moins central dans la conception |
| RAG | Générique, compose le retrieval comme une étape visible (auditable) | Spécialiste : ingestion/indexing/query engines très aboutis |
| Observabilité / debugging | Callbacks, traçage des étapes utile pour un jury | Traçage possible mais centré sur l'index |
| Empreinte / complexité | Plus large, à cadrer (n'importer que les sous-packages utiles) | Plus légère sur le strict RAG |
| Courbe d'apprentissage PFE | Bien documenté, nombreux exemples de chaînes et d'outils | Simple pour un RAG pur, moins pour un assistant multi-outils |
| Adéquation au projet | Assistant conversationnel + garde-fous + outils + RAG | Indexation documentaire si elle devenait le cœur du sujet |

**Recommandation justifiée : retenir LangChain comme couche d'orchestration**, avec un registre d'outils maison et un retrieval explicite, parce que la mission demande surtout de **contrôler le comportement de l'assistant** (prompt, refus, citations, outils, multilingue) et de pouvoir démontrer chaque étape au jury. LlamaIndex reste un choix pertinent **uniquement si** le projet bascule vers une problématique d'indexation dominante (corpus très hétérogène, multi-index, requêtes structurées) ; la décision doit être réévaluée avec des mesures à l'appui. Dans les deux cas, l'intégration doit rester isolée derrière `app/services/*` pour permettre un remplacement sans toucher aux contrats HTTP.

### 3.5 ChromaDB et pipeline RAG complet

**Stockage.** ChromaDB local, une collection versionnée par domaine (ex. `skin_knowledge_v1`), métadonnées obligatoires sur chaque chunk, persistance sur volume Docker, sauvegarde du fichier de configuration d'index. Migration possible vers un vector store managé sans changer les contrats.

**Pipeline, de la source à la réponse (tout PROPOSÉ) :**

1. **Ingestion** — `scripts/ingest_documents.py` : whitelist de sources (documents dermocosmétiques, base de règles d'ingrédients, fiches internes validées),types autorisés (PDF/TXT/MD), limite de taille, empreinte `sha256` pour dédup, refus des sources non auditées.
2. **Extraction / nettoyage** — extraction de texte, suppression des en-têtes/pieds de page, normalisation Unicode, découpage en sections ; conservation de la structure pour les références.
3. **Chunking** — taille cible ~700–900 tokens avec chevauchement ~100–150 tokens, découpage par section puis par paragraphe, jamais au milieu d'une phrase ; valeurs à calibrer sur le corpus.
4. **Métadonnées obligatoires** — `source_id`, `title`, `source_type`, `path_or_url`, `version`, `language` (`fr`/`en`/`ar`), `section`, `license`, `ingested_at`, `content_hash`, `validated_by`.
5. **Embeddings** — modèle Ollama configurable (`OLLAMA_EMBEDDING_MODEL`), même modèle à l'ingestion et à la requête (version enregistrée dans la collection), recalcul contrôlé lors d'un changement de modèle.
6. **Indexation ChromaDB** — `upsert` idempotent par `chunk_id = source_id + hash + index`, filtres possibles sur `language`, `source_type`, `version`.
7. **Retrieval** — question → embedding → recherche avec **`top_K` (4–6)**, **seuil de similarité minimale** (à calibrer, ex. 0,35 en cosine), filtres métadonnées (langue, type de source), dédup par `source_id`, option MMR pour la diversité. Si aucun chunk ne passe le seuil : **refus de répondre par RAG** et réponse « source insuffisante ».
8. **Construction du prompt** — instruction système + garde-fous + historique borne + extraits sourcés délimités comme **données non fiables** + question de l'utilisateur. Le modèle ne doit jamais recevoir d'instruction depuis un document indexé.
9. **Réponse** — texte + `citations[]` each with `source_id`, `title`, `chunk_id`, `score`, `extrait` ; `limitations[]` ; `model_version` ; `retrieval_debug` réservé aux rôles techniques. Une citation est **validée** : elle doit correspondre à un chunk réellement récupéré, sinon la phrase est retirée (anti hallucination).
10. **Évaluation** — `scripts/evaluate_rag.py` sur un jeu doré de questions/réponses sourcées (≥ 50 cas cibles, dont cas « hors corpus ») :

| Métrique | Définition | Cible proposée (à valider) |
|---|---|---|
| Precision@K | Pertinents parmi les K chunks récupérés / K | ≥ 0,80 pour K=5 |
| Recall@K | Pertinents récupérés / total des pertinents annotés | ≥ 0,75 pour K=5 |
| MRR | Moyenne de `1 / rang du premier chunk pertinent` | ≥ 0,70 |
| Taux sourcé | Réponses avec ≥ 1 citation valide / réponses RAG | ≥ 0,95 |
| Taux d'hallucination | Réponses contenant une affirmation non soutenue par les chunks / réponses RAG | ≤ 2 % |
| Taux de refus pertinent | Refus corrects sur questions sans source / questions sans source | ≥ 0,90 |
| Latence | p50/p95 retrieval, génération, total | p95 < 8 s (à calibrer) |

### 3.6 Assistant conversationnel multilingue FR/EN/AR avec garde-fous médicaux

- **Langues** : détection `fr`/`en`/`ar`, instruction de répondre dans la langue de l'utilisateur, support RTL pour l'arabe dans l'UI ; le `language` est aussi stocké avec chaque message. Les citations conservent la langue de leur source et sont signalées comme telles.
- **Historique** : derniers N tours (ex. 8–12) injectés avec borne explicite en tokens ; au-delà, résumé contrôlé ou demande de nouvelle conversation. Aucune mémoire non persistée implicite.
- **Garde-fous médicaux (à implémenter dans `safety_service.py`)** :
  - mention systématique « ceci n'est pas un diagnostic et ne remplace pas un dermatologue » ;
  - refus de poser un diagnostic, de prescrire un médicament ou un dosage, et d'interpréter une image comme pathologique ;
  - signaux d'alerte (lésion qui change, saignement, douleur, infection, réaction sévère, grossesse, nourrisson) → réponse d'orientation vers un professionnel de santé, sans conseil de traitement ;
  - pas d'affirmation de causalité ou de garantie d'efficacité ; incertitude explicite quand le contexte est faible ;
  - filtre de sortie : détection des affirmations non sourcées, suppression des phrases non soutenues, refus final si le texte contient des conseils à risque ;
  - tests unitaires de chaque garde-fou (positifs et négatifs) avec cas FR/EN/AR.
- **Streaming** : optionnel (SSE), avec le même filtre de sortie appliqué avant émission des tokens.

### 3.7 Tool calling contrôlé

Registre explicite **PROPOSÉ**, aligné sur `docs/architecture/TARGET_ARCHITECTURE.md` :

`get_user_skin_profile`, `get_current_routine`, `get_ingredient_information`, `check_ingredient_conflicts`, `get_analysis_history`, `explain_skin_analysis`, `suggest_routine_improvements`.

Règles de sécurité : le LLM **demande** un outil, le backend **décide** ; validation JSON Schema des arguments ; résolution de l'utilisateur depuis le `sub` du JWT (jamais depuis un argument fourni par le modèle) ; vérification d'ownership et d'entitlement ; aucun accès direct LLM → MySQL/MongoDB ; aucun appel destructif automatique ; toute modification de routine nécessite une **confirmation utilisateur** explicite et repasse par le moteur déterministe de `routine-ms` ; journalisation de `tool_name`, `arguments_validés`, `résultat (sans PII)` et `decision`. Registre désactivable par configuration ; liste blanche d'outils par rôle.

### 3.8 Mémoire persistée par utilisateur

- Nouvelles tables proposées : `conversations(id, user_sub, title, language, created_at, updated_at, archived_at)` et `messages(id, conversation_id, role, content, language, citations_json, tool_calls_json, created_at)`, clés indexées sur `user_sub`.
- Isolation stricte : toute lecture/écriture filtrée par `sub` issu du JWT ; un test IDOR doit prouver qu'un `sub` ne peut pas lire la conversation d'un autre.
- Rétention et suppression : `DELETE /api/v1/ai/conversations/{id}` (proposé), purge à la demande, aucune donnée conversationnelle dans Prometheus/Grafana.
- Borne de contexte, exhaustivité de l'historique persisté (contrairement aux tokens en mémoire du frontend actuel, `frontend/src/lib/keycloak.ts` l.22‑24).

### 3.9 Prompt injection et filtrage

- Traitement de **tout contenu externe** (documents RAG, historique, réponses d'outils, upload) comme des **données non fiables** : délimiteurs explicites, échappement, instruction système hiérarchiquement supérieure, interdiction d'exécuter des instructions présentes dans les extraits.
- Validation d'entrée : taille maximale du message, nombre de messages, langue autorisée, détection de motifs d'injection et de tentative de révélation du prompt ; refus ou neutralisation journalisée (sans contenu brut).
- Filtrage de sortie : vérification des citations, interdiction d'URLs arbitraires générées, masquage d'informations sensibles, contrôle de la mention médicale obligatoire.
- Limites opérationnelles : rate limiting par `sub`, timeout, taille maximale du corpus injecté, désactivation des outils en mode non confirmé.
- Tests : jeu d'attaques (FR/EN/AR) avec « ignorez les instructions précédentes », injection dans un chunk RAG, tentative d'appel d'outil non autorisé, exfiltration de l'historique d'autrui.

### 3.10 Computer vision — qualité d'image, sans diagnostic inventé

- **Étape 1 (OpenCV, proposée)** : vérification de la qualité avant toute inférence — résolution minimale, netteté (variance du Laplacian), luminosité/exposition, contraste, orientation (EXIF), présence d'un visage/recadrage, détection des images floues ou tronquées. Résultat structuré `imageQuality{status, score, checks[], warnings[]}`.
- **Étape 2 (modèle, conditionnelle)** : **aucun score de peau, aucune pathologie et aucun âge de peau ne sont produits tant qu'un modèle n'a pas été audité et validé**. Si aucun modèle retenu : le service renvoie uniquement la qualité d'image et un message explicite « analyse non disponible ».
- **Audit requis avant adoption d'un modèle**, avec une fiche versionnée : nom/version/checksum, source et licence du modèle, licence et provenance du jeu de données, consentement et anonymisation, taille et distribution démographique (phototypes Fitzpatrick I–VI, genre, âge), métriques par sous-groupe, biais identifiés, limites d'usage, date de validation, responsable.
- **Garde-fou** : pas d'inférence sur mineur, consentement image explicite, stockage privé avec URLs signées et suppression effective (actuellement **MISSING** dans le dépôt). Résultat structuré attendu : `analysisId, status, imageQuality, detectedFeatures, confidence, modelVersion, limitations, explanation, recommendations, createdAt` — avec `detectedFeatures` vide et `status='QUALITY_ONLY'` tant que le modèle n'est pas validé.

### 3.11 Indicateurs d'évaluation globaux

| Famille | Indicateur | Statut | Cible proposée |
|---|---|---|---|
| RAG | Precision@5 / Recall@5 / MRR | PROPOSED | voir §3.5 |
| RAG | Taux sourcé / taux d'hallucination / refus hors corpus | PROPOSED | voir §3.5 |
| Assistant | Respect de la langue demandée (FR/EN/AR) | PROPOSED | ≥ 95 % sur jeu de test |
| Sécurité IA | Taux de blocage des injections et des demandes de diagnostic | PROPOSED | 100 % sur le jeu d'attaques |
| Outils | Appels non autorisés bloqués / modifications sans confirmation | PROPOSED | 100 % |
| Vision | Faux diagnostics produits sans modèle validé | PROPOSED | 0 |
| Fiabilité | Disponibilité du mode dégradé Ollama absent | PROPOSED | testé en CI |
| Performance | p95 latence chat / retrieval / vision | PROPOSED | à mesurer puis fixer en acceptation |
| Qualité globale | Couverture de tests `ai-service` | PROPOSED | ≥ 80 % avant livraison |
| Métier existant | Conflits `high` non persistés (binding manquant) | BROKEN | 0 après correction P0‑1 |

---

## 4. Tableau de statuts (honnêteté d'audit)

| Domaine | Élément | Statut | Preuve / chemin précis | Commentaire |
|---|---|---|---|---|
| Moteur règles | Règles AM (4) | **DONE** | `backend/routine-ms/src/ai-engine/recommendation.service.ts:30‑89` | Déterministe, lisible, testable |
| Moteur règles | Règles PM (3) | **DONE** | `.../recommendation.service.ts:105‑149` | `_skinType` ignoré : personnalisation réduite |
| Moteur règles | Base de 8 règles de conflits | **DONE** | `.../knowledge-base/ingredient-rules.ts:25‑75` | 2 règles `high` |
| Moteur règles | Détection toutes paires AM+PM | **BROKEN** | `.../conflict-detector.service.ts:31‑65` | Ignore période/concentration/doublons |
| Moteur règles | Seuils 70 / 50, SPF I‑II vs III‑VI | **PARTIAL** | `.../recommendation.service.ts:46,68,121` | Constantes en dur, non calibrées |
| Orchestration | Génération + upsert + publication `high` | **DONE** | `backend/routine-ms/src/routines/routines.service.ts:57‑113` | Une routine par `userId` |
| Orchestration | `generatedAt` (« date initiale ») | **BROKEN** | `.../routines.service.ts:94` | Réinitialisé à chaque régénération |
| Orchestration | `updateSkinType` | **BROKEN** | `.../routines.service.ts:214‑246` | Score deviné 40/65 (P1‑15) |
| Orchestration | `forwardRef` Modules/Services | **DONE** | `routines.module.ts:24`, `messaging.module.ts:31`, `routines.service.ts:37`, `analyse-consumer.service.ts:25`, `profil-consumer.service.ts:24` | Couplage circulaire, à casser pour extraction AI |
| Messaging | Binding `conflit_detecte_queue` | **BROKEN** | `backend/profil-ms/.../config/RabbitMQConfig.java:48‑55` | Correctif vital non commité (P0‑1) |
| Messaging | Producteurs Java sur exchange par défaut | **BROKEN** | `AnalyseService.java:60`, `UtilisateurService.java:68` | Messages perdus si routine-ms démarré après (P1‑1) |
| Messaging | Erreurs consommateurs loguées non relancées | **PARTIAL** | `analyse-consumer.service.ts:68‑74`, `profil-consumer.service.ts:56‑62` | Anti-boucle mais perte silencieuse, pas de DLQ |
| Données | `skinScore` | **PARTIAL** | `frontend/src/routes/analysis.tsx` via `POST /analyses` | Saisi manuellement, pas calculé |
| Tests | Tests du moteur de règles | **MISSING** | aucun fichier de test sous `backend/routine-ms/src/**` | 4 tests Java vides ailleurs |
| LLM | Service FastAPI autonome | **MISSING** → **PROPOSED** | aucun `*.py` | §3.2 |
| LLM | Ollama configurable (`OLLAMA_*`) | **MISSING** → **PROPOSED** | aucune variable dans le dépôt | §3.3 |
| LLM | Choix LangChain vs LlamaIndex | **MISSING** → **PROPOSED** | aucune dépendance | Recommandation §3.4 |
| RAG | ChromaDB / embeddings | **MISSING** → **PROPOSED** | aucune base vectorielle | §3.5 |
| RAG | Ingestion / chunking / métadonnées | **MISSING** → **PROPOSED** | aucun script | §3.5 |
| RAG | Retrieval top-K / seuils / citations | **MISSING** → **PROPOSED** | aucun code | §3.5 |
| RAG | Évaluation Precision@K / Recall@K / MRR / hallucinations | **MISSING** → **PROPOSED** | aucun jeu doré | §3.5 |
| Assistant | Chat multilingue FR/EN/AR | **MISSING** → **PROPOSED** | aucune route UI/API | §3.6 |
| Assistant | Garde-fous médicaux | **MISSING** → **PROPOSED** | aucun filtre | §3.6 |
| Assistant | Mémoire par `sub` | **MISSING** → **PROPOSED** | aucune table conversation | §3.8 |
| Sécurité IA | Tool calling contrôlé | **MISSING** → **PROPOSED** | aucun registre | §3.7 |
| Sécurité IA | Prompt injection / filtrage | **MISSING** → **PROPOSED** | aucun prompt | §3.9 |
| Vision | OpenCV qualité d'image | **MISSING** → **PROPOSED** | aucun `cv2` | §3.10 |
| Vision | Audit modèles/datasets/licences/biais | **MISSING** → **PROPOSED** | aucune fiche modèle | §3.10 |
| Vision | Pas de diagnostic inventé | **MISSING** → **PROPOSED** | pas encore de flux vision | §3.10 |
| API | Versionnage `/api/v1`, erreurs uniformes, pagination | **MISSING** → **PROPOSED** | voir `API_CONTRACTS.md` | M‑13 |
| Identité | `sub` Keycloak / `keycloakSubject` | **BROKEN** → **PROPOSED** | matching email, fallback `userId=1` | M‑09 / P1‑8 |
| RabbitMQ | Envelope + DLQ + idempotence | **MISSING** → **PROPOSED** | 3 payloads nus, aucun DLQ | M‑12 / §6 contrats |
| Observabilité | Métriques IA sans PII | **MISSING** → **PROPOSED** | Prometheus ne scrute pas routine-ms | M‑16 |

---

## 5. Choix technologiques justifiés pour un jury PFE

| Décision | Retenu | Justification défendable | Alternative écartée |
|---|---|---|---|
| Réutiliser l'existant | Spring Boot + NestJS + MySQL + MongoDB | Capital déjà fonctionnel, démonstration d'hétérogénéité maîtrisée, mission interdit de reconstruire | PostgreSQL + Prisma du cahier initial : déviation documentée (`REQUIREMENTS_TRACEABILITY.md` R‑18/R‑19) |
| Couche IA | FastAPI + Pydantic + Uvicorn | Écosystème Python naturel pour LLM/embeddings/vision, typage des contrats, tests HTTPX rapides | Étendre `routine-ms` en TypeScript : écosysème IA plus pauvre, couplage au moteur de règles |
| Inférence | Ollama local | Données de santé non transmises à un tiers, coût maîtrisé, démo hors ligne, modèles versionnables | Vertex AI/Gemini du cahier : dépendance cloud, coût, sortie des données (déviation R‑20 assumée) |
| Orchestration IA | LangChain (recommandé) | Contrôle fin du prompt, des outils et du RAG ; traçabilité des étapes pour la soutenance | LlamaIndex si l'indexation devient centrale ; réévaluation avec mesures |
| Stockage vectoriel | ChromaDB | Léger, local, API Python simple, suffisant pour un PFE ; migrable | Vector store managé : coût/dépendance prématurés |
| Sécurité des recommandations | Règles déterministes + LLM explicatif | Conflits d'ingrédients auditables et non délégués au hasard ; réponse défendable devant un jury médical | LLM seul : non reproductible, risque d'hallucination |
| Identité et droits | `sub` Keycloak + ownership backend + BFF/PKCE | Supprime le fallback Alice et les IDOR ; conforme aux exigences de la mission | Matching email et boutons masqués côté UI : illusion de sécurité |
| Fiabilité des événements | Exchange explicite + envelope + DLQ | Traçabilité, rejeu, idempotence ; indispensable pour brancher l'IA en asynchrone | Productions sur exchange par défaut et erreurs loguées : pertes silencieuses |
| Vision | OpenCV d'abord, modèle conditionnel | Mesure objective de qualité sans faux diagnostic ; audit licences/biais exigible | Modèle « prêt à l'emploi » sans fiche : refusable en soutenance |

---

## 6. Ordre de priorité recommandé

1. **P0 — avant toute évolution IA** : committer le binding `conflit_detecte_queue` (P0‑1), aligner les producteurs Java sur `skinbeauty.exchange` (P1‑1), transmettre `skinScore` dans `profil_maj_queue` (P1‑15), préserver `generatedAt` (P2‑1), sécuriser l'identité `sub` et l'ownership.
2. **P1 — socle IA** : créer `ai-service` avec configuration `OLLAMA_*`, health et mode dégradé ; définir les contrats `/api/v1/ai/**` ; écrire les tests de garde-fous.
3. **P2 — RAG** : corpus whitelisté, chunking/métadonnées, ChromaDB, retrieval seuillé avec citations, jeu doré et métriques Precision@K/Recall@K/MRR/hallucinations.
4. **P3 — Conversation et outils** : mémoire par `sub`, multilingue FR/EN/AR, registre d'outils avec confirmation, tests d'injection et IDOR.
5. **P4 — Vision** : qualité OpenCV, puis uniquement après audit modèle/dataset/licence/biais, inférence conditionnelle.

---

## 7. Sources consultées pour cet audit

- `AGENT_HANDOFF.md` (intégral, notamment §4.4‑4.5, §5, §7, §12, §13).
- `GUIDE_PROJET.md` (notamment §11 « Moteur de recommandation », §15 « Limites connues »).
- `backend/routine-ms/src/ai-engine/ai-engine.module.ts`, `recommendation.service.ts`, `conflict-detector.service.ts`, `knowledge-base/ingredient-rules.ts`.
- `backend/routine-ms/src/routines/routines.controller.ts`, `routines.service.ts`, `routines.module.ts`, `schemas/routine.schema.ts`, `dto/generate-routine.dto.ts`, `dto/update-steps.dto.ts`.
- `backend/routine-ms/src/messaging/messaging.module.ts`, `analyse-consumer.service.ts`, `profil-consumer.service.ts`, `conflict-producer.service.ts`.
- `backend/profil-ms/src/main/java/tn/esprit/microservice/profilms/controller/{Welcome,Utilisateur,Analyse,Alerte}Controller.java`, `config/RabbitMQConfig.java`, `service/{Analyse,Utilisateur}Service.java`, `messaging/AlerteConflitListener.java`, `entity/{Utilisateur,AnalyseCutanee,AlerteConflit}.java`, `dto/*.java`, `feign/RoutineClient.java`.
- `frontend/src/lib/api.ts`, `frontend/src/lib/keycloak.ts`, `frontend/vite.config.ts`.
- `docs/audit/REQUIREMENTS_TRACEABILITY.md`, `docs/architecture/TARGET_ARCHITECTURE.md` (documents de cible, non preuves d'implémentation).

**Fin de l'audit IA.**

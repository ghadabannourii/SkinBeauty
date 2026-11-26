# Architecture cible — SkinBeauty (plateforme Full Stack intelligente)

> Document d'architecture cible, établi le **2026-11-19** à partir de l'existant (`AGENT_HANDOFF.md`, `GUIDE_PROJET.md`) et de la mission de transformation.
> **L'architecture existante est conservée** ; ce document décrit l'évolution, pas un remplacement.

---

## 1. Principes directeurs

1. **Ne pas reconstruire** : les 5 microservices existants (4 Spring Boot, 1 NestJS), Eureka, Config, Gateway, Keycloak, RabbitMQ, MySQL, MongoDB, Prometheus/Grafana et le frontend TanStack Start restent en place.
2. **Ajouter un service AI autonome** : `ai-service` (FastAPI) ne dépend d'aucun microservice Java/Node au démarrage ; il communique par REST sécurisé et, si utile, par événements RabbitMQ.
3. **Séparer le déterministe du probabiliste** : le moteur de règles de `routine-ms` reste la source de vérité pour les conflits et la sécurité ; le LLM explique, il ne décide jamais seul.
4. **Identité fiable** : `sub` Keycloak est la clé d'identité ; aucun matching par email, aucun `userId=1` par défaut.
5. **Sécurité à chaque couche** : Gateway + sécurité directe des services + ownership côté backend + contrôle des outils AI.
6. **Observabilité sans données personnelles** : métriques, logs structurés et correlation IDs, jamais de conversation, photo ou donnée de santé dans les métriques.
7. **Vérifiable** : chaque évolution est accompagnée de tests et de contrats documentés.

---

## 2. Vue d'ensemble cible

```
                            ┌──────────────────────────────────────────────┐
                            │  Navigateur (HTTPS)                          │
                            │  React 19 / TanStack Start SSR / Tailwind 4  │
                            │  OIDC Authorization Code + PKCE              │
                            └───────────────────┬──────────────────────────┘
                                                │ /api/v1/**
                                   ┌────────────▼─────────────┐
                                   │  BFF / Gateway :9999     │
                                   │  JWT verify + roles      │
                                   │  cookies HttpOnly (BFF)  │
                                   │  rate limiting + CORS    │
                                   └──┬────────┬────────┬─────┘
                                      │        │        │
              lb://PROFIL-MS ─────────┘        │        └───────── lb://AI-SERVICE
              lb://ROUTINE-MS ─────────────────┘                  (REST sécurisé)
                       │                                                  │
        ┌──────────────┴──────────────┐                   ┌────────────────┴────────────────┐
        │ profil-ms :8081 (Spring)    │                   │ ai-service :8000 (FastAPI)      │
        │ - Utilisateurs + sub        │                   │ - /api/v1/ai/chat               │
        │ - Profils cutanés           │                   │ - /conversations                │
        │ - Analyses + statuts        │                   │ - /knowledge                    │
        │ - Alertes                   │                   │ - /analysis/explain             │
        │ - Entitlements (Free/Prem)  │                   │ - tools registry                │
        │ - Ownership + validation    │                   │ - safety + citations            │
        └──────┬──────────────────────┘                   └───┬───────────┬──────────────┬──┘
               │ Feign (sync)                                 │           │              │
               │                                    Ollama :11434    ChromaDB       Stockage
        ┌──────▼──────────────────────┐              (LLM + embed)    (vectors)     privé images
        │ routine-ms :3001 (NestJS)   │
        │ - moteur de règles          │
        │ - conflits (source de vérité)│◄──── validation AI ────────────────┘
        │ - routines + historique     │
        │ - suivi journalier          │
        └──────┬──────────────────────┘
               │
   ┌───────────┴──────────────────────────────────────────────────────────┐
   │ RabbitMQ — exchange `skinbeauty.exchange` (direct) + DLQ par queue   │
   │ analyse.requested / analyse.completed / analyse.failed               │
   │ routine.generated / routine.updated / ai.analysis.completed          │
   │ envelope : messageId, correlationId, timestamp, schemaVersion,       │
   │            idempotencyKey, producer, payload                         │
   └──────────────────────────────────────────────────────────────────────┘

   Infra conservée : Eureka :8761 · Config :8888 · Keycloak :8099 (realm SkinBeautyRealm)
   MySQL :3308 (profil_db) · MongoDB :27017 (routine-db) · Prometheus :9090 · Grafana :3000
   Ajoutés : ai-service :8000 · Ollama :11434 (interne) · ChromaDB :8000 (interne)
```

---

## 3. Évolution par composant

### 3.1 Frontend (conservé, restructuré)

- TanStack Start/React 19 conservés. Réorganisation progressive en `components/`, `features/`, `routes/`, `services/`, `hooks/`, `schemas/`, `types/`, `lib/`, `layouts/`, `i18n/`.
- **Toutes les routes API passent par la Gateway** (`/api/v1/**`) ; suppression des proxy directs vers 8081/3001 dans `vite.config.ts` une fois la Gateway prête.
- Auth : Authorization Code + PKCE via Keycloak, session via BFF/cookies HttpOnly Secure SameSite (ou token en mémoire + refresh documenté comme risque résiduel si BFF non retenu).
- Route guards (`beforeLoad`) + vérification backend systématique.
- Design system beige/crème/vert sauge/olive, typographie élégante, animations discrètes, i18n FR/EN/AR (RTL), thèmes light/dark/system persistés.
- Pages cibles : landing, auth, onboarding, dashboard, analyses, historique, routine AM/PM (DnD persistant), ingredient explorer, AI assistant, notifications, profil/paramètres, abonnements, admin.

### 3.2 Gateway (conservée, étendue)

- Routes existantes inchangées ; ajout `Path=/api/v1/**` vers `lb://AI-SERVICE` (et profil/routine versionnés).
- JWT : mêmes issuer/JWKS ; correction de la matrice (`PUT`/`DELETE /routines/**` → permission explicite).
- Ajout : rate limiting, CORS restrictif, propagation d'un `X-Correlation-Id`, gestion uniforme 401/403, busting du cache Swagger via route dédiée.
- Si BFF retenu : échange cookie ↔ JWT à la Gateway (ou middleware BFF dédié), avec CSRF adapté.

### 3.3 profil-ms (conservé, enrichi)

- `Utilisateur.keycloakSubject` (unique, non null après migration) ; endpoint `GET /api/v1/me/profile` résolu depuis le JWT (jamais depuis un paramètre client).
- Profil cutané enrichi : Fitzpatrick, sensibilités, allergies, objectifs, problèmes, préférences, consentement image, `lastUpdatedAt` — validé côté serveur, champs sensibles non exposés inutilement.
- `AnalyseCutanee` : `status` (PENDING/PROCESSING/COMPLETED/FAILED), `analysisType` (RULE_BASED / VISION_MODEL), `source`, `modelVersion`, `confidence`, `explanations`, `recommendations`, `imageRefs` sécurisées.
- Alertes : `read`, filtres sévérité, pagination, suppression.
- Sécurité directe (Spring Security Resource Server) + ownership sur chaque endpoint ; admin ne lit pas les données privées par défaut.
- Transactions, index, DTO séparés, logs structurés, gestion d'erreurs uniforme.
- Entitlements Free/Premium backend (jamais de rôle frontend pour les droits).

### 3.4 routine-ms (conservé, enrichi)

- Moteur de règles déterministe conservé et testé ; enrichissement : Fitzpatrick, objectifs, sensibilités, allergies, type de peau, score, historique, actifs déjà utilisés.
- Collections ajoutées : `RoutineHistory`, `RoutineActivity`, `RoutineGenerationLog`, `IngredientConflictLog`, `RoutineDailyProgress` (userId, routineId, date, period, stepId, completed, completedAt).
- Ordre des étapes réellement persisté (drag-and-drop), activation/désactivation, régénération contrôlée.
- Catalogue d'ingrédients enrichi : synonymes, catégories, compatibilités, sévérité, explication, recommandation, source documentaire, version de règle.
- **Toute suggestion AI est revalidée par le moteur déterministe avant exposition.**
- Auth/ownership NestJS (guards + JWT) ; tests Jest/Supertest.

### 3.5 ai-service (nouveau)

- FastAPI + Pydantic + Uvicorn, Python 3.11+, structure `app/{core,api/v1,schemas,services,repositories,models,tools,workers}`.
- **Ollama** : `OLLAMA_BASE_URL`, `OLLAMA_CHAT_MODEL`, `OLLAMA_EMBEDDING_MODEL`, `OLLAMA_TIMEOUT` ; health check, vérification des modèles, retry limité, mode dégradé ; aucun téléchargement automatique à la requête ; script `check_ollama.py`.
- **RAG** : ingestion (`scripts/ingest_documents.py`) → validation type/taille → extraction → nettoyage → dédup → chunking → métadonnées obligatoires → embeddings Ollama → ChromaDB → retrieval (top-K, similarity threshold, filtres, dédup) → prompt avec sources → réponse + citations + limites ; évaluation `scripts/evaluate_rag.py` (Precision@K, Recall@K, MRR, taux sourcé, hallucinations, latence).
- **Assistant** : conversations persistantes par `sub`, multilingue FR/EN/AR selon modèle, historique, suppression, streaming si supporté, mentions « ne remplace pas un dermatologue ».
- **Tool calling** : registre explicite (`get_user_skin_profile`, `get_current_routine`, `get_ingredient_information`, `check_ingredient_conflicts`, `get_analysis_history`, `explain_skin_analysis`, `suggest_routine_improvements`) ; le LLM demande, le backend vérifie identité/permissions/arguments/ownership ; aucune action destructive automatique ; modification de routine nécessite confirmation utilisateur ; aucun accès direct LLM → MySQL/MongoDB.
- **Vision** : OpenCV pour qualité/orientation/redimensionnement/validité ; audit des modèles et licences ; si aucun modèle validé → résultat de qualité d'image uniquement, sans score/pathologie inventé ; résultat structuré `analysisId, status, imageQuality, detectedFeatures, confidence, modelVersion, limitations, explanation, recommendations, createdAt`.
- **Sécurité AI** : validation prompts, prompt injection traité comme données non fiables (document RAG inclus), rate limiting, timeouts, logs sans secrets, filtrage sorties, PII minimisée, ownership.

### 3.6 Données

| Store | Contenu | Évolution |
|---|---|---|
| MySQL `profil_db` | utilisateurs, profils, analyses, alertes, entitlements, consentements | `keycloakSubject` unique, statuts/type d'analyse, index, migration non destructive |
| MongoDB `routine-db` | routines, historique, activité, suivi journalier, logs | collections d'audit, ordre persistant |
| ChromaDB | vecteurs des documents RAG | métadonnées + références source obligatoires |
| Stockage privé | images faciales | consentement, URLs signées, suppression effective |

Cohérence inter-stores par événements + idempotence, pas par transaction distribuée.

### 3.7 RabbitMQ

- Exchange `skinbeauty.exchange` utilisé par **tous** les producteurs (correction des `convertAndSend(queue, payload)` Java).
- Envelope standard : `messageId`, `correlationId`, `timestamp`, `schemaVersion`, `idempotencyKey`, `producer`, `payload`.
- DLQ par queue, retry limité avec backoff, messages invalides routés vers DLQ avec raison, monitoring de la profondeur des files.
- Événements existants conservés + nouveaux événements `skin.analysis.*`, `routine.*`, `ai.analysis.completed`.

### 3.8 Observabilité

- Prometheus : corriger les 2 cibles mortes (Actuator Prometheus sur eureka/config), ajouter `routine-ms` (`/metrics` custom) et `ai-service` (`/metrics` Prometheus client).
- Grafana : dashboards documentés par service (dont AI : latence LLM, retrieval, taux d'erreurs Ollama, files RabbitMQ).
- Logs JSON structurés avec `correlationId` propagué Gateway → services → AI.
- **Interdiction** d'exporter contenu conversationnel, images ou données personnelles dans les métriques/logs.

---

## 4. Décisions technologiques et justifications (jury PFE)

| Décision | Justification |
|---|---|
| Conserver Spring Boot + NestJS | Capital existant, séparation claire profil (JPA/transactionnel) vs routine (documentaire/règles), démonstration de compétences microservices hétérogènes |
| Ajouter FastAPI | Meilleur écosystème Python pour LLM/embeddings/vision, démarrage rapide, typage Pydantic, tests HTTPX |
| Ollama local vs Vertex AI | Données de santé non envoyées à un tiers, coût nul en dev, reproductibilité, démontrable hors ligne |
| LangChain (recommandé) vs LlamaIndex | LangChain choisi pour le contrôle fin du prompt, des tools et du RAG ; LlamaIndex reste pertinent si l'indexation devient le point central (à réévaluer) |
| ChromaDB | Léger, local, suffisant pour le PFE, API Python simple ; migrable vers un vector store managé |
| Règles déterministes + LLM | Sécurité des conflits d'ingrédients non déléguée au modèle ; explication et pédagogie déléguées au LLM ; auditable et défendable |
| MySQL + MongoDB (vs PostgreSQL cahier) | Décision de conservation de l'existant ; cohérence par événements, documentée comme déviation |
| PKCE/BFF | Évite ROPC et tokens dans `localStorage` ; cookies HttpOnly réduisent le risque XSS |

---

## 5. Migration et risks

| Étape | Action | Risque | Mitigation |
|---|---|---|---|
| 1 | Fusionner `backend+fastAPI` dans `main` | Perte de correctifs | Déjà commités/poussés sur la branche ; pas de commande destructive, fusion sur décision utilisateur |
| 2 | Ajouter `keycloakSubject` + migration des 4 profils seed | Doublons / données écrasées | Migration idempotente, backfill par email **une seule fois**, contrainte unique après backfill |
| 3 | Basculer le front sur la Gateway | 401 issuer | Token obtenu via le même issuer ; tests E2E |
| 4 | Introduire Ollama/Chroma | Démarrage long, disque | Profils Compose, healthchecks, pas de téléchargement auto |
| 5 | RAG sur documents | Contenus non fiables | Whitelist de sources, métadonnées, traitement comme données, évaluation |
| 6 | Vision | Faux diagnostic | Pas de pathologie sans modèle validé et licence documentée |

---

## 6. Critères d'acceptation de l'architecture cible

- [ ] Frontend compilable, routes protégées, identité `sub`, aucun fallback Alice.
- [ ] APIs sécurisées directement, ownership vérifié, tests IDOR/401/403.
- [ ] RabbitMQ : un seul exchange producteur/consommateur, DLQ, envelope, tests.
- [ ] FastAPI opérationnel avec Ollama configurable et mode dégradé testé.
- [ ] RAG ingère et récupère réellement des documents, citations non fabriquées, évaluation mesurée.
- [ ] Assistant isole les conversations, outils contrôlés, garde-fous médicaux testés.
- [ ] CI `ci.yml` verte, tests réels dans les 4 stacks, coverage cible.
- [ ] Compose inclut AI/Ollama/Chroma avec volumes persistants et profils.
- [ ] Documentation technique complète et honorable sur les limites.

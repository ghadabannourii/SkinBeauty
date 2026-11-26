# Feuille de route d'implémentation — SkinBeauty / DeepSkyn

> Établie le **2026-11-19** à partir de la mission de transformation et de l'audit du dépôt.
> Ce document est **évolutif** : le statut de chaque phase est mis à jour au fur et à mesure des livraisons, avec un lien vers son rapport de phase.
>
> Documents de référence : `docs/audit/REQUIREMENTS_TRACEABILITY.md` (matrice des exigences), `docs/architecture/TARGET_ARCHITECTURE.md` (architecture cible), `docs/architecture/API_CONTRACTS.md` (contrats).

---

## 1. Règles de progression

1. **Aucune reconstruction arbitraire** : les microservices, ports et noms de service existants sont conservés ; toute modification de contrat est documentée dans `API_CONTRACTS.md`.
2. **Ne pas détruire le travail existant** : interdiction de `git reset --hard`, `git clean`, `git checkout .` ; aucun lockfile supprimé ; `frontend/src/routeTree.gen.ts` jamais édité directement.
3. **Porte de sortie de phase** : aucune erreur critique de **compilation**, de **sécurité** ou de **tests** ne reste non résolue. Si une porte échoue, la phase suivante ne démarre pas.
4. **Preuve avant statut** : une fonctionnalité passe en `DONE` dans la matrice de traçabilité uniquement si code + persistance + test automatisé + documentation sont présents.
5. **Tests réels** : pas de `contextLoads()` vide compté comme test métier ; pas de `continue-on-error` masquant un échec ; pas de couverture triché par exclusions abusives.

### Modèle de rapport de phase (à produire pour chacune des 8 phases)

Chaque phase se termine par un rapport contenant **obligatoirement** les 7 rubriques suivantes :

| # | Rubrique | Contenu attendu |
|---|---|---|
| 1 | Fichiers créés | Liste exhaustive des nouveaux fichiers |
| 2 | Fichiers modifiés | Liste des fichiers existants touchés, avec raison |
| 3 | Tests exécutés | Commandes exactes et environnement (ex. `npm test -- --run`, `mvn test`, `pytest -q`) |
| 4 | Résultats | Pass/fail, nombre de tests, couverture mesurée |
| 5 | Problèmes rencontrés | Erreurs, déviations, décisions prises |
| 6 | Risques résiduels | Ce qui reste non vérifié ou différé, avec justification |
| 7 | Vérification des régressions | Commandes de contrôle et constat (build, tests des phases précédentes, `git diff --check`) |

---

## 2. Vue d'ensemble des phases

| Phase | Objectif | Dépend de | Statut | Rapport |
|---|---|---|---|---|
| 1 | Audit et stabilisation | — | **DONE** | `docs/implementation/PHASE_1_REPORT.md` |
| 2 | Backend métier (profil-ms + routine-ms + RabbitMQ) | 1 | **DONE** | `docs/implementation/PHASE_2_REPORT.md` |
| 3 | Service FastAPI + Ollama | 1, 2 (contrats) | **PARTIAL** — FastAPI/exceptions/tests DONE ; aucun appel Ollama réel | `docs/AI_EVALUATION_REPORT.md` |
| 4 | Pipeline RAG | 3 | **PARTIAL** — ingestion/retrieval/citations testés ; P@5 0,500 et refus 0,000 sur 8 cas, cibles non validées | `docs/AI_EVALUATION_REPORT.md` |
| 5 | Assistant AI + tool calling + mémoire | 3, 4 | **PARTIAL** — 7 outils read-only, 164 tests ; mémoire SQLite persistée (mono-instance), UI branchée en phase 10 et UX vision sûre en phase 11 | `docs/AI_EVALUATION_REPORT.md`, `docs/implementation/PHASE_11_REPORT.md` |
| 6 | Computer Vision | 3 | **PARTIAL** — `QUALITY_ONLY` sans diagnostic ; aucun modèle audité | `docs/AI_EVALUATION_REPORT.md` |
| 7 | Frontend complet | 1, 2, 3, 5, 6 | **PARTIAL** — auth/ownership/UI de données réelles OK, PKCE vérifié, chatbot `/chat` branché ; BFF et Playwright absents | `docs/FINAL_IMPLEMENTATION_REPORT.md`, `docs/implementation/PHASE_10_REPORT.md` |
| 8 | DevOps, monitoring, documentation finale | Toutes | **PARTIAL** — `ci.yml` exécuté sur GitHub (run `44638826563` : **9/9 jobs verts**, 0 vulnérabilité) + profil Compose IA désormais démarrable + docs finales ; monitoring incomplet (OPS-02) | `docs/FINAL_IMPLEMENTATION_REPORT.md`, `docs/TEST_REPORT.md` §6 |
| 9 | Durcissement E2E full-stack | 7, 8 | **DONE pour le périmètre visé** — inscription PKCE réelle, issuer allowlist, ordre/progression persistés, CORS | `docs/implementation/PHASE_9_REPORT.md` |
| 10 | Chatbot persistant + route IA Gateway | 5, 9 | **DONE pour le périmètre visé** — SQLite par `sub`, archive/cascade, route `order=0`, UI `/chat`, redémarrage vérifié ; Ollama/RAG réels restants | `docs/implementation/PHASE_10_REPORT.md` |

---

## 3. Détail des phases

### Phase 1 — Audit et stabilisation

**Objectifs**
- Vérifier l'état Git et protéger les 3 correctifs non commités : `RabbitMQConfig.java` (binding `conflit_detecte_queue`), `AnalyseCutanee.java` (`FetchType.EAGER`), `routine-ms/src/config/eureka.config.ts` (`SERVICE_HOST`/`SERVICE_IP`).
- Produire les 9 documents d'audit/architecture/roadmap.
- Réparer la CI cassée : générer et committer `backend/routine-ms/package-lock.json`, supprimer le `continue-on-error` qui masque les échecs.
- Corriger les défauts critiques d'identité et de sécurité qui bloquent les phases suivantes : suppression du `userId=1` implicite, visionnage par `sub`, protection directe minimale des services, CORS restrictif.
- Vérifier la configuration Docker (`docker-compose.yml` racine, 12 services) sans changer les ports existants.
- Créer les premiers tests réels (un test par correctif critique).

**Livrables**
- `docs/audit/{FRONTEND,BACKEND,AI,SECURITY,CI_CD,REQUIREMENTS_TRACEABILITY}.md`
- `docs/architecture/{TARGET_ARCHITECTURE,API_CONTRACTS}.md`
- `docs/implementation/IMPLEMENTATION_ROADMAP.md`
- Lockfile `backend/routine-ms/package-lock.json`
- Tests de non-régression sur les correctifs protégés

**Tests de porte**
- `git diff --check`
- `npm ci` dans `backend/routine-ms` (reproductibilité)
- Tests unitaires ciblés sur les correctifs (RabbitMQ binding, EAGER fetch, config eureka)

---

### Phase 2 — Backend métier

**Objectifs**
- **profil-ms** : `keycloakSubject` unique + migration non destructive, `GET /api/v1/me/profile`, profil cutané enrichi (Fitzpatrick, sensibilités, allergies, objectifs, préférences, consentement, `lastUpdatedAt`), analyses avec `status`/`analysisType`/`modelVersion`/`confidence`/`explanations`/`imageRefs`, alertes lues + filtres + pagination, DTO séparés, validation, transactions, index, logs structurés, ownership systématique.
- **routine-ms** : moteur de règles enrichi (Fitzpatrick, objectifs, sensibilités, allergies, score, historique, actifs utilisés), ordre des étapes persisté, activation/désactivation, `RoutineHistory`, `RoutineActivity`, `RoutineGenerationLog`, `IngredientConflictLog`, `RoutineDailyProgress`, catalogue d'ingrédients (synonymes, catégories, sévérité, sources, version de règle).
- **RabbitMQ** : exchange `skinbeauty.exchange` unique, envelope (`messageId`, `correlationId`, `timestamp`, `schemaVersion`, `idempotencyKey`), DLQ, retry limité, converter du listener, tests de publication/réception.
- Sécurité directe des deux services (JWT Resource Server / guards NestJS), admin sans accès automatique aux données privées.

**Tests de porte**
- JUnit 5 + Mockito + Spring Boot Test (services, controllers, validation, ownership, 400/401/403/404, Feign, RabbitMQ)
- Jest + Supertest (services, contrôleurs, DTO, persistance, conflits, historique)
- Testcontainers si disponible ; sinon documentation de la limitation

---

### Phase 3 — FastAPI et Ollama

**Objectifs**
- Créer `ai-service/` avec l'arborescence convenue (`app/{core,api/v1,schemas,services,repositories,models,tools,workers}`, `knowledge_base/`, `tests/`, `scripts/`).
- Configuration Pydantic : `OLLAMA_BASE_URL`, `OLLAMA_CHAT_MODEL`, `OLLAMA_EMBEDDING_MODEL`, `OLLAMA_TIMEOUT`, retry limité, health check, vérification des modèles (`scripts/check_ollama.py`), mode dégradé.
- Endpoints `/api/v1/ai/health`, `/api/v1/ai/chat` (socle), gestion d'erreurs uniforme, validation Pydantic, JWT ou identité de service vérifiée, aucun `userId` libre dans le body.
- Dockerfile, `.env.example`, `requirements.txt`, `pytest.ini`, README du service.

**Tests de porte**
- Pytest + HTTPX : health, configuration, Ollama disponible/indisponible, timeout, validation Pydantic, erreurs 401/403
- Ollama systématiquement mocké en CI (aucun téléchargement de modèle)

---

### Phase 4 — RAG

**Objectifs**
- Pipeline d'ingestion : validation type/taille, extraction texte, nettoyage, dédup, chunking, métadonnées obligatoires, embeddings, stockage ChromaDB, références sources.
- Retrieval : validation question, détection langue, embedding, top-K configurable, similarity threshold, filtres, classement, dédup, détection de contexte insuffisant.
- Génération documentée : prompt ancré sur le contexte, refus d'inventer si sources insuffisantes.
- Citations non fabriquées (titre, extrait, URL, score, limites).
- `scripts/evaluate_rag.py` : Precision@K, Recall@K, MRR, pertinence, taux sourcé, hallucinations observées, latence ; dataset Q/R validé.

**Tests de porte**
- Unitaires : chunking, dédup, métadonnées, retrieval, seuil, citations, absence de sources
- Intégration séparée et explicitement configurée pour Ollama/Chroma réels

---

### Phase 5 — Assistant AI

**Objectifs**
- Conversations persistantes par `sub` : création, listage, lecture, suppression, isolation stricte.
- Contexte utilisateur minimal et validé côté backend (jamais de `userId` injecté par le frontend).
- Tool calling contrôlé : registre explicite, vérification identité/permissions/arguments/ownership, aucune action destructive automatique, confirmation utilisateur pour modification de routine, aucun accès LLM → MySQL/MongoDB.
- Garde-fous médicaux : pas de diagnostic, pas de prescription, pas d'invention de référence, orientation vers un professionnel en cas de symptômes préoccupants ; multilingue FR/EN/AR selon modèles.
- Streaming si supporté, indicateur de génération, sources affichées.

**Tests de porte**
- Prompt injection, filtrage de sortie, ownership, isolation des conversations, tool calling non autorisé, rate limiting

---

### Phase 6 — Computer Vision

**Objectifs**
- Upload sécurisé 1–5 images : formats, taille, dimensions, corruption, EXIF, flou, éclairage, visage non détecté, consentement, stockage privé, URLs temporaires, suppression effective.
- `vision_service.py` : lecture, validation, orientation, redimensionnement, normalisation, contrôle qualité, détection de doublons.
- Audit des modèles/datasets disponibles légalement : licence, domaine, classes, performances, biais, tons de peau. Si aucun modèle validé : résultat de **qualité d'image uniquement**, sans score ni pathologie inventée.
- Résultat structuré : `analysisId`, `status`, `imageQuality`, `detectedFeatures` conditionnels, `confidence`, `modelVersion`, `limitations`, `explanation`, `recommendations`, `createdAt`.

**Tests de porte**
- Upload valide/invalide, image trop volumineuse, image corrompue, orientation EXIF, absence de diagnostic non justifié

---

### Phase 7 — Frontend

**Objectifs**
- Design system beige/crème/vert sauge/olive, branding SkinBeauty uniforme, animations discrètes, responsive.
- Architecture `components/`, `features/`, `routes/`, `services/`, `hooks/`, `schemas/`, `types/`, `lib/`, `layouts/`, `i18n/` ; services API typés centralisés, TanStack Query, Zod.
- Parcours complets : landing, auth (PKCE, logout, 401/403), onboarding 9 étapes, dashboard (données réelles + états loading/empty/error/offline), analyse 13 étapes, historique avec comparaison, routine AM/PM (DnD persistant + cases cochées persistées + historique), ingredient explorer, assistant (sources + mention non-médicale), notifications persistées, profil/paramètres (FR/EN/AR RTL, thèmes), abonnements (entitlements backend), administration sécurisée.
- Suppression des proxy Gateway-contournants dans `vite.config.ts` ; aucune donnée fictive présentée comme réelle.

**Tests de porte**
- Vitest + RTL (composants, formulaires, validation, guards, états API, persistance, permissions, citations)
- Playwright E2E : connexion, onboarding, dashboard, upload, analyse, routine, assistant, déconnexion
- Coverage Vitest configurée, seuil initial réaliste puis augmenté

---

### Phase 8 — DevOps et validation finale

**Objectifs**
- `docker-compose.yml` : `ai-service`, `ollama`, `chroma`, volumes persistants, healthchecks, dépendances, réseaux, profils (avec IA / sans IA / dev), aucun port exposé inutilement.
- `.github/workflows/ci.yml` : triggers push/PR sur `main` et `develop`, jobs indépendants frontend/profil-ms/routine-ms/ai-service/docker/security, caches npm/Maven/pip, versions d'actions explicites, secrets via GitHub Actions, aucun `continue-on-error`.
- Prometheus : corriger cibles mortes, ajouter routine-ms et ai-service ; Grafana : dashboards documentés ; logs structurés + correlation IDs ; aucune donnée personnelle dans les métriques.
- Documentation finale : `README.md`, architecture, `docs/ai/*`, `docs/security/SECURITY.md`, `docs/testing/TEST_STRATEGY.md`, `docs/devops/CI_CD.md`, `docs/deployment/DEPLOYMENT.md`, et les 6 rapports finaux.

**Tests de porte**
- `docker compose config` valide, builds des 5 images, `ci.yml` verte, `git diff --check`, matrice de traçabilité mise à jour

---

## 4. Livrables finaux (check-list)

- [ ] `FINAL_IMPLEMENTATION_REPORT.md`
- [ ] `REQUIREMENTS_TRACEABILITY.md` mis à jour avec preuves
- [ ] `TEST_REPORT.md`
- [ ] `SECURITY_REPORT.md`
- [ ] `AI_EVALUATION_REPORT.md`
- [ ] `DEPLOYMENT_GUIDE.md`

---

## 5. Registre des décisions prises pendant l'audit

| Date | Décision | Raison |
|---|---|---|
| 2026-11-19 | Conserver Spring Boot, NestJS, MySQL, MongoDB, JPA, Mongoose | Mission : ne pas reconstruire l'existant |
| 2026-11-19 | Ajouter FastAPI + Ollama local au lieu de Vertex AI Gemini | Souveraineté des données de santé, coût, démontrabilité hors ligne |
| 2026-11-19 | LangChain recommandé plutôt que LlamaIndex | Contrôle fin prompt/tools/RAG adapté au PFE |
| 2026-11-19 | Moteur de règles source de vérité, LLM limité à l'explication | Sécurité des conflits auditable |
| 2026-11-19 | Cahier PDF extrait via `pdftotext -layout` | Lecture directe du PDF non supportée par le modèle |

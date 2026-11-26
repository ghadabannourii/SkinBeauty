# IMPLEMENTATION_PLAN — DeepSkyn / SkinBeauty

> Plan établi après la Phase 1, mis à jour le **26 novembre 2026** après la vague de complétion. Statuts cibles : `IMPLEMENTED` uniquement après code + persistance + gestion d'erreur + tests exécutés + documentation.
> Ordre imposé par la mission : sécurité → auth/permissions → onboarding/profil → analyses → dashboard/historique → routines → conflits → chatbot → abonnement/paiement → administration → IA/RAG → tests → CI → documentation.
> Aucun statut n'est promu sur la seule existence d'un fichier : les éléments dépendant de clés, d'un provider, d'un SMTP ou d'un modèle restent `PARTIALLY_IMPLEMENTED` ou `NEEDS_VALIDATION`.

## 1. P0 — Critique

| ID | Tâche | État courant | Preuve / reste à faire |
|---|---|---|---|
| P0-01 | Webhook de paiement signé HMAC-SHA256, constant-time, idempotent par `eventId`, montant/devise vérifiés côté serveur | `IMPLEMENTED` (sandbox + Stripe mocké) | `BillingSecurityTests` (11) et `StripeBillingTests` (7) verts ; webhook Stripe live `NEEDS_VALIDATION` |
| P0-02 | Aucune activation Premium depuis la page de succès frontend ; entitlement dérivé d'un abonnement actif et non expiré | `IMPLEMENTED` | `checkout` crée `PENDING` ; `subscription.premium` calculé serveur ; `/subscription` sans activation locale, `subscription.test.tsx` |
| P0-03 | Garde-fous IA maintenus : pas de diagnostic, pas de score inventé, question non interprétée | `IMPLEMENTED` | `QUALITY_ONLY`, `NOT_INTERPRETED`, 203 tests Pytest verts |
| P0-04 | Contrat RabbitMQ producteurs Java ↔ consommateurs NestJS | `IMPLEMENTED` | `skinbeauty.exchange` + routing keys explicites ; `RabbitMQPublisherContractTests` (2) |
| P0-05 | Lectures de fichiers bornées avant validation de taille | `IMPLEMENTED` | `test_upload_limits.py` (4) : nombre et `size` vérifiés avant lecture |
| P0-06 | Identifiants de démonstration versionnés et ports hôte larges | `PARTIALLY_IMPLEMENTED` | Secrets externalisés vers `.env.example`/`.env` (gitignoré), valeurs fictives en CI ; ports hôte encore larges, à restreindre à la Gateway |
| P0-07 | TLS/HSTS absent | `MISSING` | Certificat, redirection HTTPS et en-têtes sur la Gateway |
| P0-08 | CI : validation Compose du profil AI, alignement JDK, jobs BFF/Playwright | `PARTIALLY_IMPLEMENTED` | Corrections locales exécutées (PyYAML + `config --quiet` ×2) ; exécution GitHub live à examiner |
| P0-09 | Session persistante après F5 via BFF et cookie opaque | `PARTIALLY_IMPLEMENTED` | `backend/bff-service` livré, 10 tests Jest verts, flag `VITE_BFF_URL` ; store en mémoire et realm Keycloak réel non validés |
| P0-10 | Checkout Stripe et activation par webhook vérifié | `PARTIALLY_IMPLEMENTED` | Adaptateur serveur et vérification HMAC testés avec `HttpClient` mocké ; `503 PROVIDER_NOT_CONFIGURED` sans clés ; compte TEST et endpoint webhook à fournir |

## 2. P1 — Exigences obligatoires manquantes

| ID | Tâche | État courant | Preuve / reste à faire |
|---|---|---|---|
| P1-01 | Catalogue des plans, statut abonnement, historique paiements, annulation du renouvellement | `IMPLEMENTED` | Routes `/api/v1/billing/**` + tests service ; `subscription.tsx`, `subscription.test.tsx`, `api.test.ts` |
| P1-02 | Administration abonnements/paiements (rôle admin) | `IMPLEMENTED` | `/api/v1/admin/billing/**` protégé + test de rôle ; listings branchés dans `routes/admin.tsx`, `-admin.test.tsx` (5) ; KPI dérivés des endpoints réels |
| P1-03 | Page abonnement frontend + statut Premium | `IMPLEMENTED` | `subscription.tsx` : plans serveur, statut, checkout `planCode` seul, annulation, historique, états vides/erreur ; modes sandbox et Stripe derrière `VITE_BILLING_PROVIDER` |
| P1-04 | Onboarding canonique : une seule porte d'entrée, champs indispensables persistés | `PARTIALLY_IMPLEMENTED` | `RequireAuth.tsx` + `onboarding.tsx` ; allergies/objectifs/consent non persistés |
| P1-05 | Profil : brancher `meApi.updateProfile` sur le formulaire personnel au lieu de `localStorage` | `IMPLEMENTED` | `settings.tsx` : nom/prénom/Fitzpatrick via `PATCH /api/v1/me/profile` ; préférences d'interface locales explicitement séparées ; test client `api.test.ts` |
| P1-06 | Image analysis : conserver `QUALITY_ONLY`, documenter l'absence de modèle validé | `PARTIALLY_IMPLEMENTED` | garde-fous vérifiés ; stockage signé optionnel testé avec secret factice ; modèle dermatologique absent et bucket MinIO non provisionné |
| P1-07 | Google OAuth, reset password, vérification email | `PARTIALLY_IMPLEMENTED` | Bouton derrière `VITE_GOOGLE_SSO_ENABLED` et lien de récupération ajoutés ; IdP Google et SMTP Keycloak à fournir ; vérification email toujours `MISSING` |
| P1-08 | Ajout/suppression d'étapes de routine avec recalcul des conflits | `IMPLEMENTED` | `POST`/`DELETE /routines/user/:userId/steps`, réindexation, ownership ; `steps-mutation.integration.spec.ts` et API client/UI |

## 3. P2 — Qualité et fiabilité

| ID | Tâche | État courant | Preuve / reste à faire |
|---|---|---|---|
| P2-01 | `/ready` + strict configurable | `IMPLEMENTED` | `/api/v1/ai/ready` : 503 si dépendance manquante ; `test_readiness.py` (2) |
| P2-02 | Rate limiting par `sub` sur `/chat` et `/vision/analyze` | `IMPLEMENTED` | Fenêtre glissante, 429 `RATE_LIMITED`, garde-fou production ; `test_rate_limit.py` (9) + `test_rate_limit_redis.py` (Redis optionnel). Reste : quotas non différenciés Premium |
| P2-03 | Alertes : « marquer comme lu » / « tout marquer comme lu » câblés | `PARTIALLY_IMPLEMENTED` | Client + mutations câblés, tests API (2) ; préférences encore locales |
| P2-04 | Analyse : axe temporel basé sur `dateAnalyse`, états vides/erreur réels | `PARTIALLY_IMPLEMENTED` | `buildAnalysisChartData` testé (2) ; états d'erreur de la page à compléter |
| P2-05 | Accessibilité : `lang="fr"`, menu mobile, boutons imbriqués, DnD clavier | `PARTIALLY_IMPLEMENTED` | À valider |
| P2-06 | Jeu doré RAG ≥ 50 cas, filtres `language`/`version`, MMR | `NEEDS_VALIDATION` | 50 cas écrits dans `golden_dataset.json` ; P@5 ≥ 0,700 et Refus ≥ 0,500 non mesurés sans Ollama/Chroma réels |
| P2-07 | Migration SQL versionnée pour `keycloak_subject` et tables billing | `PARTIALLY_IMPLEMENTED` | Flyway V1–V3 ajoutés et tests du fallback Resilience4j verts ; exécution sur MySQL réel `NEEDS_VALIDATION` |
| P2-08 | Limiteur distribué et stockage d'images signé | `PARTIALLY_IMPLEMENTED` | Client Redis et URLs HMAC 1 h testés avec mocks ; intégration Redis/MinIO réelle `NEEDS_VALIDATION` |

## 4. P3 — Extensions avancées

| ID | Tâche | État courant | Preuve / reste à faire |
|---|---|---|---|
| P3-01 | UI admin large : plans, abonnements, paiements, logs, paramètres | `PARTIALLY_IMPLEMENTED` | Dashboard `/admin` livré avec KPI et listings réels et testé ; plans, logs, suspension et paramètres absents |
| P3-02 | UI RAG : ingestion, statut des jobs, sources, citations | `MISSING` | admin only |
| P3-03 | Notifications avancées (rappels, préférences, livraison) | `MISSING` | nécessite un modèle de rappel serveur |
| P3-04 | Observabilité : dashboards Grafana, alertes DLQ, métriques Ollama | `PARTIALLY_IMPLEMENTED` | 3 dashboards provisionnés et validés comme JSON ; scrape/alertes live non prouvés |
| P3-05 | Validation Ollama/Chroma réels avec modèles téléchargés | `NEEDS_VALIDATION` | environnement externe requis |
| P3-06 | Parcours E2E Playwright en CI | `NEEDS_VALIDATION` | 5 specs écrites et job CI ajouté ; navigateurs et services non disponibles ici |
| P3-07 | Couverture frontend globale ≥ 60 % | `NEEDS_VALIDATION` | 63,82 % statements mesurés sur les 4 fichiers instrumentés seulement |

## 5. Dépendances externes bloquantes (à arbitrer)

1. **Stack CDC** (PostgreSQL/Prisma/Vertex AI/Cloud Storage/Konnect) vs architecture existante : conservation proposée, à valider par le jury.
2. **Provider de paiement** : adaptateur Stripe livré mais `503 PROVIDER_NOT_CONFIGURED` sans `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` ; compte TEST et webhook à fournir.
3. **Google OAuth / reset password / email verification** : configuration Keycloak (IdP) et SMTP à fournir.
4. **Modèle de vision validé** : aucun modèle dermatologique audité → `QUALITY_ONLY` maintenu, pas de simulation.
5. **Infrastructure** : Redis/MinIO (optionnels, testés avec mocks), volumes chiffrés (LUKS), certificat TLS/HSTS et secrets de production à provisionner hors dépôt.
6. **Identifiants UC-16..25 / UC-42..49 / UC-73..79** : absents du dépôt ; remappage documenté dans `docs/CDC_TRACEABILITY.md` sur les exigences réelles `R-*`/`M-*`.

## 6. Règles de promotion de statut

Un module passe en `IMPLEMENTED` seulement si : parcours bout en bout exécuté + persistance vérifiée + gestion d'erreur + test automatisé + documentation mise à jour. Sinon : `PARTIALLY_IMPLEMENTED`, `NEEDS_VALIDATION` ou `MISSING` selon le cas. Aucun statut n'est promu sur la seule existence d'un fichier ou d'un endpoint.

## 7. Commandes rejouées après implémentation

| Commande | Résultat |
|---|---|
| `mvn -f backend/eureka-server/pom.xml -B test` | 2 tests, 0 échec |
| `mvn -f backend/config-server/pom.xml -B test` | 2 tests, 0 échec |
| `mvn -f backend/profil-ms/pom.xml -B test` | 68 tests, 0 échec |
| `mvn -f backend/gateway/pom.xml -B test` | 6 tests, 0 échec |
| `npm test` dans `backend/routine-ms` | 67 tests, 0 échec |
| `npm test` dans `backend/bff-service` + `npm run build` | 10 tests, 0 échec ; build OK |
| `npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run build` dans `frontend` | 76 tests (14 fichiers), 0 échec ; 0 erreur de typage ; 6 avertissements ESLint préexistants ; build client + SSR OK |
| `python -m pytest -q` dans `ai-service` | 203 tests, 0 échec |
| `docker compose --env-file .env.example -f docker-compose.yml config --quiet` | OK (15 services) |
| `docker compose --env-file .env.example -f docker-compose.yml --profile ai config --quiet` | OK (17 services) |

**Total : 434 tests exécutés, 0 échec** (frontend 76 + routine-ms 67 + BFF 10 + Java 78 + IA 203). Détail et limites : [`TEST_AUDIT.md`](TEST_AUDIT.md). Les tests Playwright sont écrits mais **non exécutés ici**.

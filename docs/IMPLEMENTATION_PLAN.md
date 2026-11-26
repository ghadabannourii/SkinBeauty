# IMPLEMENTATION_PLAN — DeepSkyn / SkinBeauty

> Plan établi après la Phase 1 puis mis à jour le 2026-11-26 avec les exécutions réelles. Statuts cibles : `IMPLEMENTED` uniquement après code + persistance + gestion d'erreur + tests exécutés + documentation.
> Ordre imposé par la mission : sécurité → auth/permissions → onboarding/profil → analyses → dashboard/historique → routines → conflits → chatbot → abonnement/paiement → administration → IA/RAG → tests → CI → documentation.

## 1. P0 — Critique

| ID | Tâche | État courant | Preuve / reste à faire |
|---|---|---|---|
| P0-01 | Webhook de paiement signé HMAC-SHA256, constant-time, idempotent par `eventId`, montant/devise vérifiés côté serveur | `IMPLEMENTED` (sandbox) | `BillingSecurityTests` : 11 tests verts ; provider réel reste `NEEDS_VALIDATION` |
| P0-02 | Aucune activation Premium depuis la page de succès frontend ; entitlement dérivé d'un abonnement actif et non expiré | `IMPLEMENTED` (sandbox) | `checkout` crée `PENDING` ; `subscription.premium` calculé serveur ; page `/subscription` sans activation locale, `subscription.test.tsx` (3) |
| P0-03 | Garde-fous IA maintenus : pas de diagnostic, pas de score inventé, question non interprétée | `IMPLEMENTED` | `QUALITY_ONLY`, `NOT_INTERPRETED`, 179 tests Pytest verts |
| P0-04 | Contrat RabbitMQ producteurs Java ↔ consommateurs NestJS | `IMPLEMENTED` | `skinbeauty.exchange` + routing keys explicites ; `RabbitMQPublisherContractTests` (2) |
| P0-05 | Lectures de fichiers bornées avant validation de taille | `IMPLEMENTED` | `test_upload_limits.py` (4) : nombre et `size` vérifiés avant lecture |
| P0-06 | Identifiants de démonstration versionnés et ports hôte larges | `MISSING` | Injecter des secrets et restreindre l'exposition réseau |
| P0-07 | TLS/HSTS absent | `MISSING` | Certificat, redirection HTTPS et en-têtes sur la Gateway |
| P0-08 | CI : validation Compose du profil AI, alignement JDK, commentaire exact | `PARTIALLY_IMPLEMENTED` | Corrections locales exécutées ; exécution GitHub live à examiner |

## 2. P1 — Exigences obligatoires manquantes

| ID | Tâche | État courant | Preuve / reste à faire |
|---|---|---|---|
| P1-01 | Catalogue des plans, statut abonnement, historique paiements, annulation du renouvellement | `IMPLEMENTED` (sandbox) | Routes `/api/v1/billing/**` + tests service ; `subscription.tsx`, `subscription.test.tsx` (3), `api.test.ts` (4) |
| P1-02 | Administration abonnements/paiements (rôle admin) | `PARTIALLY_IMPLEMENTED` | `/api/v1/admin/billing/**` protégé + test de rôle ; listings branchés dans `settings.tsx`, test de rendu admin absent |
| P1-03 | Page abonnement frontend + statut Premium | `IMPLEMENTED` | `subscription.tsx` : plans serveur, statut, checkout `planCode` seul, annulation, historique, états vides/erreur ; 3 tests UI |
| P1-04 | Onboarding canonique : une seule porte d'entrée, champs indispensables persistés | `PARTIALLY_IMPLEMENTED` | `RequireAuth.tsx` + `onboarding.tsx` ; allergies/objectifs/consent non persistés |
| P1-05 | Profil : brancher `meApi.updateProfile` sur le formulaire personnel au lieu de `localStorage` | `IMPLEMENTED` | `settings.tsx` : nom/prénom/Fitzpatrick via `PATCH /api/v1/me/profile` ; préférences d'interface locales explicitement séparées ; test client `api.test.ts` |
| P1-06 | Image analysis : conserver `QUALITY_ONLY`, documenter l'absence de modèle validé | `PARTIALLY_IMPLEMENTED` | garde-fous vérifiés ; modèle dermatologique absent |
| P1-07 | Google OAuth, reset password, vérification email | `MISSING` | configuration Keycloak + SMTP à fournir |

## 3. P2 — Qualité et fiabilité

| ID | Tâche | État courant | Preuve / reste à faire |
|---|---|---|---|
| P2-01 | `/ready` + strict configurable | `IMPLEMENTED` | `/api/v1/ai/ready` : 503 si dépendance manquante ; `test_readiness.py` (2) |
| P2-02 | Rate limiting par `sub` sur `/chat` et `/vision/analyze` | `IMPLEMENTED` | Fenêtre glissante, 429 `RATE_LIMITED`, quotas configurables, garde-fou production ; `test_rate_limit.py` (9). Reste : limiteur non distribué, quotas non différenciés Premium |
| P2-03 | Alertes : « marquer comme lu » / « tout marquer comme lu » câblés | `PARTIALLY_IMPLEMENTED` | Client + mutations câblés, tests API (2) ; 5 rappels fictifs retirés et remplacés par un état explicite ; préférences encore locales |
| P2-04 | Analyse : axe temporel basé sur `dateAnalyse`, états vides/erreur réels | `PARTIALLY_IMPLEMENTED` | `buildAnalysisChartData` testé (2) ; états d'erreur de la page à compléter |
| P2-05 | Accessibilité : `lang="fr"`, menu mobile, boutons imbriqués, DnD clavier | `PARTIALLY_IMPLEMENTED` | À valider |
| P2-06 | Jeu doré RAG ≥ 50 cas, filtres `language`/`version`, MMR | `MISSING` | jeu actuel insuffisant |
| P2-07 | Migration SQL versionnée pour `keycloak_subject` et tables billing | `PARTIALLY_IMPLEMENTED` | entités JPA présentes ; `ddl-auto=update`, aucune migration versionnée |

## 4. P3 — Extensions avancées

| ID | Tâche | État courant | Preuve / reste à faire |
|---|---|---|---|
| P3-01 | UI admin large : plans, abonnements, paiements, logs, paramètres | `MISSING` | suivre P1-02 |
| P3-02 | UI RAG : ingestion, statut des jobs, sources, citations | `MISSING` | admin only |
| P3-03 | Notifications avancées (rappels, préférences, livraison) | `MISSING` | nécessite un modèle de rappel serveur |
| P3-04 | Observabilité : dashboards Grafana, alertes DLQ, métriques Ollama | `PARTIALLY_IMPLEMENTED` | métriques exposées, cibles/dashboards à valider |
| P3-05 | Validation Ollama/Chroma réels avec modèles téléchargés | `NEEDS_VALIDATION` | environnement externe requis |

## 5. Dépendances externes bloquantes (à arbitrer)

1. **Stack CDC** (PostgreSQL/Prisma/Vertex AI/Cloud Storage/Konnect) vs architecture existante : conservation proposée, à valider par le jury.
2. **Fournisseur de paiement réel** : absence de clés/sandbox externe → sandbox serveur explicite livré, `NEEDS_VALIDATION` pour un provider réel.
3. **Google OAuth / reset password / email verification** : configuration Keycloak + SMTP à fournir.
4. **Modèle de vision validé** : aucun modèle dermatologique audité → `QUALITY_ONLY` maintenu, pas de simulation.
5. **Identifiants UC-16..25 / UC-42..49 / UC-73..79** : absents du dépôt ; remappage documenté dans `docs/CDC_TRACEABILITY.md` sur les exigences réelles `R-*`/`M-*`.

## 6. Règles de promotion de statut

Un module passe en `IMPLEMENTED` seulement si : parcours bout en bout exécuté + persistance vérifiée + gestion d'erreur + test automatisé + documentation mise à jour. Sinon : `PARTIALLY_IMPLEMENTED`, `NEEDS_VALIDATION` ou `MISSING` selon le cas. Aucun statut n'est promu sur la seule existence d'un fichier ou d'un endpoint.

## 7. Commandes rejouées après implementation

| Commande | Résultat |
|---|---|
| `mvn -B test` dans `backend/profil-ms` | 51 tests, 0 échec |
| `mvn -B test` dans `backend/gateway` | 6 tests, 0 échec |
| `mvn -B test` dans `backend/eureka-server` | 2 tests, 0 échec |
| `mvn -B test` dans `backend/config-server` | 2 tests, 0 échec |
| `npm test` dans `backend/routine-ms` | 53 tests, 0 échec |
| `npm test`, `npx tsc --noEmit`, `npm run lint`, `npm run build` dans `frontend` | 63 tests (12 fichiers), 0 échec ; 0 erreur de typage ; 6 avertissements ESLint préexistants ; build client + SSR OK |
| `python -m pytest -q` dans `ai-service` | 179 tests, 0 échec |
| `docker compose -f docker-compose.yml config --quiet` | OK |
| `docker compose -f docker-compose.yml --profile ai config --quiet` | OK |

**Total : 356 tests exécutés, 0 échec** (frontend 63 + routine-ms 53 + Java 61 + IA 179). Les deux `docker compose config --quiet` (profil par défaut et `--profile ai`) et `git diff --check` ont également été rejoués avec succès.

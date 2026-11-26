# Documentation API — SkinBeauty

> Périmètre : endpoints réellement définis dans le code. Contrats cibles `/api/v1`, DTO détaillés et événements : [`architecture/API_CONTRACTS.md`](architecture/API_CONTRACTS.md). API IA : [`ai-service/README.md`](../ai-service/README.md). État des implémentations : [`BACKEND_AUDIT.md`](BACKEND_AUDIT.md), [`AI_AUDIT.md`](AI_AUDIT.md). Aucun secret n'est reproduit ici.

## Bases et authentification

| Base | Rôle |
|---|---|
| `http://localhost:9999` | Gateway (JWT vérifié, rôles Keycloak) |
| `http://localhost:8081` | `profil-ms` (Spring Boot, revalide le JWT sur les routes `/api/v1/**`) |
| `http://localhost:3001` | `routine-ms` (NestJS, `Bearer` + guards globaux) ; Swagger `/api-docs` |
| `http://localhost:8000` / via gateway `/api/v1/ai/**` | `ai-service` (profil `ai`) |
| `http://localhost:8083` (Docker) / `:3000` (dev) | frontend ; proxy Vite (`frontend/vite.config.ts:17-33`) |

JWT Keycloak (`SkinBeautyRealm`) en `Authorization: Bearer <token>` ; rôles issus de `realm_access.roles` → `ROLE_user` / `ROLE_admin`. L'identité des routes « moi » est toujours le claim `sub` : aucun `userId` n'est accepté dans `/api/v1/me/profile`, `/api/v1/alertes` ou `/api/v1/billing/**`. La gateway autorise `POST /api/v1/billing/webhook` sans JWT (signature HMAC vérifiée dans `profil-ms`).

## `profil-ms` (base `:8081` ; aussi via gateway :9999)

| Méthode | Chemin | Objet | Restriction |
|---|---|---|---|
| GET | `/welcome` | message de config-server | lecture `user`/`admin` via gateway |
| GET / POST | `/utilisateurs` | liste / création d'utilisateur | `admin` (`@PreAuthorize`, `UtilisateurController.java:52,69`) ; la gateway autorise aussi la lecture `user` |
| GET / PUT / DELETE | `/utilisateurs/{id}` | consultation / remplacement / suppression | ownership via `assertOwnership(..., allowAdmin=true)` ; gateway : GET `user`/`admin`, PUT/DELETE `admin` |
| PUT | `/utilisateurs/{id}/type-peau` | met à jour le phototype, publie `profil_maj_queue` | propriétaire ou `admin` |
| GET | `/utilisateurs/{id}/routine` | routine via OpenFeign | lecture `user`/`admin` via gateway, ownership strict côté service |
| GET | `/utilisateurs/{id}/conflits` | conflits via OpenFeign | lecture `user`/`admin` via gateway, ownership strict côté service |
| POST | `/utilisateurs/{id}/routine/regenerer` | régénère depuis la dernière analyse | propriétaire ou `admin` |
| GET / POST / PATCH | `/api/v1/me/profile` | lit / lie (JIT) / met à jour partiellement mon profil | `sub` du JWT uniquement, aucun `userId` |
| GET | `/analyses` | liste des analyses | `admin` (`@PreAuthorize` dans `AnalyseController.java:36`) ; la gateway autorise aussi la lecture `user` |
| GET | `/analyses/{id}` | une analyse | lecture `user`/`admin`, ownership vérifié |
| GET | `/analyses/utilisateur/{userId}` | analyses d'un utilisateur, triées par date | lecture `user`/`admin`, ownership vérifié |
| DELETE | `/analyses/{id}` | suppression | propriétaire (`user`/`admin` via gateway) |
| POST | `/analyses` | crée une analyse et publie `analyse_terminee_queue` | utilisateur authentifié, ownership vérifié |
| GET | `/api/v1/alertes` | alertes paginées ; filtres `lu`, `severite`, `page`, `size` | `sub` du JWT (aucun `userId`) |
| PATCH | `/api/v1/alertes/{id}/read` | marque une alerte comme lue | propriétaire (404 sinon) |
| PATCH | `/api/v1/alertes/read-all` | marque toutes mes alertes comme lues | propriétaire, non destructif |
| GET | `/alertes` | toutes les alertes (contrat historique) | `admin` |
| GET | `/alertes/utilisateur/{userId}` | alertes d'un utilisateur (contrat historique) | lecture `user`/`admin` via gateway, ownership strict côté service |

Sources : `backend/profil-ms/src/main/java/tn/esprit/microservice/profilms/controller/{Utilisateur,Analyse,Alerte,AlerteV1,Me}Controller.java`.

### Contrat de facturation (sandbox documenté)

Toutes les routes sont sous `/api/v1/billing` (`backend/profil-ms/.../billing/BillingController.java`) :

| Méthode | Chemin | Objet | Restriction |
|---|---|---|---|
| GET | `/plans` | catalogue serveur | authentifié |
| GET | `/subscription` | mon abonnement et l'entitlement `premium` calculé serveur | `sub` du JWT |
| GET | `/payments` | mes paiements | `sub` du JWT |
| POST | `/checkout` | crée un paiement `PENDING` ; **corps : `planCode` uniquement** | `sub` du JWT |
| PATCH | `/subscription/cancel` | annule le renouvellement, conserve l'accès jusqu'à la fin de période | `sub` du JWT |
| POST | `/webhook` | événement de paiement ; en-tête `X-Webhook-Signature` HMAC vérifié dans le service | HTTP public, signature obligatoire ; secret fourni par `BILLING_WEBHOOK_SECRET` (échec fermé si absent) |

Administration (`backend/profil-ms/.../billing/AdminBillingController.java`) : `GET /api/v1/admin/billing/subscriptions` et `GET /api/v1/admin/billing/payments`, contrôle `admin` programmatique en plus de la règle gateway `/api/v1/admin/**`. Premium n'est activé qu'après un webhook valide ; aucun fournisseur de paiement réel n'est configuré. UI associée : `frontend/src/routes/subscription.tsx` (plans serveur, checkout sandbox, annulation, historique).

## `routine-ms` (base `:3001`)

Toutes les routes ci-dessous exigent `Authorization: Bearer` ; `CurrentUserGuard` résout l'identité via `GET {PROFIL_MS_URL}/api/v1/me/profile`, puis `OwnershipGuard` compare le `userId` au `profileId` issu du `sub`. Un admin ne contourne pas l'ownership.

| Méthode | Chemin | Objet | Restriction |
|---|---|---|---|
| GET | `/health` | réponse constante `UP` | publique (`@Public`) |
| POST | `/routines/generate` | génère la routine AM/PM, calcule les conflits | propriétaire du `userId` du corps |
| GET | `/routines` | liste globale | `admin` (contrôle dans le code) |
| GET | `/routines/user/:userId` | routine complète | propriétaire |
| GET | `/routines/user/:userId/conflicts` | conflits d'ingrédients | propriétaire |
| GET | `/routines/user/:userId/history` | historique paginé (`page`, `limit`) | propriétaire |
| GET | `/routines/user/:userId/progress` | suivi journalier (`date`, `period`) | propriétaire |
| POST | `/routines/user/:userId/progress` | upsert du suivi du jour | propriétaire |
| GET | `/routines/user/:userId/progress/summary` | synthèse (série, taux, streak) | propriétaire |
| PUT | `/routines/user/:userId/steps` | remplace les étapes AM ou PM, recalcule les conflits | propriétaire |
| DELETE | `/routines/user/:userId` | supprime la routine (200, pas 204) | propriétaire |
| GET | `/routines/:id` | routine par ObjectId Mongo | ownership vérifié **après** lecture, même pour un admin |

Source : `backend/routine-ms/src/routines/routines.controller.ts:45-209`. Documentation Swagger : `GET /api-docs` (publique).

## `ai-service` (profil `ai`) et opérations

Contrat complet dans [`ai-service/README.md` §3](../ai-service/README.md) et [`API_CONTRACTS.md` §8.5](architecture/API_CONTRACTS.md). Routes sous `/api/v1/ai/**` :

| Méthode | Chemin | Objet | Restriction |
|---|---|---|---|
| GET | `/health` | état informatif (`UP`/`DEGRADED`), Ollama, vector store ; `?strict=true` → 503 | monitoring |
| GET | `/ready` | readiness stricte (503 si dépendance requise absente) | orchestrateur |
| GET | `/metrics` | compteurs agrégés sans PII | monitoring |
| POST | `/chat` | assistant, conversation isolée par `sub` | JWT, limiteur local |
| GET / POST | `/conversations` | liste paginée (`archived`) / création | JWT, `sub` |
| GET / DELETE | `/conversations/{id}` | lecture / suppression | JWT, ownership |
| PATCH | `/conversations/{id}/archive` | archivage réversible | JWT, ownership |
| POST | `/knowledge/ingest` | ingestion multipart audité | rôle `admin` |
| POST | `/analysis/explain` | explication de faits fournis par l'appelant | JWT, pas d'invention de score |
| POST | `/vision/analyze` | qualité d'image uniquement (`QUALITY_ONLY`, `question` non interprétée) | JWT, consentement image |

Opérations gateway/infrastructure : `/actuator/**`, `/eureka/**`, Swagger (`/api-docs/**`, `/swagger-ui/**`, `/v3/api-docs/**`) publics ; `GET /health` de `routine-ms` public ; `/api/v1/admin/**` réservé à `admin`.

## Conventions d'erreur

- `ai-service` : corps uniforme `{detail, code, request_id, details, path, timestamp, retryable}` ; `request_id` reprend `X-Correlation-Id` si fourni (`ai-service/README.md:92-95`). Validation Pydantic → 400 `VALIDATION_ERROR` ; ownership refusé → 403 ; ressource absente → 404 ; dépendance indisponible → 503.
- `routine-ms` : `ValidationPipe({whitelist:true, forbidNonWhitelisted:true, transform:true})` → 400 `{statusCode, message, error}` ; `NotFoundException` → 404, `ForbiddenException` des guards d'ownership → 403.
- `profil-ms` : `ResponseStatusException` et `ResponseEntity` aux corps hétérogènes ; format Spring Boot par défaut sur les contrôleurs historiques. Le schéma d'erreur uniforme `error.code/details/correlationId` et l'enveloppe de pagination sont décrits comme cibles dans [`API_CONTRACTS.md` §7](architecture/API_CONTRACTS.md), non généralisés à tout le code.
- RabbitMQ : `skinbeauty.exchange` (direct), routing keys `analyse_terminee_queue`, `profil_maj_queue`, `conflit_detecte_queue` ; voir [`ARCHITECTURE.md` §5](ARCHITECTURE.md).

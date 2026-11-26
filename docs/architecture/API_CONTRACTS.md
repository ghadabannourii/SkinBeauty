# Contrats d'API — SkinBeauty : existant et cible versionnée

> **Audit réalisé le 2026-11-19**
>
> - Périmètre : endpoints HTTP existants de `profil-ms`, `routine-ms`, du proxy du frontend et de Keycloak, puis contrats cibles `/api/v1` et contrats RabbitMQ.
> - Sources de vérité : `AGENT_HANDOFF.md` (§4, §5, §8, §13), `GUIDE_PROJET.md` (§8, §10, §12), et le code dans `backend/profil-ms/src/main/java/**/controller/**`, `backend/routine-ms/src/**`, `frontend/src/lib/api.ts`, `frontend/src/lib/keycloak.ts`, `frontend/vite.config.ts`, `backend/gateway/src/main/java/**/SecurityConfig.java`.
> - Règle appliquée : **le code fait foi**. Aucun endpoint n'est présenté comme existant s'il n'est pas effectivement défini dans le code. Aucun fichier source n'a été modifié pour produire ce document.
> - Légende : **EXISTANT** = vérifié dans le code au 2026-11-19 · **PROPOSÉ** = cible de la mission, non implémentée · **BROKEN** = existe mais défectueux · **MISSING** = absent.
> - Documents connexes : `docs/audit/AI_AUDIT.md`, `docs/architecture/TARGET_ARCHITECTURE.md`, `docs/implementation/IMPLEMENTATION_ROADMAP.md`.

---

## 1. Bases d'URL et modèle d'autorisation actuel

### 1.1 Bases réelles

| Composant | Base | Statut | Remarque précise |
|---|---|---|---|
| Frontend (dev) | `http://localhost:3000` | EXISTANT | `frontend/vite.config.ts` : `server.port = 3000`, `strictPort: false`. |
| Frontend (Docker) | `http://localhost:8083` → conteneur `:3000` | EXISTANT | `vite preview --host 0.0.0.0 --port 3000` ; le proxy Vite sert aussi le trafic de production. |
| Gateway | `http://localhost:9999` | EXISTANT | Routes `lb://PROFIL-MS` et `lb://ROUTINE-MS`. **Le frontend ne l'utilise pas** (`AGENT_HANDOFF.md` §8.2). |
| profil-ms | `http://localhost:8081` | EXISTANT | Spring Boot, `@CrossOrigin(origins = "*")` sur les 4 contrôleurs métier. |
| routine-ms | `http://localhost:3001` | EXISTANT | NestJS, Swagger UI sur `/api-docs`. |
| Keycloak | `http://localhost:8099` | EXISTANT | Realm `SkinBeautyRealm`, client public `skinbeauty-frontend`. |
| ai-service | `http://localhost:8000` (proposé) | **PROPOSÉ / MISSING** | Aucun service Python n'existe aujourd'hui. |

`frontend/src/lib/api.ts` utilise `VITE_PROFIL_API_URL ?? ""` et `VITE_ROUTINE_API_URL ?? ""` : les variables étant vides dans `.env.local`, **toutes les URLs sont relatives** et passent par le proxy Vite.

### 1.2 Autorisation : ce qui est réellement appliqué

| Chemin | Règle Gateway (`SecurityConfig.java`) | Accès direct (8081 / 3001) |
|---|---|---|
| `GET /utilisateurs/**`, `/analyses/**`, `/alertes/**`, `/routines/**`, `/welcome`, `/health` | `hasAnyRole("user","admin")` | **Aucun contrôle JWT** |
| `POST /utilisateurs/**`, `PUT /utilisateurs/**`, `DELETE /utilisateurs/**`, `POST /analyses/**` | `hasRole("admin")` | **Aucun contrôle JWT** |
| `POST /routines/**` | `hasAnyRole("user","admin")` | **Aucun contrôle JWT** |
| `PUT /routines/**`, `DELETE /routines/**` | `anyExchange().authenticated()` (⚠️ P0-3 : n'importe quel utilisateur authentifié peut modifier/supprimer la routine d'un autre) | **Aucun contrôle JWT** |
| `/actuator/**`, `/eureka/**`, `/api-docs/**`, `/swagger-ui/**`, `/v3/api-docs/**` | public | Swagger public sur `3001/api-docs` ; aucune route Gateway ne mène à Swagger |

Le JWT est émis par Keycloak avec `grant_type=password` (**ROPC**, cf. `frontend/src/lib/keycloak.ts`), stocké **en mémoire** et injecté par `apiFetch()` sous `Authorization: Bearer <token>`. Deux appels contournent `apiFetch()` et n'envoient **pas** le token : `utilisateurApi.delete()` (`api.ts:123-124`) et `configApi.getWelcome()` (`api.ts:231-232`). L'issuer attendu par la Gateway est `http://keycloak:8099/realms/SkinBeautyRealm` ; un token obtenu directement sur `localhost:8099` est rejeté (401) — obtenir le token via le proxy `/realms`.

### 1.3 Gestion d'erreur actuelle (non uniforme)

- `apiFetch()` (`api.ts:75-95`) lève `new Error("${status}: ${text}")` puis appelle **`res.json()` systématiquement** : les réponses `204` (DELETE) provoquent un `SyntaxError` (BROKEN, `AGENT_HANDOFF.md` P1-4).
- Les contrôleurs Spring renvoient des `ResponseEntity` avec des corps hétérogènes (objets JSON, chaînes de texte, vide). Aucun `@Valid` sur les `@RequestBody`. Format d'erreur par défaut de Spring Boot (`timestamp`, `status`, `error`, `path`, …).
- NestJS applique `ValidationPipe({whitelist:true, forbidNonWhitelisted:true, transform:true})` (`main.ts:13-19`) : champ inconnu ou type invalide → **400** avec le format Nest `{statusCode, message, error}`. Les `NotFoundException` → **404**. Aucun filtre d'exception global personnalisé.
- `DELETE /analyses/{id}` est appelé par le frontend mais **n'existe pas** côté `AnalyseController` → **405** (BROKEN, P1-6).
- Il n'existe **ni schéma d'erreur commun, ni pagination, ni versionnage `/api/v1`** (MISSING).

---

## 2. Endpoints existants — `profil-ms` (16 endpoints métier, base `:8081`)

Statut : **EXISTANT**. « Auth » = règle Gateway ; l'accès direct au port 8081 n'est pas protégé.

| # | Méthode | Chemin | Auth (Gateway) | Request | Response | Codes | Remarque |
|---|---|---|---|---|---|---|---|
| 1 | GET | `/welcome` | user/admin | — | `text/plain` | 200 | `${welcome.message}` depuis config-server. |
| 2 | GET | `/utilisateurs` | user/admin | — | `Utilisateur[]` | 200 | Liste complète, non paginée. |
| 3 | POST | `/utilisateurs` | **admin** | `Utilisateur` (sans `id`) | `Utilisateur` | **200** (pas 201) | `@PostMapping` sans `@Valid` ; `email` unique en BDD (violation → 500). |
| 4 | GET | `/utilisateurs/{id}` | user/admin | `id: Long` | `Utilisateur` | 200 / 404 | 404 si `NoSuchElementException`. |
| 5 | PUT | `/utilisateurs/{id}` | **admin** | `Utilisateur` | `Utilisateur` | 200 / 404 | Remplace nom, prénom, email, typePeau. |
| 6 | DELETE | `/utilisateurs/{id}` | **admin** | `id: Long` | vide | **204** / 404 | Aucune cascade : analyses et routine orphelines. |
| 7 | PUT | `/utilisateurs/{id}/type-peau` | **admin** (tombe sous `POST/PUT/DELETE /utilisateurs/**`) | `{"typePeau": "IV"}` (`Map<String,String>`) | `Utilisateur` | 200 / 404 | Publie `profil_maj_queue` ; aucune validation de l'enum I–VI. |
| 8 | GET | `/utilisateurs/{id}/routine` | user/admin | `id: Long` | `RoutineDTO` (Feign) | 200 / 404 / 503 | 404 si routine absente ; 503 si routine-ms indisponible. |
| 9 | GET | `/utilisateurs/{id}/conflits` | user/admin | `id: Long` | `ConflictDTO[]` (Feign) | 200 / 404 / 503 | Même gestion d'erreur Feign. |
| 10 | POST | `/utilisateurs/{id}/routine/regenerer` | **admin** (Matcher `POST /utilisateurs/**`) | — (ID dans le chemin) | `RoutineDTO` (Feign) | 200 / 400 / 404 / 503 | 400 si aucune analyse ; payload construit depuis la dernière analyse (tri DESC). |
| 11 | GET | `/analyses` | user/admin | — | `AnalyseCutanee[]` | 200 | Non paginé. |
| 12 | GET | `/analyses/{id}` | user/admin | `id: Long` | `AnalyseCutanee` | 200 / 404 | |
| 13 | GET | `/analyses/utilisateur/{userId}` | user/admin | `userId: Long` | `AnalyseCutanee[]` | 200 | Tri `dateAnalyse` DESC. |
| 14 | POST | `/analyses` | **admin** | `AnalyseCutanee` | `AnalyseCutanee` | **201** / 404 | 404 si l'utilisateur imbriqué n'existe pas ; publie `analyse_terminee_queue`. |
| 15 | GET | `/alertes` | user/admin | — | `AlerteConflit[]` | 200 | Toutes les alertes. |
| 16 | GET | `/alertes/utilisateur/{userId}` | user/admin | `userId: Long` | `AlerteConflit[]` | 200 | Filtré, non paginé. |

### DTO existants (chemins précis)

`backend/profil-ms/src/main/java/tn/esprit/microservice/profilms/entity/Utilisateur.java`

```jsonc
{ "id": 1, "nom": "Dupont", "prenom": "Alice", "email": "alice@deepskyn.tn", "typePeau": "I" }
```

`.../entity/AnalyseCutanee.java` — `@ManyToOne(fetch = EAGER)`, `dateAnalyse` = `LocalDate` :

```jsonc
{
  "id": 12,
  "utilisateur": { "id": 1, "nom": "Dupont", "prenom": "Alice", "email": "alice@deepskyn.tn", "typePeau": "I" },
  "score": 45,
  "ageReel": 28,
  "agePeau": 34,
  "dateAnalyse": "2026-11-19"
}
```

`.../entity/AlerteConflit.java` — `dateAlerte` = `LocalDateTime` :

```jsonc
{
  "id": 3,
  "utilisateurId": 1,
  "routineId": "672f...",
  "severite": "high",
  "detailsConflits": ["Retinol + AHA/BHA → high : Alterner les soirs pour éviter l'irritation"],
  "dateAlerte": "2026-11-19T14:05:12.123"
}
```

`.../dto/RoutineDTO.java`, `StepDTO.java`, `ConflictDTO.java` (miroirs Feign de routine-ms) :

```jsonc
{
  "id": "672f...",
  "userId": 1,
  "skinType": "I",
  "amSteps": [
    { "order": 1, "category": "cleanser", "productName": "Nettoyant doux à la glycérine",
      "activeIngredient": "Glycerin", "notes": "Appliquer sur peau humide, rincer à l'eau tiède" }
  ],
  "pmSteps": [],
  "conflicts": [
    { "ingredientA": "Retinol", "ingredientB": "AHA/BHA", "severity": "high",
      "recommendation": "Alterner les soirs pour éviter l'irritation" }
  ]
}
```

`.../dto/GenerateRoutineRequestDTO.java` : `{ "userId": 1, "skinType": "I", "skinScore": 45, "realAge": 28, "skinAge": 34 }`.

**Endpoints d'infrastructure existants (hors métier)** : `/actuator/health`, `/actuator/info`, `/actuator/prometheus`, `/actuator/metrics`, `/actuator/refresh` sur profil-ms (`application.properties`) ; `/actuator/**` sur la Gateway. Ils ne font pas l'objet du contrat métier versionné.

---

## 3. Endpoints existants — `routine-ms` (7 routes + `/health`, base `:3001`)

Statut : **EXISTANT**. Fichier : `backend/routine-ms/src/routines/routines.controller.ts` et `src/health/health.controller.ts`. Aucun guard NestJS : l'authentification n'est effective qu'à la Gateway (contournable, P0-4).

| Méthode | Chemin | Auth (Gateway) | Request | Response | Codes | Remarque |
|---|---|---|---|---|---|---|
| POST | `/routines/generate` | user/admin | `GenerateRoutineDto` | Routine MongoDB | **201** / 400 / 500 | Upsert par `userId`, conflits calculés, publication si `high`. |
| GET | `/routines` | user/admin | — | Routine[] | 200 | Usage démo/admin, non paginé. |
| GET | `/routines/user/:userId` | user/admin | `userId` entier (`ParseIntPipe`) | Routine | 200 / 400 / 404 | Route déclarée avant `/:id`. |
| GET | `/routines/user/:userId/conflicts` | user/admin | `userId` entier | `IngredientConflict[]` | 200 / 400 / 404 | |
| PUT | `/routines/user/:userId/steps` | authentifié (fallback) | `UpdateStepsDto` | Routine | 200 / 400 / 404 | Remplace AM ou PM, recalcule les conflits. |
| DELETE | `/routines/user/:userId` | authentifié (fallback) | `userId` entier | `{"message":"..."}` | **200** / 400 / 404 | `@HttpCode(OK)`, pas 204. |
| GET | `/routines/:id` | user/admin | `id` = ObjectId Mongo | Routine | 200 / 404 | Déclaré en dernier ; un ObjectId invalide peut lever une erreur de cast non gérée. |
| GET | `/health` | user/admin | — | `{"status":"UP","service":"routine-ms"}` | 200 | Réponse constante, même si MongoDB/RabbitMQ sont KO. |

Route de documentation : **EXISTANT** `GET /api-docs` → Swagger UI (HTML), public, `src/main.ts:33`.

### DTO existants (chemins précis)

`src/routines/dto/generate-routine.dto.ts` :

```jsonc
{
  "userId": 1,          // @IsNumber @IsPositive
  "skinType": "II",     // @IsEnum(['I','II','III','IV','V','VI'])
  "skinScore": 65,      // @IsNumber @Min(0) @Max(100)
  "realAge": 28,        // @IsNumber @IsPositive
  "skinAge": 32         // @IsNumber @IsPositive
}
```

`src/routines/dto/update-steps.dto.ts` :

```jsonc
{
  "period": "AM",       // @IsEnum(['AM','PM'])
  "steps": [
    { "order": 1, "category": "cleanser", "productName": "Nettoyant doux à la glycérine",
      "activeIngredient": "Glycerin", "notes": "Appliquer sur peau humide" }
  ]
}
```

`category ∈ {cleanser, serum, moisturizer, sunscreen, treatment, toner}` ; `notes` optionnel dans le DTO mais `default: ''` dans le schéma Mongoose.

`src/routines/schemas/routine.schema.ts` — document retourné (Mongoose ajoute `_id`, et `__v` selon la sérialisation par défaut) :

```jsonc
{
  "_id": "672f...",
  "userId": 1,                 // unique + index
  "skinType": "I",
  "amSteps": [ /* RoutineStep[] */ ],
  "pmSteps": [ /* RoutineStep[] */ ],
  "conflicts": [ /* {ingredientA, ingredientB, severity: low|medium|high, recommendation} */ ],
  "generatedAt": "2026-11-19T14:05:12.000Z",
  "lastUpdatedAt": "2026-11-19T14:05:12.000Z"
}
```

---

## 4. Endpoints du proxy frontend et surface `api.ts` (EXISTANT)

`frontend/vite.config.ts` — un seul objet `proxy`, partagé par `server` (dev) et `preview` (Docker), avec `changeOrigin: true` :

| Préfixe | Cible dev | Cible Docker | Service final |
|---|---|---|---|
| `/utilisateurs` | `http://localhost:8081` | `PROFIL_API_TARGET` = `http://profil-ms:8081` | profil-ms |
| `/analyses` | `http://localhost:8081` | `PROFIL_API_TARGET` | profil-ms |
| `/alertes` | `http://localhost:8081` | `PROFIL_API_TARGET` | profil-ms |
| `/welcome` | `http://localhost:8081` | `PROFIL_API_TARGET` | profil-ms |
| `/routines` | `http://localhost:3001` | `ROUTINE_API_TARGET` = `http://routine-ms:3001` | routine-ms |
| `/health` | `http://localhost:3001` | `ROUTINE_API_TARGET` | routine-ms |
| `/realms` | `http://localhost:8099` | `KEYCLOAK_TARGET` = `http://keycloak:8099` | Keycloak |

**Appels effectivement définis dans `frontend/src/lib/api.ts`** (tous relatifs ; `apiFetch` sauf mention) :

| Objet | Fonction | Verbe + chemin | Cible | Remarque |
|---|---|---|---|---|
| `utilisateurApi` | `getAll` | GET `/utilisateurs` | profil-ms | |
| | `getById` | GET `/utilisateurs/{id}` | profil-ms | Exporté, non appelé dans l'UI. |
| | `create` | POST `/utilisateurs` | profil-ms | |
| | `update` | PUT `/utilisateurs/{id}` | profil-ms | |
| | `delete` | DELETE `/utilisateurs/{id}` | profil-ms | ⚠️ `fetch` direct, **sans JWT**. |
| | `updateTypePeau` | PUT `/utilisateurs/{id}/type-peau` | profil-ms | |
| | `getRoutine` | GET `/utilisateurs/{id}/routine` | profil-ms → Feign | Exporté, non appelé. |
| | `getConflits` | GET `/utilisateurs/{id}/conflits` | profil-ms → Feign | Exporté, non appelé. |
| | `regenererRoutine` | POST `/utilisateurs/{id}/routine/regenerer` | profil-ms → Feign | |
| `analyseApi` | `getAll` | GET `/analyses` | profil-ms | |
| | `getById` | GET `/analyses/{id}` | profil-ms | Exporté, non appelé. |
| | `getByUtilisateur` | GET `/analyses/utilisateur/{userId}` | profil-ms | |
| | `create` | POST `/analyses` | profil-ms | Déclenche la routine via RabbitMQ. |
| | `delete` | DELETE `/analyses/{id}` | profil-ms | ⚠️ **Endpoint inexistant au backend → 405**. |
| `alerteApi` | `getAll` | GET `/alertes` | profil-ms | |
| | `getByUtilisateur` | GET `/alertes/utilisateur/{userId}` | profil-ms | |
| `routineApi` | `getAll` | GET `/routines` | routine-ms | |
| | `getById` | GET `/routines/{id}` | routine-ms | Exporté, non appelé. |
| | `getByUserId` | GET `/routines/user/{userId}` | routine-ms | Utilisé par la page `/routine`. |
| | `getConflicts` | GET `/routines/user/{userId}/conflicts` | routine-ms | Exporté, non appelé. |
| | `generate` | POST `/routines/generate` | routine-ms | Exporté, non appelé. |
| | `updateSteps` | PUT `/routines/user/{userId}/steps` | routine-ms | |
| | `delete` | DELETE `/routines/user/{userId}` | routine-ms | |
| | `health` | GET `/health` | routine-ms | Exporté, non appelé. |
| `configApi` | `getWelcome` | GET `/welcome` | profil-ms | ⚠️ `fetch` direct, **sans JWT**, retourne `text()`. |

---

## 5. Endpoints Keycloak existants (realm `SkinBeautyRealm`)

Statut : **EXISTANT**. Client public `skinbeauty-frontend`, `directAccessGrantsEnabled=true`. Le frontend passe par le préfixe `/realms` (proxy Vite), ce qui donne un token avec l'issuer `http://keycloak:8099/...`, accepté par la Gateway.

| Méthode | Chemin | Auth | Request | Response | Codes |
|---|---|---|---|---|---|
| POST | `/realms/SkinBeautyRealm/protocol/openid-connect/token` (`grant_type=password`) | `client_id` public | `application/x-www-form-urlencoded` : `grant_type=password`, `client_id=skinbeauty-frontend`, `username`, `password`, `scope=openid profile email` | `{"access_token","refresh_token","expires_in","token_type"}` | 200 / 400 `invalid_request` / 401 `invalid_grant` |
| POST | même URL (`grant_type=refresh_token`) | `client_id` + refresh token | `grant_type=refresh_token`, `client_id`, `refresh_token` | mêmes champs (rotation) | 200 / 400 |
| GET | `/realms/SkinBeautyRealm/protocol/openid-connect/userinfo` | `Authorization: Bearer <access_token>` | — | `{"sub","preferred_username","email","name","realm_access":{"roles":["user","admin"]}}` | 200 / 401 |
| POST | `/realms/SkinBeautyRealm/protocol/openid-connect/logout` | `client_id` + refresh token | `client_id`, `refresh_token` (form) | Corps ignoré par le client (`.catch(() => {})`) | non vérifié côté frontend |
| GET | `/realms/SkinBeautyRealm/protocol/openid-connect/certs` | public | — | JWKS (utilisé par la Gateway pour valider RS256) | 200 |

⚠️ Le commentaire en tête de `frontend/src/lib/keycloak.ts` annonce « PKCE » alors que le flux réel est **ROPC** ; aucun `code_verifier` n'est envoyé (BROKEN, M-11).

---

## 6. Contrat synchrone interne existant — OpenFeign (`profil-ms` → `routine-ms`)

Statut : **EXISTANT**. Client : `backend/profil-ms/src/main/java/.../feign/RoutineClient.java`, `@FeignClient(name="ROUTINE-MS")`, résolution Eureka + LoadBalancer.

| Appel Feign | Route routine-ms | Request | Response | Gestion d'erreur dans `UtilisateurController` |
|---|---|---|---|---|
| `getRoutine(userId)` | GET `/routines/user/{userId}` | `Long` | `RoutineDTO` | `FeignException.NotFound` → 404 ; toute autre exception → **503** « routine-ms indisponible ». |
| `getConflicts(userId)` | GET `/routines/user/{userId}/conflicts` | `Long` | `List<ConflictDTO>` | idem. |
| `generateRoutine(dto)` | POST `/routines/generate` | `GenerateRoutineRequestDTO` | `RoutineDTO` | idem ; utilisé par `POST /utilisateurs/{id}/routine/regenerer`. |

---

## 7. Schémas transverses PROPOSÉS (à introduire avec `/api/v1`)

> Tout ce chapitre est **PROPOSÉ / MISSING**. Aucun de ces schémas n'est implémenté aujourd'hui.

### 7.1 Schéma d'erreur uniforme

```jsonc
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "skinScore doit être compris entre 0 et 100",
    "details": [
      { "field": "skinScore", "reason": "must be <= 100", "rejectedValue": "150" }
    ],
    "correlationId": "9f1c...",
    "traceId": "0af7...",
    "timestamp": "2026-11-19T20:00:00Z",
    "path": "/api/v1/analyses",
    "retryable": false
  }
}
```

| Code HTTP | `error.code` | Usage |
|---|---|---|
| 400 | `VALIDATION_ERROR` | DTO invalide, champ inconnu, enum hors liste. |
| 401 | `UNAUTHENTICATED` | Token absent, expiré ou issuer invalide. |
| 402 | `SUBSCRIPTION_REQUIRED` | Fonction Premium sans abonnement actif. |
| 403 | `FORBIDDEN` / `OWNERSHIP_DENIED` | Rôle insuffisant ou ressource d'un autre utilisateur. |
| 404 | `NOT_FOUND` | Ressource inexistante. |
| 405 | `METHOD_NOT_ALLOWED` | Verbe non supporté (remplace le 405 accidentel de `DELETE /analyses/{id}`). |
| 409 | `CONFLICT` / `IDEMPOTENCY_CONFLICT` | Doublon ou rejeu avec clé d'idempotence déjà utilisée. |
| 422 | `INSUFFICIENT_EVIDENCE` | RAG : aucun chunk au-dessus du seuil / image de qualité insuffisante. |
| 429 | `RATE_LIMITED` | Quota utilisateur dépassé ; en-tête `Retry-After`. |
| 500 | `INTERNAL_ERROR` | Erreur inattendue, sans détail sensible. |
| 502 | `UPSTREAM_ERROR` | profil-ms/routine-ms/Ollama/Chroma en erreur. |
| 503 | `SERVICE_UNAVAILABLE` | Dépendance indisponible (mode dégradé documenté). |
| 504 | `UPSTREAM_TIMEOUT` | Timeout Ollama/RAG. |

Migration : la Gateway (ou un filtre par service) mappe les erreurs Spring/Nest vers ce schéma ; **aucun changement de statut n'est appliqué aux routes existantes non versionnées** afin de ne pas casser le frontend actuel.

### 7.2 Pagination

Paramètres de requête proposés : `page` (1-based, défaut `1`), `pageSize` (défaut `20`, max `100`), `sort` (ex. `dateAnalyse,desc`), plus les filtres spécifiques (`severity`, `read`, `status`, `language`).

```jsonc
{
  "items": [ /* DTO de la ressource */ ],
  "page": 1,
  "pageSize": 20,
  "totalItems": 137,
  "totalPages": 7,
  "links": {
    "self": "/api/v1/analyses?page=1&pageSize=20",
    "next": "/api/v1/analyses?page=2&pageSize=20",
    "prev": null
  }
}
```

Les endpoints existants renvoient des **tableaux nus** : l'enveloppe `Page<T>` est donc une rupture volontaire, appliquée **uniquement** aux chemins `/api/v1`.

### 7.3 En-têtes et corrélation

`Authorization: Bearer <JWT>`, `X-Correlation-Id` (propagé Gateway → services → AI → logs), `Idempotency-Key` (POST sensibles), `Accept-Language` (fr/en/ar). Aucune donnée de santé ni prompt ne doit apparaître dans les métriques ou logs (cf. `TARGET_ARCHITECTURE.md` §3.8).

---

## 8. Contrats cibles versionnés `/api/v1` — **TOUS PROPOSÉS**

Base proposée : `http://localhost:9999/api/v1` via la Gateway (route à ajouter : `Path=/api/v1/**`). L'identité est le **`sub` du JWT** : aucun `userId` fourni par le client pour les ressources « mienne », aucun fallback `userId = 1` (Alice). Chaque ligne ci-dessous est **PROPOSÉE / MISSING** ; aucun de ces chemins n'existe dans le code au 2026-11-19.

### 8.1 Profil (`profil-ms`)

| Méthode | Chemin | Autorisation | Request DTO | Response DTO | Erreurs |
|---|---|---|---|---|---|
| GET | `/api/v1/me/profile` | user/admin, soi via `sub` | — | `ProfileDto` | 401, 404 |
| PUT | `/api/v1/me/profile` | user/admin, soi | `UpdateProfileDto` | `ProfileDto` | 400, 401, 404, 409 |
| GET | `/api/v1/users` | admin | pagination | `Page<ProfileDto>` | 401, 403 |
| POST | `/api/v1/users` | admin | `CreateUserDto` | 201 `ProfileDto` | 400, 403, 409 |
| GET | `/api/v1/users/{userId}` | admin ou propriétaire | — | `ProfileDto` | 401, 403, 404 |
| PUT | `/api/v1/users/{userId}` | admin | `UpdateProfileDto` | `ProfileDto` | 400, 401, 403, 404 |
| DELETE | `/api/v1/users/{userId}` | admin | — | 204 | 401, 403, 404, 409 |
| PUT | `/api/v1/users/{userId}/skin-type` | admin ou propriétaire | `{"typePeau":"I".."VI"}` | `ProfileDto` | 400, 401, 403, 404 |

`ProfileDto` proposé : `{ id, keycloakSubject, nom, prenom, email, typePeau, skinProfile: { sensitivities[], allergies[], goals[], preferences{}, imageConsent, lastUpdatedAt } }`.

### 8.2 Analyses (`profil-ms` + `ai-service`)

| Méthode | Chemin | Autorisation | Request DTO | Response DTO | Erreurs |
|---|---|---|---|---|---|
| POST | `/api/v1/analyses` | user/admin, soi | `CreateAnalysisDto {score, ageReel, agePeau, dateAnalyse, analysisType?, source?, imageRefs?}` | **202** `AnalysisDto {status:"PENDING", correlationId}` | 400, 401, 403, 422, 503 |
| GET | `/api/v1/analyses` | soi (admin : filtre explicite) | pagination + `status`, `analysisType` | `Page<AnalysisDto>` | 401, 403 |
| GET | `/api/v1/analyses/{analysisId}` | propriétaire ou admin | — | `AnalysisDto` | 401, 403, 404 |
| DELETE | `/api/v1/analyses/{analysisId}` | propriétaire ou admin | — | 204 | 401, 403, 404 |
| GET | `/api/v1/analyses/{analysisId}/events` | propriétaire ou admin | — | `Page<AnalysisEventDto>` | 401, 403, 404 |

`AnalysisDto` proposé : `{ id, userId, keycloakSubject, status: PENDING|PROCESSING|COMPLETED|FAILED, analysisType: RULE_BASED|VISION_MODEL, source, score, realAge, skinAge, dateAnalyse, modelVersion, confidence, explanations[], recommendations[], imageRefs[], createdAt }`. Le `score` saisi manuellement aujourd'hui devient calculé et expliqué (M-07/M-08).

### 8.3 Alertes (`profil-ms`)

| Méthode | Chemin | Autorisation | Request DTO | Response DTO | Erreurs |
|---|---|---|---|---|---|
| GET | `/api/v1/alerts` | propriétaire (admin : filtre explicite) | pagination + `severity`, `read` | `Page<AlertDto>` | 401, 403 |
| GET | `/api/v1/alerts/{alertId}` | propriétaire ou admin | — | `AlertDto` | 401, 403, 404 |
| PATCH | `/api/v1/alerts/{alertId}/read` | propriétaire | `{"read":true}` | `AlertDto` | 400, 401, 403, 404 |
| DELETE | `/api/v1/alerts/{alertId}` | propriétaire ou admin | — | 204 | 401, 403, 404 |

`AlertDto` proposé : `{ id, utilisateurId, routineId, severity, detailsConflits[], read, createdAt, correlationId }`.

#### 8.3.1 Endpoint implémenté en phase 2 (noms français conservés)

| Méthode | Chemin implémenté | Autorisation | Requête | Réponse |
|---|---|---|---|---|
| GET | `/api/v1/alertes` | soi (`sub`) | `lu`, `severite`, `page` (≥0), `size` (1–100) | `{content, page, size, totalElements, totalPages, unreadCount}` |
| PATCH | `/api/v1/alertes/{id}/read` | propriétaire | — | alerte mise à jour (404 si autrui) |
| PATCH | `/api/v1/alertes/read-all` | propriétaire | — | nombre d'alertes marquées (non destructif) |

Aucun `userId` n'est accepté dans ces endpoints : l'identité est résolue par `CurrentUserService` depuis le `sub` du JWT vérifié. La route `/api/v1/**` est ajoutée au prédicat de la Gateway. L'ancien contrôleur `/alertes` reste disponible pour la compatibilité Feign/frontend, avec les mêmes vérifications d'ownership.

### 8.4 Routines (`routine-ms`)

| Méthode | Chemin | Autorisation | Request DTO | Response DTO | Erreurs |
|---|---|---|---|---|---|
| GET | `/api/v1/routines/current` | soi via `sub` | — | `RoutineDto` | 401, 403, 404 |
| POST | `/api/v1/routines/generate` | soi ou admin | `GenerateRoutineDto` (**`userId` interdit**, dérivé du JWT) | **202** `{correlationId, status}` | 400, 401, 403, 422, 503 |
| GET | `/api/v1/routines/{routineId}` | propriétaire ou admin | — | `RoutineDto` | 401, 403, 404 |
| PUT | `/api/v1/routines/{routineId}/steps` | propriétaire ou admin | `UpdateStepsDto` + `ruleVersion` | `RoutineDto` | 400, 401, 403, 404, 409 |
| POST | `/api/v1/routines/{routineId}/regenerate` | propriétaire ou admin | `{"reason": "..."}` | **202** `{correlationId}` | 400, 401, 403, 404, 503 |
| GET | `/api/v1/routines/history` | soi | pagination | `Page<RoutineHistoryDto>` | 401, 403 |
| GET | `/api/v1/routines/{routineId}/progress` | propriétaire | `date`, `period` | `RoutineProgressDto` | 400, 401, 403, 404 |
| GET | `/api/v1/ingredients/conflicts` | user/admin | pagination + `severity`, `ingredient` | `Page<IngredientRuleDto>` | 400, 401, 403 |

`RoutineDto` v1 proposé : `{ id, userId, skinType, amSteps[], pmSteps[], conflicts[], ruleVersion, generatedAt, lastUpdatedAt }` ; `generatedAt` devient **invariant** après la première génération (contrairement au code actuel).

#### 8.4.1 Endpoints réellement implémentés en phase 2 (contrat historique `/routines`)

Le service `routine-ms` expose historiquement ses routes sous la base `/routines` (proxy Vite et Feign existants). Pour ne pas casser ces appels, l'historique et le suivi journalier suivent la même convention. Le `userId` reste **dans le chemin** : le `OwnershipGuard` global le compare au `profileId` issu du `sub`, ce qui bloque l'IDOR avant même l'appel service.

| Méthode | Chemin implémenté | Autorisation | Requête | Réponse | Erreurs |
|---|---|---|---|---|---|
| GET | `/routines/user/:userId/history` | soi (garde global) | `page` (≥1), `limit` (1–100) | `{content, page, limit, totalElements, totalPages}` | 400, 401, 403 |
| GET | `/routines/user/:userId/progress` | soi | `date` (YYYY-MM-DD), `period` (AM\|PM) | `RoutineDailyProgress[]` | 400, 401, 403 |
| POST | `/routines/user/:userId/progress` | soi | `{date, period, routineId, completedStepOrders[], totalSteps}` | entrée upsertée | 400, 401, 403, 404 |
| GET | `/routines/user/:userId/progress/summary` | soi | — | `{userId, totalEntries, completedPeriods, completedDays, currentStreak, completionRate, lastActivityDate}` | 401, 403 |

**Comportements contractuels** :
- chaque régénération, édition manuelle ou changement de phototype crée un instantané immuable dans `routine_histories` (`reason` = `REGENERATED` | `MANUAL_EDIT` | `SKIN_TYPE_UPDATE`), avec `ruleVersion` ;
- `generatedAt` est écrit uniquement à la première génération (`$setOnInsert`) — le bug d'écrasement noté dans `AI_AUDIT.md` est corrigé ;
- l'unicité du suivi est garantie en base par l'index composé `(userId, date, period)` ; `completed` est **recalculé serveur** et ne peut pas être forgé par le client ;
- `routineId` doit appartenir à l'utilisateur authentifié (sinon 400) ;
- la date est validée comme date calendaire réelle (`2026-02-31` → 400), pas seulement par un regex.

> **Écart documenté** : les chemins cibles `/api/v1/routines/history` et `/api/v1/routines/{routineId}/progress` de la mission ne sont pas encore exposés tels quels. La logique métier et les contrôles d'accès sont identiques ; seul le préfixe/paramètre diffère. Le passage au contrat v1 final est prévu à la phase 8 avec la migration complète derrière la Gateway.

### 8.5 Assistant IA (`ai-service`, nouveau)

| Méthode | Chemin | Autorisation | Request DTO | Response DTO | Erreurs |
|---|---|---|---|---|---|
| GET | `/api/v1/ai/health` | monitoring interne ou admin | — | `{status, ollama:{available,models}, chroma:{available,collection}, degraded, version}` | 503 |
| POST | `/api/v1/ai/chat` | user/admin (Premium pour contexte enrichi) | `ChatRequestDto {conversationId?, message, language?, tools?}` | `ChatResponseDto` | 400, 401, 402, 403, 422, 429, 503, 504 |
| GET | `/api/v1/ai/conversations` | soi (`sub`) | pagination + `archived` | `Page<ConversationDto>` | 401, 403 |
| POST | `/api/v1/ai/conversations` | soi | `{"title?","language?"}` | **201** `ConversationDto` | 400, 401, 403 |
| GET | `/api/v1/ai/conversations/{conversationId}` | propriétaire | — | `ConversationDto {messages[]}` | 401, 403, 404 |
| PATCH | `/api/v1/ai/conversations/{conversationId}/archive` | propriétaire | `{"archived": true\|false}` | `ConversationDto` (`archivedAt` renseigné/vidé) | 400, 401, 403, 404 |
| DELETE | `/api/v1/ai/conversations/{conversationId}` | propriétaire | — | 204 | 401, 403, 404 |
| GET | `/api/v1/ai/knowledge/sources` | admin/technique | pagination | `Page<KnowledgeSourceDto>` | 401, 403 |
| POST | `/api/v1/ai/knowledge/ingest` | admin | `multipart/form-data` + métadonnées obligatoires | **202** `{jobId, status}` | 400, 401, 403, 415, 422 |
| GET | `/api/v1/ai/knowledge/search` | technique (debug, sans PII) | `q`, `topK` (4–6), `language`, `threshold` | `{chunks:[{chunk_id,source_id,title,score,extrait}]}` | 400, 401, 403, 503 |
| POST | `/api/v1/ai/analysis/explain` | propriétaire ou admin | `{analysisId?, routineId?, language}` | `ExplanationDto {text, citations[], limitations[], ruleVersion, modelVersion}` | 400, 401, 403, 404, 422, 503, 504 |
| POST | `/api/v1/ai/vision/analyze` *(extension cohérente avec `TARGET_ARCHITECTURE.md` §3.5)* | propriétaire, consentement image requis | `multipart/form-data` : `files` (1–5 PNG/JPEG ≤ 5 Mo), `imageConsent=true`, `language`, `analysisId?`, `question?` (≤ 500 caractères, **non interprétée**) | `VisionAnalysisDto` (qualité d'image uniquement tant qu'aucun modèle n'est audité) | 400, 401, 403, 415, 422, 503 |

`ChatResponseDto` proposé : `{ conversationId, messageId, answer, language, citations:[{source_id,title,chunk_id,score,extrait}], limitations[], modelVersion, degraded, toolCalls:[{name,decision}] }`. La mention « ceci ne remplace pas un dermatologue » est ajoutée par le filtre de sortie, jamais par le seul prompt.

> **Implémentation phase 10** : ces routes sont effectivement exposées par `ai-service` **derrière la Gateway** (`spring.cloud.gateway.routes[2]`, `Path=/api/v1/ai/**`, `order=0` pour battre le `/api/v1/**` générique de profil-ms). La Gateway vérifie le JWT puis `ai-service` le revérifie (JWKS + liste fermée d'issuers) ; l'identité est toujours le `sub`, jamais un `userId` de requête. Le frontend consomme `/api/v1/ai/**` via le proxy Vite (`AI_API_TARGET=http://localhost:9999`). Les conversations sont persistées en SQLite (`AI_CONVERSATIONS_DB`), avec `archived` en filtre de liste et suppression en cascade des messages. Le chatbot UI est en `/chat`, protégé par `RequireAuth`. Preuves : `docs/implementation/PHASE_10_REPORT.md`.

> **Implémentation phase 11** : `POST /vision/analyze` accepte aussi `question` (champ form optionnel, ≤ 500 caractères). La réponse contient `questionReceived` et `questionStatus="NOT_INTERPRETED"` ; le texte de la question n'est ni renvoyé, ni stocké, ni interprété. Le message localisé est produit par `QUESTION_NOT_INTERPRETED` dans `safety_service.py`. Le frontend `/chat` transmet le multipart via `aiApi.analyzeVision` et rend les réponses avec `AiMarkdown` (HTML/images désactivés, liens `http(s)` seulement). Aucun diagnostic ni comparaison de modèles Groq n'est introduit. Preuves : `docs/implementation/PHASE_11_REPORT.md`.

### 8.6 Abonnement / entitlements (`profil-ms` + module paiement)

| Méthode | Chemin | Autorisation | Request DTO | Response DTO | Erreurs |
|---|---|---|---|---|---|
| GET | `/api/v1/subscription/plans` | user/admin | — | `PlanDto[] {code,label,price,entitlements[]}` | 401 |
| GET | `/api/v1/subscription/me` | soi | — | `SubscriptionDto {planCode,status,currentPeriodEnd,autoRenew,canceledAt}` | 401, 404 |
| POST | `/api/v1/subscription/checkout` | soi | `{planCode, provider}` | **201** `{checkoutUrl, subscriptionId}` | 400, 401, 409, 422, 502 |
| POST | `/api/v1/subscription/cancel` | soi | `{"reason?"}` | `SubscriptionDto` | 401, 404, 409 |
| POST | `/api/v1/webhooks/payment` | signature HMAC du provider | corps brut + header de signature | 200 (idempotent) | 400 signature invalide, 409 rejeu |

Aucun de ces endpoints n'existe : R-16/R-17/M-19 sont **MISSING** (`REQUIREMENTS_TRACEABILITY.md`). Les droits sont vérifiés côté backend, jamais déduits d'un masquage de bouton dans le frontend.

---

## 9. Contrats RabbitMQ

### 9.1 État actuel — EXISTANT (avec défauts documentés)

Exchange : `skinbeauty.exchange`, type `direct`, durable. **Routing key = nom de la queue.** Déclaré dans `backend/profil-ms/.../config/RabbitMQConfig.java` et `backend/routine-ms/src/config/rabbitmq.config.ts`.

| Queue | Producteur | Consommateur | Payload EXISTANT | Effet |
|---|---|---|---|---|
| `analyse_terminee_queue` | `AnalyseService.save()` (`convertAndSend(queue, payload)` → **exchange par défaut `""`**, P1-1) | `AnalyseConsumerService` (`@RabbitSubscribe`, exchange `skinbeauty.exchange`, queue durable) | `{"userId":1,"skinScore":45,"skinType":"I","realAge":28,"skinAge":34}` | Génère/écrase la routine (upsert Mongo). |
| `profil_maj_queue` | `UtilisateurService.updateTypePeau()` (exchange par défaut, P1-1) | `ProfilConsumerService` | `{"userId":1,"newSkinType":"IV"}` | `updateSkinType` : SPF 50↔30, score **deviné 40/65** (P1-15). |
| `conflit_detecte_queue` | `ConflictProducerService.publishHighConflict()` (exchange `skinbeauty.exchange`, routing key = queue) | `AlerteConflitListener` (`@RabbitListener`, queue + binding déclarés dans `RabbitMQConfig.java`) | `{"userId":1,"routineId":"672f...","conflicts":[{"ingredientA":"Retinol","ingredientB":"AHA/BHA","severity":"high","recommendation":"Alterner les soirs pour éviter l'irritation"}],"severity":"high"}` | Crée une `AlerteConflit` en MySQL. |

Défauts factuels : (a) le **binding `conflit_detecte_queue` n'est pas commité** (P0-1) → alertes jamais livrées depuis un checkout propre ; (b) les producteurs Java publient sur l'exchange par défaut → messages perdus si la queue n'existe pas encore ; (c) `Jackson2JsonMessageConverter` est déclaré pour le `RabbitTemplate` mais aucun `SimpleRabbitListenerContainerFactory` ne l'applique au `@RabbitListener` (P1-2) ; (d) les consommateurs NestJS `catch` sans re-raise (anti retry infini, mais perte silencieuse) ; (e) **aucun DLQ, TTL, retry borné, correlation ID ni idempotence**. La sévérité globale publiée est calculée `high > medium > low` dans `ConflictProducerService`.

### 9.2 Envelope PROPOSÉE (tous événements)

```jsonc
{
  "messageId": "7c9e6679-7425-40de-944b-e07fc1f90ae7",
  "correlationId": "9f1c2b3a-...",
  "timestamp": "2026-11-19T20:00:00Z",
  "schemaVersion": "1.0.0",
  "producer": "profil-ms",
  "idempotencyKey": "analysis:123:completed:v1",
  "payload": { /* objet métier */ }
}
```

Règles proposées : `messageId` UUID unique ; `correlationId` propagé depuis l'en-tête HTTP `X-Correlation-Id` ; `schemaVersion` sémantique ; `idempotencyKey` stockée avec accusé de réception (rejeu = ACK sans effet de bord) ; `timestamp` UTC ISO‑8601 ; logging sans contenu personnel.

### 9.3 Événements PROPOSÉS (routing keys et payloads)

| Routing key | Producteur → Consommateur | `payload` (essentiel) | Remplace / étend |
|---|---|---|---|
| `skin.analysis.requested` | profil-ms → routine-ms/ai-service | `{analysisId, userId, skinType, skinScore, realAge, skinAge, requestedAt}` | Nouveau ; `analyse_terminee_queue` conservé en compatibilité. |
| `skin.analysis.completed` | ai-service → profil-ms | `{analysisId, userId, status:"COMPLETED", score, confidence, modelVersion, explanation}` | Nouveau. |
| `skin.analysis.failed` | ai-service/routine-ms → profil-ms | `{analysisId, userId, reason, retryable, attempt}` | Nouveau ; met le statut `FAILED`. |
| `routine.generated` | routine-ms → profil-ms/ai-service | `{routineId, userId, ruleVersion, generatedAt, conflicts[]}` | Nouveau ; `generatedAt` = date de première génération. |
| `routine.updated` | routine-ms → ai-service | `{routineId, userId, updatedAt, changedPeriod:"AM"\|"PM"}` | Nouveau. |
| `conflit_detecte_queue` | routine-ms → profil-ms | payload actuel **enveloppé** | Compatibilité ascendante pendant la migration. |
| `ai.analysis.completed` | ai-service → profil-ms/routine-ms | `{analysisId, userId, imageQuality, detectedFeatures[], modelVersion, limitations[], status}` | Nouveau ; **jamais de pathologie sans modèle audité**. |

### 9.4 Fiabilité PROPOSÉE

- Un seul exchange producteur/consommateur : `skinbeauty.exchange` ; correction des `convertAndSend(queue, payload)` Java en `convertAndSend(EXCHANGE, ROUTING_KEY, payload)`.
- DLX `skinbeauty.dlx` + une DLQ par queue (`<queue>.dlq`) ; après N tentatives avec backoff, message rejeté vers la DLQ avec raison et `correlationId`.
- Idempotence : table `processed_messages(message_id, consumer, processed_at)` ; un rejeu est ACKé sans réécriture.
- Converter JSON appliqué côté `@RabbitListener` (`SimpleRabbitListenerContainerFactory`) ; tests publish/consume pour les 3 queues.
- Monitoring : profondeur des files, taux DLQ, latence de traitement dans Prometheus/Grafana, sans payload.

---

## 10. Matrice de migration et statuts

| Domaine | État au 2026-11-19 | Cible `/api/v1` | Statut |
|---|---|---|---|
| CRUD utilisateurs | 9 routes non versionnées, directes, non protégées | `/me/profile`, `/users/**`, `sub` Keycloak | **EXISTANT** → **PROPOSED** |
| Analyses | 4 routes ; `DELETE` manquant côté backend | `/analyses/**`, statuts, 202 asynchrone | **PARTIAL / BROKEN** → **PROPOSED** |
| Alertes | 2 routes GET, non paginées, binding non commité | `/alerts/**`, `read`, filtres, pagination | **PARTIAL** → **PROPOSED** |
| Routines | 7 routes + `/health`, pas de guard | `/routines/**`, ownership, `ruleVersion` | **EXISTANT** → **PROPOSED** |
| Moteur de règles | 4 AM + 3 PM + 8 conflits | conservé, source de vérité | **DONE** (défauts logiques **BROKEN**) |
| API AI | aucune route | `/ai/health|chat|conversations|knowledge|analysis/explain` | **MISSING** → **PROPOSED** |
| Vision | aucun upload, aucun modèle | `/ai/vision/analyze`, qualité d'image seulement | **MISSING** → **PROPOSED** |
| Abonnement | aucun plan, aucun entitlement | `/subscription/**`, webhooks signés | **MISSING** → **PROPOSED** |
| Versionnage `/api/v1` | aucun chemin versionné | toutes les routes ci-dessus | **MISSING** → **PROPOSED** |
| Schéma d'erreur uniforme | formats Spring + Nest + `Error` frontend | `error.code/details/correlationId` | **MISSING** → **PROPOSED** |
| Pagination | tableaux nus | `Page<T>` | **MISSING** → **PROPOSED** |
| RabbitMQ | 3 payloads nus, exchange par défaut côté Java, binding non commité | envelope + DLQ + idempotence | **BROKEN** → **PROPOSED** |
| Sécurité JWT | Gateway contournée ; CORS `*` ; ROPC | PKCE/BFF, ownership backend, `sub` | **BROKEN** → **PROPOSED** |

Ordre de migration recommandé : (1) corriger les défauts P0/P1 et committer les correctifs non versionnés ; (2) ajouter les routes `/api/v1` **en parallèle** des routes existantes ; (3) basculer le frontend sur la Gateway ; (4) retirer les anciennes routes après vérification des tests de contrat. Aucune suppression de route existante ne doit précéder l'étape 3.

> **État phase 10** : le tableau ci-dessus décrit l'état historique au 2026-11-19. Depuis, `/api/v1/ai/**` est **implémenté** (route Gateway dédiée + chatbot UI branché) et les conversations sont persistées ; les proxys Vite directs pour profil-ms/routine-ms subsistent et restent un risque documenté (SEC-04).

---

## 11. Sources consultées

- `AGENT_HANDOFF.md` (§4.3‑4.6, §5, §8, §13), `GUIDE_PROJET.md` (§8, §10, §12, §15).
- `backend/profil-ms/src/main/java/tn/esprit/microservice/profilms/controller/{Welcome,Utilisateur,Analyse,Alerte}Controller.java`, `dto/*.java`, `entity/*.java`, `service/{Analyse,Utilisateur}Service.java`, `feign/RoutineClient.java`, `config/RabbitMQConfig.java`, `messaging/AlerteConflitListener.java`.
- `backend/routine-ms/src/main.ts`, `src/routines/{routines.controller.ts,routines.service.ts,routines.module.ts,schemas/routine.schema.ts,dto/*.ts}`, `src/health/health.controller.ts`, `src/messaging/*.ts`, `src/config/rabbitmq.config.ts`.
- `backend/gateway/src/main/java/tn/esprit/microservice/gateway/SecurityConfig.java`, `backend/gateway/src/main/resources/application.properties`.
- `frontend/src/lib/api.ts`, `frontend/src/lib/keycloak.ts`, `frontend/vite.config.ts`.
- `docs/architecture/TARGET_ARCHITECTURE.md`, `docs/audit/REQUIREMENTS_TRACEABILITY.md`, `docs/implementation/IMPLEMENTATION_ROADMAP.md` (documents de cible, non preuves d'implémentation).

**Fin du document des contrats d'API.**

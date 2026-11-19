# SkinBeauty — Documentation Complète du Projet

> **Destinataire :** n'importe quel outil (IA, LLM), n'importe quel ingénieur logiciel, n'importe quel nouveau développeur.
> **Objectif :** comprendre le projet dans son ensemble sans avoir à lire chaque fichier source.
> **Statut :** projet fonctionnel, architecture microservices, prêt pour Docker Compose.

---

## 1. PRÉSENTATION GÉNÉRALE

**SkinBeauty** est une application de compagnon dermatologique propulsée par l'IA. Elle permet à un utilisateur de :

1. Créer un profil utilisateur (nom, email, type de peau Fitzpatrick I–VI).
2. Réaliser une analyse cutanée (score 0–100, âge réel, âge estimé de la peau).
3. Générer automatiquement une routine de soin personnalisée **AM (matin)** et **PM (soir)** via un moteur IA à base de règles.
4. Détecter les conflits d'ingrédients (ex: Rétinol + AHA/BHA = conflit élevé).
5. Recevoir des alertes de conflits via RabbitMQ.
6. Suivre l'évolution de son score de peau via un graphique.
7. Authentification et gestion des rôles via **Keycloak** (user = lecture, admin = écriture).

**Slogan :** *Votre peau est une lettre d'amour, écrite un rituel à la fois.*

---

## 2. ARCHITECTURE GLOBALE (Vue d'ensemble)

```
┌─────────────────────────────────────────────────────────────────────────┐
│                         FRONTEND (React 19 + TanStack Router)           │
│                         shadcn/ui + Tailwind + Framer Motion            │
│                              Port : 3000 (dev)                          │
└───────────────────────────────────┬─────────────────────────────────────┘
                                    │ HTTP + JWT (Keycloak)
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│              GATEWAY — Spring Cloud Gateway (port 9999)                 │
│        Keycloak OAuth2 Resource Server + contrôle d'accès par rôles     │
│        ROLE_USER (GET) / ROLE_ADMIN (POST, PUT, DELETE)                 │
└──────────┬──────────────────────────────────┬───────────────────────────┘
           │ lb://PROFIL-MS                   │ lb://ROUTINE-MS
           ▼                                  ▼
┌──────────────────────┐          ┌─────────────────────────────────────┐
│   profil-ms (8081)   │          │     routine-ms (3001)               │
│  Spring Boot 3 + JPA │          │     NestJS 10 + Mongoose            │
│  Base : MySQL (3306) │◄────────►│ Base : MongoDB (27017)              │
│  - Utilisateurs      │  OpenFeign│  - Routines AM/PM IA                │
│  - Analyses cutanées │  (sync)  │  - Moteur expert règles               │
│  - Alertes conflits  │          │  - Détecteur de conflits              │
└──────────┬───────────┘          └─────────────┬────────────────────────┘
           │                                     │
           └──────────┬──────────────────────────┘
                      │ RabbitMQ (async, 3 queues)
                      ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                    RabbitMQ (5672 AMQP / 15672 UI)                      │
│  Queues : analyse_terminee_queue | profil_maj_queue | conflit_detecte_queue│
└─────────────────────────────────────────────────────────────────────────┘

┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐
│ Eureka   │  │ Config   │  │Keycloak  │  │Prometheus│  │ Grafana  │
│ 8761     │  │ 8888     │  │ 8099     │  │ 9090     │  │ 3000     │
│ (registre│  │ (config  │  │ (auth/   │  │ (métriques│  │ (dashboards│
│  de serv.│  │  central)│  │  rôles)  │  │  JVM/bus.)│  │          │
└──────────┘  └──────────┘  └──────────┘  └──────────┘  └──────────┘
```

### Flux de données principal (cas d'usage typique)

1. **Utilisateur crée une analyse** → `POST /analyses` (profil-ms) → sauvegarde MySQL → publie sur `analyse_terminee_queue` (RabbitMQ).
2. **routine-ms consomme** `analyse_terminee_queue` → génère routine AM/PM (moteur IA) → détecte conflits → upsert MongoDB.
3. Si conflit **HIGH** → publie sur `conflit_detecte_queue`.
4. **profil-ms consomme** `conflit_detecte_queue` → stocke `AlerteConflit` en MySQL.
5. **Frontend** lit via Gateway → affiche routine, conflits, alertes, graphique.

---

## 3. STACK TECHNOLOGIQUE

| Couche | Technologie | Version | Rôle |
|--------|-------------|---------|------|
| Frontend | React + TanStack Router + TanStack Start | 19 | SPA, routing fichier, SSR ready |
| UI | shadcn/ui + Tailwind CSS | — | Composants, design system |
| Animations | Framer Motion | — | Transitions, effets 3D, glow |
| Graphiques | Recharts | — | Évolution score de peau |
| Auth | Keycloak | 26.3.1 | OIDC/OAuth2, realms, rôles |
| Backend Java | Spring Boot 3 | — | profil-ms, gateway, eureka, config-server |
| Backend Node | NestJS 10 | — | routine-ms |
| DB profil-ms | MySQL 8 | — | Utilisateurs, analyses, alertes |
| DB routine-ms | MongoDB 7 | — | Routines (documents flexibles) |
| Messaging | RabbitMQ 3 | — | Communication asynchrone |
| Service discovery | Netflix Eureka | — | Registre de services |
| Config centralisée | Spring Cloud Config | — | Properties externalisées |
| API Gateway | Spring Cloud Gateway | — | Point d'entrée unique, sécurité JWT |
| Containerisation | Docker + Docker Compose | — | 11 services orchestrés |
| Monitoring | Prometheus + Grafana | — | Métriques JVM + business |
| CI/CD | GitHub Actions | — | Build Maven/NestJS/Frontend, Docker push |

---

## 4. MICROSERVICES (Détail par service)

### 4.1 Eureka Server (`backend/eureka-server`)
- **Port :** 8761
- **Rôle :** Registre de découverte de services. Chaque microservice s'y enregistre au démarrage.
- **Dashboard :** http://localhost:8761
- **Spring Boot** + `@EnableEurekaServer`
- Ne s'enregistre pas lui-même (`register-with-eureka=false`, `fetch-registry=false`)

### 4.2 Config Server (`backend/config-server`)
- **Port :** 8888
- **Rôle :** Serveur de configuration centralisée (Spring Cloud Config). Sert les fichiers `.properties` depuis `src/main/resources/config/`.
- **Mode :** natif (classpath)
- **Fichiers servis :**
  - `application.properties` (config globale)
  - `config/routine-ms.properties` → `welcome.message`
  - `config/profil-ms.properties` → `welcome.message`
- **Dashboard :** http://localhost:8888

### 4.3 profil-ms (`backend/profil-ms`)
- **Port :** 8081
- **Technologie :** Spring Boot 3 + Spring Data JPA + Lombok
- **Base de données :** MySQL (`profil_db`)
- **Rôle :** Gestion des utilisateurs, analyses cutanées, alertes de conflits. Appel synchrone vers routine-ms via OpenFeign. Publication asynchrone via RabbitMQ.
- **Entités JPA :**
  - `Utilisateur` (id, nom, prenom, email, typePeau Fitzpatrick I–VI)
  - `AnalyseCutanee` (id, utilisateur FK, score, ageReel, agePeau, dateAnalyse)
  - `AlerteConflit` (id, utilisateurId, routineId, severite, detailsConflits, dateAlerte)
- **Repositories :** `UtilisateurRepository`, `AnalyseCutaneeRepository`, `AlerteConflitRepository`
- **Services :**
  - `UtilisateurService` — CRUD + `updateTypePeau()` (publie sur `profil_maj_queue`)
  - `AnalyseService` — CRUD + `save()` (publie sur `analyse_terminee_queue`)
  - `AlerteService` — lecture des alertes
- **Contrôleurs REST :**
  - `UtilisateurController` — `/utilisateurs` (CRUD, type-peau, routine via Feign, conflits via Feign, régénérer)
  - `AnalyseController` — `/analyses` (CRUD, par utilisateur)
  - `AlerteController` — `/alertes` (liste, par utilisateur)
  - `WelcomeController` — `/welcome` (test Config Server)
- **Client Feign :** `RoutineClient` (`@FeignClient(name="ROUTINE-MS")`) — appelle `routine-ms` via Eureka load balancing.
- **RabbitMQ :**
  - Producteur : `analyse_terminee_queue`, `profil_maj_queue`
  - Consommateur : `conflit_detecte_queue` via `AlerteConflitListener`
- **Configuration RabbitMQ :** exchange direct `skinbeauty.exchange`, queues durables, `Jackson2JsonMessageConverter`

### 4.4 routine-ms (`backend/routine-ms`)
- **Port :** 3001
- **Technologie :** NestJS 10 + TypeScript + Mongoose (MongoDB)
- **Base de données :** MongoDB (`routine-db`)
- **Rôle :** Moteur IA de génération de routines, détection de conflits, CRUD des routines, consumers RabbitMQ.
- **Modules NestJS :**
  - `AppModule` — racine, configure ConfigModule, MongooseModule, importe les 3 modules métier + HealthController
  - `RoutinesModule` — CRUD routines, dépend AiEngineModule + MessagingModule (forwardRef pour dépendance circulaire)
  - `AiEngineModule` — `RecommendationService` + `ConflictDetectorService` (exportés)
  - `MessagingModule` — RabbitMQ config + 3 services (producteur + 2 consumers)
  - `HealthController` — `GET /health` (retourne `{status:'UP', service:'routine-ms'}`)
- **Schémas Mongoose :**
  - `Routine` — userId (unique), skinType (I–VI), amSteps[], pmSteps[], conflicts[], generatedAt, lastUpdatedAt
  - `RoutineStep` (sous-document) — order, category, productName, activeIngredient, notes
  - `IngredientConflict` (sous-document) — ingredientA, ingredientB, severity (low/medium/high), recommendation
- **DTOs (class-validator + class-transformer + Swagger) :**
  - `GenerateRoutineDto` — userId, skinType (enum I–VI), skinScore (0–100), realAge, skinAge
  - `UpdateStepsDto` — period (AM\|PM), steps[] (RoutineStepDto[])
- **Contrôleur REST :** `RoutinesController` — base path `/routines`
  - `POST /routines/generate` — génère/régénère routine (IA + conflits + publication si HIGH)
  - `GET /routines` — liste toutes (admin/démo)
  - `GET /routines/user/:userId` — routine complète d'un utilisateur
  - `GET /routines/user/:userId/conflicts` — seuls les conflits
  - `PUT /routines/user/:userId/steps` — met à jour étapes AM ou PM (recalcule conflits)
  - `DELETE /routines/user/:userId` — supprime
  - `GET /routines/:id` — par ObjectId MongoDB
- **Swagger :** http://localhost:3001/api-docs
- **Eureka :** s'enregistre comme `ROUTINE-MS` (non bloquant si Eureka indisponible)
- **Moteur IA (`AiEngineModule`) :**
  - `RecommendationService` — génère étapes AM et PM de manière déterministe (pas d'appel LLM externe)
    - AM : Nettoyant doux → Sérum Vitamine C (si skinScore < 70) → Hydratant → SPF 50 (types I–II) ou SPF 30 (types III–VI)
    - PM : Nettoyant → Rétinol (si skinScore < 50) ou Niacinamide (sinon) → Hydratant riche
  - `ConflictDetectorService` — compare toutes les paires d'ingrédients actifs (AM + PM) contre `INGREDIENT_RULES` (base de connaissances bidirectionnelle)
  - `knowledge-base/ingredient-rules.ts` — 8 règles figées (Retinol+Vitamin C medium, Retinol+AHA/BHA high, Retinol+Benzoyl Peroxide high, Vitamin C+AHA/BHA medium, Niacinamide+Vitamin C low, etc.)
- **Messaging (`MessagingModule`) :**
  - `ConflictProducerService` — publie sur `conflit_detecte_queue` quand conflit HIGH détecté (payload : `{userId, routineId, conflicts, severity}`)
  - `AnalyseConsumerService` — consomme `analyse_terminee_queue`, appelle `routinesService.generateRoutine()`
  - `ProfilConsumerService` — consomme `profil_maj_queue`, appelle `routinesService.updateSkinType()` (réajuste SPF selon nouveau type Fitzpatrick)
- **RabbitMQ :** exchange `skinbeauty.exchange` (direct), 3 queues durables

### 4.5 Gateway (`backend/gateway`)
- **Port :** 9999
- **Technologie :** Spring Cloud Gateway + Spring Security OAuth2 Resource Server (JWT)
- **Rôle :** Point d'entrée unique. Route les requêtes vers profil-ms ou routine-ms via Eureka (`lb://`). Sécurise avec Keycloak.
- **Routes :**
  - `/utilisateurs/**, /analyses/**, /alertes/**, /welcome` → `lb://PROFIL-MS`
  - `/routines/**, /health` → `lb://ROUTINE-MS`
- **Sécurité :**
  - Endpoints publics : `/actuator/**`, `/eureka/**`, `/api-docs/**`, `/swagger-ui/**`, `/v3/api-docs/**`
  - GET (lecture) : `ROLE_user` ou `ROLE_admin`
  - POST/PUT/DELETE (écriture) : `ROLE_admin` uniquement (sauf `POST /routines/**` ouvert à user et admin)
  - Tout le reste : authentifié (JWT valide)
- **KeycloakRoleConverter** — extrait `realm_access.roles` du JWT et mappe en `ROLE_<role>`
- **Configuration :** issuer-uri et jwk-set-uri pointent vers Keycloak `http://keycloak:8099/realms/SkinBeautyRealm`

### 4.6 Keycloak
- **Port :** 8099
- **Realm :** `SkinBeautyRealm`
- **Admin :** admin/admin
- **Client :** `skinbeauty-frontend` (public, PKCE)
- **Rôles realm :** `user` (lecture), `admin` (écriture)
- **Flow dev :** Resource Owner Password Credentials (username/password)
- **Fichiers d'import realm :** `backend/keycloak/SkinBeautyRealm-realm.json`, `skinbeauty-realm.json`, `deepskyn-realm.json`

### 4.7 Monitoring (`backend/monitoring/`)
- **Prometheus** — port 9090, scrappe les endpoints `/actuator/prometheus` des services Spring Boot
- **Grafana** — port 3000, admin/admin, datasources + dashboards provisionnés
- **Fichiers :** `prometheus.yml`, `grafana/datasources/prometheus.yml`, `grafana/dashboards/dashboard.yml`

---

## 5. COMMUNICATION INTER-SERVICES

### 5.1 Synchrone — OpenFeign (profil-ms → routine-ms)

| Endpoint | Méthode | Description |
|----------|---------|-------------|
| `GET /routines/user/{userId}` | GET | Récupère la routine complète AM/PM + conflits |
| `GET /routines/user/{userId}/conflicts` | GET | Récupère uniquement les conflits |
| `POST /routines/generate` | POST | Génère/régénère une routine via moteur IA |

Résolution du service : Eureka (`lb://ROUTINE-MS`) via Spring Cloud LoadBalancer.

### 5.2 Asynchrone — RabbitMQ (3 queues, exchange direct `skinbeauty.exchange`)

| Queue | Producteur | Consommateur | Déclencheur |
|-------|-----------|--------------|-------------|
| `analyse_terminee_queue` | profil-ms (`AnalyseService.save`) | routine-ms (`AnalyseConsumerService`) | POST /analyses |
| `profil_maj_queue` | profil-ms (`UtilisateurService.updateTypePeau`) | routine-ms (`ProfilConsumerService`) | PUT /utilisateurs/{id}/type-peau |
| `conflit_detecte_queue` | routine-ms (`ConflictProducerService`) | profil-ms (`AlerteConflitListener`) | Conflit HIGH détecté |

### 5.3 Contrats de payload (figés)

**analyse_terminee_queue** (profil-ms → routine-ms) :
```json
{ "userId": 1, "skinScore": 65, "skinType": "II", "realAge": 28, "skinAge": 32 }
```

**profil_maj_queue** (profil-ms → routine-ms) :
```json
{ "userId": 1, "newSkinType": "III" }
```

**conflit_detecte_queue** (routine-ms → profil-ms) :
```json
{ "userId": 1, "routineId": "ObjectId...", "conflicts": [...], "severity": "high" }
```

---

## 6. MODÈLE DE DONNÉES

### 6.1 MySQL (profil-ms)

**Table `utilisateurs`**
| Champ | Type | Contraintes |
|-------|------|-------------|
| id | Long | PK, auto-incrément |
| nom | String | NOT NULL |
| prenom | String | NOT NULL |
| email | String | NOT NULL, unique |
| typePeau | String | NOT NULL (Fitzpatrick I–VI) |

**Table `analyses_cutanees`**
| Champ | Type | Contraintes |
|-------|------|-------------|
| id | Long | PK, auto-incrément |
| utilisateur_id | Long | FK → utilisateurs(id), NOT NULL |
| score | int | NOT NULL (0–100) |
| ageReel | int | NOT NULL |
| agePeau | int | NOT NULL |
| dateAnalyse | LocalDate | NOT NULL |

**Table `alertes_conflits`**
| Champ | Type | Contraintes |
|-------|------|-------------|
| id | Long | PK, auto-incrément |
| utilisateurId | Long | NOT NULL |
| routineId | String | NOT NULL |
| severite | String | NOT NULL |
| detailsConflits | List<String> | @ElementCollection (table `alerte_details`) |
| dateAlerte | LocalDateTime | NOT NULL |

### 6.2 MongoDB (routine-ms)

**Collection `routines`** (document unique par `userId`)
```json
{
  "_id": ObjectId,
  "userId": 1,
  "skinType": "II",
  "amSteps": [
    { "order": 1, "category": "cleanser", "productName": "Nettoyant doux à la glycérine", "activeIngredient": "Glycerin", "notes": "..." },
    { "order": 2, "category": "serum", "productName": "Sérum éclat à la Vitamine C 15%", "activeIngredient": "Vitamin C", "notes": "..." },
    { "order": 3, "category": "moisturizer", "productName": "Crème hydratante à l'acide hyaluronique", "activeIngredient": "Hyaluronic Acid", "notes": "..." },
    { "order": 4, "category": "sunscreen", "productName": "Écran solaire SPF 50 protection maximale", "activeIngredient": "SPF", "notes": "..." }
  ],
  "pmSteps": [
    { "order": 1, "category": "cleanser", "productName": "Huile démaquillante douce", "activeIngredient": "Jojoba Oil", "notes": "..." },
    { "order": 2, "category": "treatment", "productName": "Sérum Rétinol 0.3% (débutant)", "activeIngredient": "Retinol", "notes": "..." },
    { "order": 3, "category": "moisturizer", "productName": "Crème de nuit réparatrice", "activeIngredient": "Hyaluronic Acid", "notes": "..." }
  ],
  "conflicts": [
    { "ingredientA": "Retinol", "ingredientB": "Vitamin C", "severity": "medium", "recommendation": "Utiliser à des moments différents" }
  ],
  "generatedAt": ISODate,
  "lastUpdatedAt": ISODate
}
```

---

## 7. MOTEUR IA — RÈGLES DE GÉNÉRATION (déterministe, pas de LLM)

### 7.1 Rituel AM (Matin)
| Ordre | Étape | Condition |
|-------|-------|-----------|
| 1 | Nettoyant doux à la glycérine | Toujours |
| 2 | Sérum Vitamine C 15% | Si `skinScore < 70` |
| 3 | Hydratant à l'acide hyaluronique | Toujours |
| 4 | Écran solaire SPF 50 | Si type Fitzpatrick I–II |
| 4 | Écran solaire SPF 30 | Si type Fitzpatrick III–VI |

### 7.2 Rituel PM (Soir)
| Ordre | Étape | Condition |
|-------|-------|-----------|
| 1 | Huile démaquillante douce | Toujours |
| 2 | Sérum Rétinol 0.3% | Si `skinScore < 50` |
| 2 | Sérum Niacinamide 10% + Zinc 1% | Si `skinScore >= 50` |
| 3 | Crème de nuit réparatrice | Toujours |

### 7.3 Détection de conflits d'ingrédients

| Ingrédient A | Ingrédient B | Sévérité | Action / Recommandation |
|-------------|-------------|----------|------------------------|
| Retinol | Vitamin C | medium | Utiliser à des moments différents (matin/soir) |
| Retinol | AHA/BHA | **high** | Alterner les soirs → publie sur `conflit_detecte_queue` |
| Retinol | Benzoyl Peroxide | **high** | Ne jamais combiner → publie sur `conflit_detecte_queue` |
| Vitamin C | AHA/BHA | medium | Espacer l'application de quelques heures |
| Niacinamide | Vitamin C | low | Généralement compatible, à dose modérée |
| Retinol | Hyaluronic Acid | low | Appliquer l'acide hyaluronique après le rétinol |
| AHA/BHA | Benzoyl Peroxide | medium | Peut provoquer irritation excessive — utiliser en alternance |
| SPF | AHA/BHA | low | Appliquer le SPF après les acides, ne pas mélanger directement |

Algorithme : extraire tous les `activeIngredient` des étapes AM + PM, générer toutes les paires (i, j) sans doublons, vérifier contre `INGREDIENT_RULES` (comparaison bidirectionnelle A+B = B+A).

---

## 8. SÉCURITÉ — KEYCLOAK + GATEWAY

### 8.1 Rôles
| Rôle | Droits |
|------|--------|
| `user` | Lecture seule (GET) sur tous les endpoints exposés par la Gateway |
| `admin` | CRUD complet (POST, PUT, DELETE) + accès sélecteur utilisateur |

### 8.2 Règles d'accès (Gateway SecurityConfig)

| Chemin | Méthode | Rôle requis |
|--------|---------|-------------|
| `/actuator/**`, `/eureka/**` | tous | public |
| `/api-docs/**`, `/swagger-ui/**`, `/v3/api-docs/**` | tous | public |
| `/utilisateurs/**`, `/analyses/**`, `/alertes/**`, `/routines/**`, `/welcome`, `/health` | GET | `user` ou `admin` |
| `/utilisateurs/**` | POST, PUT, DELETE | `admin` |
| `/analyses/**` | POST | `admin` |
| `/routines/**` | POST | `user` ou `admin` |
| tout le reste | tous | authentifié |

### 8.3 Authentification Frontend
- Flow : Resource Owner Password Credentials (dev) via `keycloak.ts`
- Token stocké en mémoire (pas localStorage)
- Injection automatique dans header `Authorization: Bearer <token>` via `apiFetch()`
- Refresh automatique si expiration < 10s
- Résolution utilisateur : match `preferred_username` Keycloak avec email (partie avant `@`) dans `utilisateurApi.getAll()`

---

## 9. FRONTEND — ROUTES ET FONCTIONNALITÉS

### 9.1 Stack
- React 19, TanStack Start + TanStack Router (routing fichier), Tailwind CSS, shadcn/ui, Framer Motion, Recharts, Sonner (toasts), React Hook Form + Zod, TanStack Query (serveur state)

### 9.2 Routes (fichier-based, `src/routes/`)

| Fichier | URL | Rôle |
|---------|-----|------|
| `index.tsx` | `/` | Landing page (hero, carousel vidéo, benefits, comment ça marche, stats, quotes, témoignages) |
| `auth.tsx` | `/auth` | Login / Register via Keycloak (mode démo si Keycloak indisponible) |
| `dashboard.tsx` | `/dashboard` | Tableau de bord : profil, type Fitzpatrick, score peau (GlowRing), alertes conflits, statuts du jour, CTA vers routine |
| `routine.tsx` | `/routine` | Rituels AM/PM : sélection période, étapes avec détails, toggle "fait", régénération, affichage conflits, sélection utilisateur (admin) |
| `analysis.tsx` | `/analysis` | Historique analyses, formulaire nouvelle analyse (déclenche génération auto via RabbitMQ), graphique évolution score (Recharts), objectifs |
| `notifications.tsx` | `/notifications` | Alertes de conflits (RabbitMQ → profil-ms) + rappels beauté statiques, sélecteur utilisateur (admin) |
| `settings.tsx` | `/settings` | Préférences UI + mise à jour type Fitzpatrick (publie sur `profil_maj_queue`), sélecteur utilisateur (admin) |
| `__root.tsx` | — | App shell (QueryClientProvider, Toaster, error/not-found boundaries) |

### 9.3 Couche API frontend (`src/lib/api.ts`)
Appels vers `profil-ms` (via PROFIL_BASE) et `routine-ms` direct (via ROUTINE_BASE). Injection JWT automatique.

**Groupes :**
- `utilisateurApi` — getAll, getById, create, update, delete, updateTypePeau, getRoutine (Feign), getConflits (Feign), regenererRoutine (Feign)
- `analyseApi` — getAll, getById, getByUtilisateur, create (déclenche `analyse_terminee_queue`)
- `alerteApi` — getAll, getByUtilisateur
- `routineApi` — getAll, getById, getByUserId, getConflicts, generate, delete, health
- `configApi` — getWelcome (test Config Server)

### 9.4 Composants UI principaux
- `AppShell` — layout avec AmbientBackground + Navbar + main animé
- `Navbar` — navigation (marketing vs app variant), ThemeToggle, lien CTA
- `ThemeToggle` — clair/sombre, persistance localStorage
- `GlowRing` — anneau animé affichant le score de peau (0–100)
- `AmbientBackground` — cercles flous animés + sparkles

### 9.5 Hooks
- `useAuth` — état d'authentification (isLoggedIn, isAdmin, currentUser, loading), résout l'utilisateur via Keycloak + profil-ms

---

## 10. INFRASTRUCTURE — DOCKER COMPOSE (11 services)

| Service | Image / Build | Port hôte | Rôle |
|---------|--------------|-----------|------|
| mysql | mysql:8 | 3307 | Base profil_db |
| mongo | mongo:7 | 27017 | Base routine-db |
| rabbitmq | rabbitmq:3-management | 5672 / 15672 | Broker + UI |
| keycloak | quay.io/keycloak/keycloak:26.3.1 | 8099 | Auth + rôles (import realm) |
| eureka-server | build ./eureka-server | 8761 | Registre services |
| config-server | build ./config-server | 8888 | Config centralisée |
| profil-ms | build ./profil-ms | 8081 | Microservice Java (MySQL) |
| routine-ms | build ./routine-ms | 3001 | Microservice NestJS (MongoDB) |
| gateway | build ./gateway | 9999 | API Gateway + sécurité |
| prometheus | prom/prometheus:v2.51.0 | 9090 | Métriques |
| grafana | grafana/grafana:10.4.2 | 3000 | Dashboards |

**Lancement :** `cd backend && docker-compose up --build`

**Vérifications :**
- Eureka : http://localhost:8761
- RabbitMQ UI : http://localhost:15672 (guest/guest)
- Swagger routine-ms : http://localhost:3001/api-docs
- Prometheus : http://localhost:9090
- Grafana : http://localhost:3000 (admin/admin)
- Keycloak : http://localhost:8099 (admin/admin)
- Gateway test (sans token → 401) : `curl http://localhost:9999/utilisateurs`
- Config test : `curl http://localhost:8081/welcome`

---

## 11. VARIABLES D'ENVIRONNEMENT

### routine-ms (`.env` / docker)
| Variable | Défaut | Description |
|----------|--------|-------------|
| PORT | 3001 | Port HTTP |
| MONGO_URI | mongodb://localhost:27017/routine-db | Connexion MongoDB |
| EUREKA_HOST | localhost | Host Eureka |
| EUREKA_PORT | 8761 | Port Eureka |
| RABBITMQ_URI | amqp://guest:guest@localhost:5672 | URI RabbitMQ |
| SERVICE_NAME | ROUTINE-MS | Nom Eureka |
| SERVICE_HOST | routine-ms | Hostname instance |
| SERVICE_IP | routine-ms | IP instance |

### profil-ms (application.properties / docker)
| Variable | Défaut | Description |
|----------|--------|-------------|
| SPRING_DATASOURCE_URL | jdbc:mysql://mysql:3306/profil_db | URL MySQL |
| SPRING_DATASOURCE_USERNAME | root | User MySQL |
| SPRING_DATASOURCE_PASSWORD | root | Password MySQL |
| SPRING_JPA_HIBERNATE_DDL_AUTO | update | Stratégie DDL |
| EUREKA_CLIENT_SERVICEURL_DEFAULTZONE | http://eureka-server:8761/eureka | Eureka |
| SPRING_RABBITMQ_HOST | rabbitmq | Host RabbitMQ |
| SPRING_CONFIG_IMPORT | optional:configserver:http://config-server:8888 | Config server |

### Gateway
| Variable | Défaut | Description |
|----------|--------|-------------|
| EUREKA_CLIENT_SERVICEURL_DEFAULTZONE | http://eureka-server:8761/eureka | Eureka |
| SPRING_SECURITY_OAUTH2_RESOURCESERVER_JWT_ISSUER_URI | http://keycloak:8099/realms/SkinBeautyRealm | Keycloak issuer |
| SPRING_SECURITY_OAUTH2_RESOURCESERVER_JWT_JWK_SET_URI | .../certs | JWKS |

---

## 12. CI/CD — GitHub Actions

Fichier : `.github/workflows/ci-cd.yml`

1. **Build Maven** de chaque service Java (stratégie matrix : eureka-server, config-server, profil-ms, gateway)
2. **Build NestJS** de routine-ms (`npm install` + `npm run build`)
3. **Build frontend** React (`npm install` + `npm run build`)
4. **Docker push** vers Docker Hub (sur branche `main` uniquement)

---

## 13. FLUX COMPLET — CAS D'USAGE END-TO-END

### Cas 1 : Création utilisateur + analyse → génération routine automatique
1. Frontend POST `/utilisateurs` (admin) → profil-ms crée Utilisateur (MySQL)
2. Frontend POST `/analyses` → profil-ms sauvegarde AnalyseCutanee (MySQL) → publie `{userId, skinScore, skinType, realAge, skinAge}` sur `analyse_terminee_queue`
3. routine-ms `AnalyseConsumerService` reçoit → `routinesService.generateRoutine()` → génère AM/PM (moteur IA) → détecte conflits → upsert MongoDB
4. Si conflit HIGH → publie sur `conflit_detecte_queue`
5. profil-ms `AlerteConflitListener` reçoit → sauvegarde AlerteConflit (MySQL)
6. Frontend GET `/utilisateurs/{id}/routine` (via Gateway → profil-ms → Feign → routine-ms) → affiche routine
7. Frontend GET `/alertes/utilisateur/{id}` → affiche alertes

### Cas 2 : Modification type de peau → réajustement SPF
1. Frontend PUT `/utilisateurs/{id}/type-peau` → profil-ms met à jour MySQL → publie `{userId, newSkinType}` sur `profil_maj_queue`
2. routine-ms `ProfilConsumerService` reçoit → `routinesService.updateSkinType()` → régénère AM (SPF 50↔30 selon nouveau type) → recalcule conflits → upsert MongoDB

### Cas 3 : Mise à jour manuelle des étapes
1. Frontend (ou admin) PUT `/routines/user/{userId}/steps` → routine-ms `updateSteps()` → recalcule conflits → publication si HIGH → profil-ms stocke alerte

---

## 14. POINTS D'ATTENTION POUR UN NOUVEAU DÉVELOPPEUR

1. **Dépendance circulaire NestJS** : `RoutinesModule` ↔ `MessagingModule` résolue via `forwardRef()` des deux côtés + `@Inject(forwardRef(...))` dans les services.
2. **Ordre des routes Express** : dans `RoutinesController`, `GET /routines/user/:userId` doit être déclaré AVANT `GET /routines/:id` pour que "user" ne soit pas interprété comme un `:id`.
3. **RabbitMQ binding** : le consommateur déclare la queue ET le binding (`skinbeauty.exchange` → queue avec routing key = nom queue). Sans binding, les messages publiés par routine-ms n'atteignent pas profil-ms.
4. **Feign + Eureka** : `RoutineClient` utilise `@FeignClient(name="ROUTINE-MS")`. La résolution se fait via Eureka discovery. Si Eureka est down, les appels Feign échouent (503 géré côté contrôleur).
5. **Keycloak realm** : le realm `SkinBeautyRealm` doit être importé manuellement au premier démarrage (fichier JSON monté en volume dans docker-compose). Rôles requis : `user`, `admin`.
6. **MySQL port** : docker-compose expose MySQL sur 3307 (hôte) pour éviter conflit avec XAMPP local (3306). En interne conteneurs communiquent sur 3306.
7. **Frontend en dev** : appelle directement profil-ms et routine-ms (URLs relatives via proxy Vite). En production, passer par Gateway (port 9999) avec JWT.
8. **Validation DTOs NestJS** : `ValidationPipe` globale avec `whitelist: true` et `forbidNonWhitelisted: true` — champs inconnus sont rejetés (400).
9. **MongoDB index unique** : `userId` a un index unique (`@Prop({ required: true, unique: true, index: true })`) — une routine par utilisateur.
10. **Aucun appel LLM externe** : le "moteur IA" est un système expert à base de règles figées dans `ingredient-rules.ts` et `recommendation.service.ts`. C'est déterministe et auditable.

---

## 15. ARBRE DES FICHIERS (source uniquement, sans node_modules/target)

```
SkinBeauty/
├── ARCHITECTURE_COMPLETE.md          # Ce fichier
├── README.md                         # README original
├── .github/
│   └── workflows/ci-cd.yml           # Pipeline CI/CD
├── backend/
│   ├── docker-compose.yml            # 11 services orchestrés
│   ├── eureka-server/                # Spring Boot, port 8761
│   │   ├── src/main/java/.../EurekaServerApplication.java
│   │   └── src/main/resources/application.properties
│   ├── config-server/                # Spring Cloud Config, port 8888
│   │   ├── src/main/java/.../ConfigServerApplication.java
│   │   ├── src/main/resources/application.properties
│   │   └── src/main/resources/config/
│   │       ├── application.properties
│   │       ├── routine-ms.properties
│   │       └── profil-ms.properties
│   ├── profil-ms/                    # Spring Boot + JPA + MySQL, port 8081
│   │   ├── src/main/java/tn/esprit/microservice/profilms/
│   │   │   ├── ProfilMsApplication.java
│   │   │   ├── config/RabbitMQConfig.java
│   │   │   ├── controller/UtilisateurController.java
│   │   │   ├── controller/AnalyseController.java
│   │   │   ├── controller/AlerteController.java
│   │   │   ├── controller/WelcomeController.java
│   │   │   ├── dto/RoutineDTO.java, StepDTO.java, GenerateRoutineRequestDTO.java, ConflictDTO.java
│   │   │   ├── entity/Utilisateur.java, AnalyseCutanee.java, AlerteConflit.java
│   │   │   ├── feign/RoutineClient.java
│   │   │   ├── messaging/AlerteConflitListener.java
│   │   │   ├── repository/UtilisateurRepository.java, AnalyseCutaneeRepository.java, AlerteConflitRepository.java
│   │   │   └── service/UtilisateurService.java, AnalyseService.java, AlerteService.java
│   │   └── src/main/resources/application.properties
│   ├── routine-ms/                   # NestJS + MongoDB, port 3001
│   │   ├── src/
│   │   │   ├── main.ts
│   │   │   ├── app.module.ts
│   │   │   ├── health/health.controller.ts
│   │   │   ├── config/eureka.config.ts, rabbitmq.config.ts
│   │   │   ├── routines/
│   │   │   │   ├── routines.module.ts
│   │   │   │   ├── routines.controller.ts
│   │   │   │   ├── routines.service.ts
│   │   │   │   ├── schemas/routine.schema.ts
│   │   │   │   ├── dto/generate-routine.dto.ts, update-steps.dto.ts
│   │   │   ├── ai-engine/
│   │   │   │   ├── ai-engine.module.ts
│   │   │   │   ├── recommendation.service.ts
│   │   │   │   ├── conflict-detector.service.ts
│   │   │   │   └── knowledge-base/ingredient-rules.ts
│   │   │   └── messaging/
│   │   │       ├── messaging.module.ts
│   │   │       ├── conflict-producer.service.ts
│   │   │       ├── analyse-consumer.service.ts
│   │   │       └── profil-consumer.service.ts
│   │   ├── package.json, tsconfig.json, nest-cli.json, Dockerfile
│   │   └── src/.env (à créer)
│   ├── gateway/                      # Spring Cloud Gateway, port 9999
│   │   ├── src/main/java/.../GatewayApplication.java
│   │   ├── src/main/java/.../SecurityConfig.java
│   │   ├── src/main/java/.../KeycloakRoleConverter.java
│   │   └── src/main/resources/application.properties
│   ├── keycloak/
│   │   ├── SkinBeautyRealm-realm.json
│   │   ├── skinbeauty-realm.json
│   │   └── deepskyn-realm.json
│   └── monitoring/
│       ├── prometheus.yml
│       └── grafana/{datasources,dashboards}/
├── frontend/                         # React + TanStack Router, port 3000
│   ├── package.json, vite.config.ts, tsconfig.json
│   ├── src/
│   │   ├── start.ts, server.ts, styles.css
│   │   ├── router.tsx
│   │   ├── routeTree.gen.ts          # Auto-généré (ne pas éditer)
│   │   ├── routes/__root.tsx         # App shell
│   │   ├── routes/index.tsx          # Landing /
│   │   ├── routes/auth.tsx           # /auth
│   │   ├── routes/dashboard.tsx      # /dashboard
│   │   ├── routes/routine.tsx        # /routine
│   │   ├── routes/analysis.tsx       # /analysis
│   │   ├── routes/notifications.tsx  # /notifications
│   │   ├── routes/settings.tsx       # /settings
│   │   ├── lib/api.ts                # Couche API (fetch + JWT)
│   │   ├── lib/keycloak.ts           # Intégration Keycloak
│   │   ├── hooks/use-auth.ts         # État auth
│   │   ├── components/skin-beauty/
│   │   │   ├── AppShell.tsx, Navbar.tsx, ThemeToggle.tsx, GlowRing.tsx, AmbientBackground.tsx
│   │   └── components/ui/*           # shadcn/ui (button, card, dialog, etc.)
│   └── AGENTS.md                     # Note Lovable (ne pas réécrire l'historique git)
└── node_modules/                     # Dépendances (ignoré git)
```

---

## 16. RÉSUMÉ POUR UN INGÉNIEUR (30 secondes)

**SkinBeauty** = application skincare IA en microservices.
- **Frontend** React/TanStack Router sur le portail (landing, dashboard, routine, analyse, alertes, paramètres).
- **Gateway** Spring Cloud (9999) avec Keycloak JWT (user=lecture, admin=écriture).
- **profil-ms** Spring Boot + MySQL (8081) : utilisateurs, analyses, alertes. Appel synchrone Feign vers routine-ms.
- **routine-ms** NestJS + MongoDB (3001) : moteur IA règles (génération AM/PM, détection conflits ingrédients), 3 consumers/producteurs RabbitMQ.
- **RabbitMQ** (3 queues async) découple profil-ms et routine-ms.
- **Eureka** (8761) découverte, **Config Server** (8888) config centralisée, **Prometheus/Grafana** monitoring.
- **Docker Compose** lance tout en une commande.

Tout est déterministe, documenté, et prêt à être maintenu ou étendu.

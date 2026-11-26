# SkinBeauty — DOSSIER DE PASSATION COMPLET POUR AGENT IA

> **CE FICHIER EST LE SEUL À ENVOYER À L'AGENT IA.** Il est autonome : il contient tout ce qui a été créé dans le projet, le fonctionnement réel du code, l'état Git, les anomalies et les consignes de prise en main. Aucun autre fichier n'est nécessaire pour comprendre le projet.
>
> Généré le 2026-11-19 à partir d'une lecture intégrale du dépôt (sources, configs, Realms Keycloak, Compose, CI, docs et `git status`/`git diff`).

---

## CONSIGNES POUR L'AGENT QUI REÇOIT CE FICHIER

1. **Lire ce document en entier avant toute modification du code.** Ne pas se fier uniquement aux `README.md` du dépôt : ils contiennent des informations obsolètes (realm `DeepSkynRealm`, `cd backend && docker-compose up`, port MySQL 3307, etc.). La section 11 cite toutes les divergences.
2. **Le code fait foi** en cas de contradiction avec un document. Le projet réel est décrit en §2 à §10.
3. **Attention à l'état Git (§12)** : 21 fichiers sont modifiés ou non versionnés, dont **3 correctifs backend vitaux** (binding RabbitMQ, `FetchType.EAGER`, Eureka `routine-ms`) et toute la couche d'authentification frontend. Ne pas faire de `git checkout .`, `git reset --hard` ou `git clean` sans sauvegarde : cela détruirait ces correctifs.
4. **Avant de diagnostiquer un problème** : vérifier dans l'ordre (a) le binding `conflit_detecte_queue`, (b) `SERVICE_HOST/SERVICE_IP` de `routine-ms`, (c) le port MySQL 3308, (d) que le token Keycloak est obtenu via le proxy `/realms` du frontend (issuer `keycloak:8099`).
5. **Avant toute livraison** : traiter les anomalies **P0 et P1** de la section 13, figer les lockfiles, ajouter des tests (il n'existe que 4 tests Java vides), et ne pas committer les secrets (mots de passe en clair dans les realms, `application.properties` et `.env` versionné).
6. Ce document décrit l'état **au 2026-11-19**. Si le code a changé depuis, re-vérifier les sections 12 et 13.

**Message d'accompagnement suggéré (à copier avec le fichier) :**
> « Voici le dossier de passation complet du projet SkinBeauty (`AGENT_HANDOFF.md`). Lis-le intégralement avant de toucher au code. Il contient l'inventaire exhaustif de tous les fichiers créés, l'architecture, les contrats, le modèle de données, l'état Git et l'audit des anomalies. Le code fait foi en cas de divergence avec les README. »

---
# SkinBeauty — AUDIT COMPLET / DESCRIPTION INTÉGRALE DU PROJET

> **Document de référence « source de vérité » pour tout agent (humain ou IA) intervenant sur ce dépôt.**
> Il décrit **tout ce qui a été généré**, le fonctionnement réel du code (pas seulement l'intention des README),
> l'état Git, et la liste exhaustive des anomalies constatées, classées par criticité.
>
> - Date de l'audit : **2026-11-19**
> - Périmètre : racine du dépôt `C:\Users\ghada\Desktop\4eme_TWIN\SkinBeauty` (hors `node_modules`, `target`, `dist`, `.git`, `.idea`)
> - Méthode : lecture intégrale des sources, POM/`package.json`, properties, Realms Keycloak, `docker-compose.yml`, CI, docs, et `git status` / `git diff`
> - Documents connexes : `README.md` (d'origine, partiellement obsolète), `GUIDE_PROJET.md` (guide d'usage détaillé), `ARCHITECTURE_COMPLETE.md` (doc d'architecture), `backend/routine-ms/README.md`
> - **Règle d'or** : en cas de contradiction entre un `.md` et le code, **le code fait foi**. Les divergences sont listées en §11 et §13.

---

## 1. RÉSUMÉ EXÉCUTIF

### 1.1 En 3 phrases

SkinBeauty est un **système microservices de routine de soin personnalisée** : un frontend React/TanStack Start parle à **profil-ms** (utilisateurs, analyses, alertes — Spring Boot + MySQL) et à **routine-ms** (routines AM/PM — NestJS + MongoDB), reliés par **OpenFeign** (synchrone) et **RabbitMQ** (asynchrone), avec **Eureka**, **Config Server**, une **Gateway JWT Keycloak**, **Prometheus/Grafana** et un **frontend SSR conteneurisé**. Le « moteur IA » est un **système expert déterministe à base de règles** (aucun appel LLM) : le score de peau choisit les actifs, le type de Fitzpatrick choisit le SPF, et 8 règles détectent les conflits d'ingrédients. Un conflit de sévérité `high` remonte par RabbitMQ et devient une alerte persistée en MySQL, affichée dans l'UI.

### 1.2 Chiffres clés

| Élément | Valeur |
|---|---|
| Services applicatifs réels | **5** (4 Spring Boot + 1 NestJS) |
| Conteneurs dans le Compose racine | **11** (dont 4 infra, 2 monitoring, 1 frontend) |
| Ports exposés | 3000, 3001, 3308, 5672, 8099, 8081, 8083, 8761, 8888, 9090, 9999, 15672, 27017 |
| Endpoints HTTP backend | **16** (profil-ms) + **8** (routine-ms, `/health` inclus) |
| Routes frontend | **7** (dont landing + auth) |
| Queues RabbitMQ | **3** (`analyse_terminee_queue`, `profil_maj_queue`, `conflit_detecte_queue`) |
| Règles du moteur IA | **4** étapes AM + **3** étapes PM + **8** règles de conflit |
| Fichiers source (hors générats) | ~**180** |
| Composants shadcn/ui générés | **46** (≈6 réellement utilisés) |
| Tests | **4** tests Java `contextLoads()` vides, **0** test NestJS, **0** test frontend |
| Fichiers non commités / modifiés | **21** (dont 3 correctifs backend critiques et toute la couche auth front) |

### 1.3 Verdict d'audit

**Le projet est fonctionnel en démonstration Docker, mais n'est pas prêt pour la production et n'est pas dans un état Git livrable.**

Les 3 points bloquants à connaître avant toute intervention :

1. **Des correctifs fonctionnels vitaux ne sont pas commités** : le binding RabbitMQ `conflit_detecte_queue`, le `FetchType.EAGER`, la config Eureka de `routine-ms`. Un checkout propre du commit `d867f3a` réintroduit des bugs (alertes jamais livrées, sérialisation, enregistrement Eureka faux en local). Voir §12.
2. **Le `docker-compose.yml` a été déplacé de `backend/` vers la racine** et n'est **pas versionné** ; `README.md`, `ARCHITECTURE_COMPLETE.md` et `routine-ms/README.md` donnent encore l'ancienne commande `cd backend && docker-compose up --build` qui échoue. Voir §3.2 et §11.
3. **La sécurité est « décorative » côté frontend** : aucune route n'est protégée, les tokens sont en mémoire (déconnexion au F5), le frontend appelle directement 8081/3001/8099 (donc contourne la Gateway), et le Gateway n'exige pas `admin` sur `PUT`/`DELETE /routines/**`. Voir §8 et §13 (P0).

---

## 2. INVENTAIRE DE TOUT CE QUI EST GÉNÉRÉ

### 2.1 Arborescence complète (sources, sans artefacts)

```
SkinBeauty/
├── .github/workflows/ci-cd.yml               # Pipeline GitHub Actions
├── .vscode/settings.json
├── docker-compose.yml                        # ⚠️ NON VERSIONNÉ — 11 services (déplacé depuis backend/)
├── README.md                                 # ⚠️ modifié (non commité) — partiellement obsolète
├── GUIDE_PROJET.md                           # ⚠️ NON VERSIONNÉ — guide d'usage (très bon)
├── ARCHITECTURE_COMPLETE.md                  # ⚠️ NON VERSIONNÉ — doc d'architecture (contient des erreurs)
├── AUDIT_COMPLET.md                          # CE DOCUMENT (nouveau)
│
├── backend/
│   ├── .idea/                                # métadonnées IntelliJ (dont vcs.xml modifié)
│   ├── config-server/                        # Spring Boot 3.3.5 — port 8888
│   │   ├── pom.xml, Dockerfile, HELP.md, mvnw, mvnw.cmd, .mvn/wrapper/, .gitignore, .gitattributes
│   │   └── src/main/.../ConfigServerApplication.java
│   │   └── src/main/resources/{application.properties, config/profil-ms.properties, config/routine-ms.properties}
│   │   └── src/test/.../ConfigServerApplicationTests.java
│   ├── eureka-server/                        # Spring Boot 3.3.5 — port 8761
│   │   ├── pom.xml, Dockerfile, HELP.md, mvnw*, .mvn/wrapper/, .gitignore, .gitattributes
│   │   └── src/main/.../EurekaServerApplication.java + application.properties
│   │   └── src/test/.../EurekaServerApplicationTests.java
│   ├── gateway/                              # Spring Cloud Gateway — port 9999
│   │   ├── pom.xml, Dockerfile, HELP.md, mvnw*, .mvn/wrapper/, .gitignore, .gitattributes
│   │   └── src/main/java/.../gateway/{GatewayApplication,SecurityConfig,KeycloakRoleConverter}.java
│   │   └── src/main/resources/application.properties
│   │   └── src/test/.../GatewayApplicationTests.java
│   ├── profil-ms/                            # Spring Boot + JPA + AMQP + Feign — port 8081
│   │   ├── pom.xml, Dockerfile, HELP.md, mvnw*, .mvn/wrapper/, .gitignore, .gitattributes
│   │   └── src/main/resources/{application.properties, application-local.properties}
│   │   └── src/main/java/tn/esprit/microservice/profilms/
│   │       ├── ProfilMsApplication.java                 # seed de 4 utilisateurs + 4 analyses
│   │       ├── config/RabbitMQConfig.java               # ⚠️ MODIFIÉ (binding critique)
│   │       ├── controller/{Welcome,Utilisateur,Analyse,Alerte}Controller.java
│   │       ├── dto/{Conflict,GenerateRoutineRequest,Routine,Step}DTO.java
│   │       ├── entity/{Utilisateur,AnalyseCutanee,AlerteConflit}.java  # ⚠️ AnalyseCutanee MODIFIÉ
│   │       ├── feign/RoutineClient.java
│   │       ├── messaging/AlerteConflitListener.java
│   │       ├── repository/{Utilisateur,AnalyseCutanee,AlerteConflit}Repository.java
│   │       └── service/{Utilisateur,Analyse,Alerte}Service.java
│   │   └── src/test/.../ProfilMsApplicationTests.java
│   │   └── target/                                       # artefacts .class COMPILÉS PÉRIMÉS (non versionnés)
│   ├── routine-ms/                           # NestJS 10 / Node 20 — port 3001
│   │   ├── package.json, tsconfig.json, tsconfig.build.json, nest-cli.json
│   │   ├── .env (versionné !), .env.example, Dockerfile, .dockerignore, README.md
│   │   ├── src/main.ts, src/app.module.ts
│   │   ├── src/config/{eureka.config.ts (⚠️ MODIFIÉ), rabbitmq.config.ts}
│   │   ├── src/health/health.controller.ts
│   │   ├── src/routines/{routines.controller.ts, routines.service.ts, routines.module.ts,
│   │   │               schemas/routine.schema.ts, dto/generate-routine.dto.ts, dto/update-steps.dto.ts}
│   │   ├── src/ai-engine/{ai-engine.module.ts, recommendation.service.ts,
│   │   │                 conflict-detector.service.ts, knowledge-base/ingredient-rules.ts}
│   │   └── src/messaging/{messaging.module.ts, analyse-consumer.service.ts,
│   │                      profil-consumer.service.ts, conflict-producer.service.ts}
│   │   # ⚠️ pas de package-lock.json, pas de .gitignore, pas de tests
│   ├── keycloak/
│   │   ├── SkinBeautyRealm-realm.json        # ✅ LE SEUL MONTÉ par le compose (realm SkinBeautyRealm)
│   │   ├── skinbeauty-realm.json             # doublon du même realm (non monté)
│   │   └── deepskyn-realm.json               # résidu DeepSkynRealm (non monté, non référencé)
│   └── monitoring/
│       ├── prometheus.yml                    # 4 jobs (dont 2 morts, aucun pour routine-ms)
│       └── grafana/{datasources/prometheus.yml, dashboards/dashboard.yml}  # 0 dashboard JSON
│
└── frontend/                                 # TanStack Start SSR — port 3000 (dev) / 8083 (docker)
    ├── package.json, package-lock.json (⚠️ MODIFIÉ), bun.lock, bunfig.toml
    ├── Dockerfile (⚠️ NON VERSIONNÉ), .dockerignore (⚠️ NON VERSIONNÉ)
    ├── .env.local (ignoré), .gitignore, .prettierrc, .prettierignore, eslint.config.js
    ├── components.json (shadcn), tsconfig.json, vite.config.ts (⚠️ MODIFIÉ), AGENTS.md
    ├── dist/ + node_modules/                 # artefacts locaux (ignorés)
    └── src/
        ├── router.tsx, routeTree.gen.ts (AUTO-GÉNÉRÉ), start.ts, server.ts, styles.css
        ├── assets/{1..5.mp4, hero-serum.jpg}  # 5.mp4 et hero-serum.jpg jamais importés
        ├── hooks/{use-auth.ts (⚠️ NON VERSIONNÉ), use-mobile.tsx}
        ├── lib/{api.ts (⚠️ MODIFIÉ), keycloak.ts (⚠️ MODIFIÉ), utils.ts,
        │         error-page.ts, error-capture.ts, lovable-error-reporting.ts}
        ├── components/skin-beauty/{AmbientBackground,AppShell,GlowRing,Navbar,ThemeToggle}.tsx
        ├── components/ui/                     # 46 composants shadcn/ui générés (≈6 utilisés)
        └── routes/{__root,index,auth,dashboard,analysis,routine,notifications,settings}.tsx
            + routes/README.md
```

### 2.2 Ce qui est « généré » vs « écrit »

| Origine | Fichiers | Remarque |
|---|---|---|
| **Spring Initializr** | 4× (`pom.xml`, `mvnw`, `HELP.md`, test `contextLoads()`) | `HELP.md` cite Spring Boot **3.5.15** alors que les POM sont en **3.3.5** (résidu de génération) |
| **NestJS CLI** | `nest-cli.json`, `tsconfig*.json`, `main.ts`, `app.module.ts` | patterns standard conservés |
| **shadcn/ui CLI** | 46 fichiers dans `src/components/ui/` | ~40 sont du code mort (voir §13 P2-29) |
| **TanStack Router plugin** | `src/routeTree.gen.ts` (199 lignes) | **ne jamais éditer à la main**, régénéré au build |
| **Lovable wrapper** | `vite.config.ts` importe `@lovable.dev/vite-tanstack-config` | injecte déjà React, Tailwind, Nitro, alias `@`, injection `VITE_*` : ne pas les rajouter |
| **Écrit sur mesure** | tout le métier (services, moteur IA, messaging, routes UI, auth maison) | c'est le cœur du projet |

---

## 3. ARCHITECTURE ET ORCHESTRATION

### 3.1 Vue d'ensemble

```
                       Navigateur (http://localhost:8083 en Docker / :3000 en dev)
                                        │  fetch (JWT Bearer)
                                        ▼
              ┌───────────────────────────────────────────────────┐
              │ FRONTEND (TanStack Start SSR, Node/Vite preview)   │
              │ proxy Vite : /utilisateurs,/analyses,/alertes,    │
              │ /welcome → profil-ms ; /routines,/health → routine│
              │ /realms → Keycloak  (⚠️ la Gateway n'est PAS utilisée)│
              └───────┬──────────────┬───────────────┬────────────┘
                      │              │               │
               8081/3001        8099 (token)      (mock UI)
                      │              │
   ┌──────────────────┴───┐     ┌────┴─────────┐
   │ GATEWAY :9999 (JWT)  │◄────│ Keycloak     │  Realm SkinBeautyRealm
   │ routes lb://PROFIL-MS│     │ rôles user/  │  admin/admin, alice/alice123,
   │ lb://ROUTINE-MS      │     │ admin        │  youssef/youssef123
   └─────────┬────────────┘     └──────────────┘
             │ Eureka + LoadBalancer
   ┌─────────┴────────┐              ┌────────────────────┐
   │ profil-ms :8081  │◄─── Feign ──►│ routine-ms :3001   │
   │ Spring Boot/JPA  │   (sync)     │ NestJS/Mongoose    │
   │ MySQL profil_db  │              │ MongoDB routine-db │
   └────────┬─────────┘              └─────────┬──────────┘
            └──────── RabbitMQ skinbeauty.exchange ────────┘
                 3 queues (voir §5.2)

   Infra : Eureka :8761 | Config :8888 | RabbitMQ :5672/:15672
   Monitoring : Prometheus :9090 (scrape /actuator/prometheus) | Grafana :3000
```

### 3.2 Docker Compose (fichier racine, non versionné)

**11 conteneurs** : `mysql`, `mongo`, `rabbitmq`, `keycloak`, `eureka-server`, `config-server`, `profil-ms`, `routine-ms`, `gateway`, `prometheus`, `grafana`, + `frontend` (soit 12 entrées `services:` ; l'en-tête du fichier annonce 11).

| Conteneur | Image / build | Port hôte | Dépendances (healthcheck) |
|---|---|---|---|
| `skinbeauty-mysql` | `mysql:8` | **3308**→3306 | — (volume `mysql_data`, `profil_db`, root/root) |
| `skinbeauty-mongo` | `mongo:7` | 27017 | — (volume `mongo_data`, base `routine-db`) |
| `skinbeauty-rabbitmq` | `rabbitmq:3-management` | 5672 / 15672 | — (guest/guest) |
| `skinbeauty-keycloak` | `quay.io/keycloak/keycloak:26.3.1` | 8099 | importe `./backend/keycloak/SkinBeautyRealm-realm.json` |
| `skinbeauty-eureka` | `./backend/eureka-server` | 8761 | — |
| `skinbeauty-config` | `./backend/config-server` | 8888 | eureka |
| `skinbeauty-profil` | `./backend/profil-ms` | 8081 | eureka, config, mysql, rabbitmq |
| `skinbeauty-routine` | `./backend/routine-ms` | 3001 | eureka, mongo, rabbitmq ; injecte `SERVICE_HOST/SERVICE_IP=routine-ms` |
| `skinbeauty-gateway` | `./backend/gateway` | 9999 | eureka, config, profil, routine, keycloak ; issuer `http://keycloak:8099/realms/SkinBeautyRealm` |
| `skinbeauty-prometheus` | `prom/prometheus:v2.51.0` | 9090 | gateway, profil-ms |
| `skinbeauty-grafana` | `grafana/grafana:10.4.2` | 3000 | prometheus (admin/admin) |
| `skinbeauty-frontend` | `./frontend` | **8083**→3000 | — ; injecte `PROFIL_API_TARGET`, `ROUTINE_API_TARGET`, `KEYCLOAK_TARGET` (noms de conteneurs) |

⚠️ **Anomalie de port** : l'ancien `backend/docker-compose.yml` (supprimé) exposait MySQL sur **3307** ; le nouveau sur **3308**. `profil-ms/src/main/resources/application-local.properties` utilise encore **3307**, et `ARCHITECTURE_COMPLETE.md` §14.6 dit 3307. Seuls le compose racine (3308) et `GUIDE_PROJET.md` sont à jour.

**Commande correcte** (depuis la racine) : `docker compose up --build`. Les docs qui disent `cd backend` sont fausses.

### 3.3 Démarrage local hors Docker (dev)

```bash
cd backend/eureka-server && ./mvnw spring-boot:run     # 8761
cd backend/config-server && ./mvnw spring-boot:run     # 8888
cd backend/profil-ms     && ./mvnw spring-boot:run -Dspring.profiles.active=local   # 8081 (MySQL XAMPP :3307)
cd backend/routine-ms    && npm install && npm run start:dev                         # 3001
cd frontend              && npm install && npm run dev                               # 3000
# gateway : optionnel en dev (le front ne l'utilise pas)
```

---

## 4. BACKEND — DESCRIPTION PAR SERVICE

### 4.1 `config-server` (port 8888)

- **Rôle** : configuration centralisée Spring Cloud en mode `native` (`classpath:/config`).
- **Classe** : `ConfigServerApplication.java` — `@SpringBootApplication @EnableConfigServer @EnableDiscoveryClient`. Javadoc mentionne encore « DeepSkyn » et l'URL `http://localhost:8888/{application}/{profile}`.
- **`application.properties`** : `spring.application.name=config-server`, `server.port=8888`, Eureka `http://eureka-server:8761/eureka`, `spring.profiles.active=native`, `searchLocations=classpath:/config`, actuator `health,info`.
- **Fichiers servis** :
  - `config/profil-ms.properties` : `welcome.message=Bienvenue sur profil-ms, configuration chargee depuis le config-server`
  - `config/routine-ms.properties` : idem — **inutilisé** (NestJS ne consomme pas Spring Cloud Config).
- **Dépendances** : `spring-cloud-config-server`, eureka-client, actuator, test.
- **Test** : `contextLoads()` vide.

### 4.2 `eureka-server` (port 8761)

- **Rôle** : registre de services. `@EnableEurekaServer`.
- **Config** : `register-with-eureka=false`, `fetch-registry=false`, `enable-self-preservation=false`, actuator `health,info`.
- **Clients enregistrés** : `config-server`, `gateway`, `profil-ms` (via Spring Cloud) et `ROUTINE-MS` (via `eureka-js-client`, identifiant uppercase).
- **Test** : `contextLoads()` vide.

### 4.3 `gateway` (port 9999)

- **Rôle** : point d'entrée HTTP sécurisé (JWT Keycloak) + load balancing Eureka.
- **Dépendances** : `spring-cloud-starter-gateway` (WebFlux), eureka-client, loadbalancer, config-client, security, oauth2-resource-server, actuator, micrometer-prometheus.
- **Routes** (`application.properties`) :
  - `route[0]` id `profil-service` → `lb://PROFIL-MS`, `Path=/utilisateurs/**,/analyses/**,/alertes/**,/welcome`
  - `route[1]` id `routine-service` → `lb://ROUTINE-MS`, `Path=/routines/**,/health`
  - `discovery.locator.enabled=true`, `lower-case-service-id=true`
  - JWT : `issuer-uri=http://keycloak:8099/realms/SkinBeautyRealm`, `jwk-set-uri=.../certs`
  - Actuator : `health,info,prometheus,metrics`, `show-details=always`, `prometheus.enabled=true`
  - ⚠️ `spring.config.import=optional:configserver:...` **et** `spring.cloud.config.enabled=false` (contradiction : dépendance présente mais désactivée).
- **`SecurityConfig.java`** (`@EnableWebFluxSecurity`) — matrice réelle :

| Chemin | Règle |
|---|---|
| `/actuator/**`, `/eureka/**` | public |
| `/api-docs/**`, `/swagger-ui/**`, `/v3/api-docs/**` | public (⚠️ aucune route Gateway ne mène à Swagger) |
| `GET /utilisateurs/**`, `/analyses/**`, `/alertes/**`, `/routines/**`, `/welcome`, `/health` | `hasAnyRole("user","admin")` |
| `POST/PUT/DELETE /utilisateurs/**`, `POST /analyses/**` | `hasRole("admin")` |
| `POST /routines/**` | `hasAnyRole("user","admin")` |
| tout le reste | `authenticated()` ⚠️ dont `PUT`/`DELETE /routines/**` (voir §13 P0-7) |

- **`KeycloakRoleConverter.java`** : lit `realm_access.roles`, mappe en `SimpleGrantedAuthority("ROLE_" + role)` (gère l'absence du claim).
- **Test** : `contextLoads()` vide.

### 4.4 `profil-ms` (port 8081) — le plus fourni en métier

**Dépendances** : web, data-jpa, mysql-connector-j, Lombok, eureka-client, **OpenFeign**, loadbalancer, **amqp (RabbitMQ)**, config-client, actuator, micrometer-prometheus, jackson-databind, test.

**Configuration** (`application.properties`) : `profil_db` sur `mysql:3306` root/root, `ddl-auto=update`, dialecte `MySQL8Dialect` (⚠️ déprécié en Hibernate 6.5), Eureka, RabbitMQ `rabbitmq:5672` guest/guest, config import, actuator `refresh,health,info,prometheus,metrics`.
**`application-local.properties`** : même chose mais localhost + MySQL XAMPP **3307**, mot de passe vide ; requires `CREATE DATABASE profil_db;`.

#### Entités JPA

| Entité / table | Champs |
|---|---|
| `Utilisateur` / `utilisateurs` | `id` (IDENTITY), `nom`, `prenom` (non null), `email` (unique, non null), `typePeau` (Fitzpatrick I→VI) |
| `AnalyseCutanee` / `analyses_cutanees` | `id`, `@ManyToOne(fetch=EAGER ⚠️ modifié)` vers `Utilisateur` (`utilisateur_id` non null), `score`, `ageReel`, `agePeau`, `dateAnalyse` (LocalDate) |
| `AlerteConflit` / `alertes_conflits` | `id`, `utilisateurId` (Long), `routineId` (String), `severite` (String), `@ElementCollection` `detailsConflits` (`List<String>` → table `alerte_details`), `dateAlerte` (LocalDateTime) |

#### DTO (Lombok `@Data`)
`ConflictDTO` (ingredientA/B, severity, recommendation) · `GenerateRoutineRequestDTO` (userId, skinType, skinScore, realAge, skinAge) · `RoutineDTO` (id, userId, skinType, amSteps, pmSteps, conflicts) · `StepDTO` (order, category, productName, activeIngredient, notes).

#### Repositories
`UtilisateurRepository` (vide) · `AnalyseCutaneeRepository` (`findByUtilisateurIdOrderByDateAnalyseDesc`, `findByUtilisateurId`) · `AlerteConflitRepository` (`findByUtilisateurId`).

#### Services
- `UtilisateurService` : CRUD + **`updateTypePeau(Long, String)`** → save + publish `{userId, newSkinType}` sur `profil_maj_queue`.
- `AnalyseService` : CRUD + **`save(AnalyseCutanee)`** → recharge l'utilisateur, save, publish `{userId, skinScore, skinType, realAge, skinAge}` sur `analyse_terminee_queue`.
- `AlerteService` : `findAll`, `findByUtilisateurId` (lecture seule).

#### Contrôleurs — 16 endpoints (base `http://localhost:8081`)

| Verbe | Chemin | Comportement |
|---|---|---|
| GET | `/welcome` | `${welcome.message}` depuis Config Server |
| GET / POST | `/utilisateurs` | liste / création |
| GET / PUT / DELETE | `/utilisateurs/{id}` | 404 si absent ; DELETE → 204 |
| PUT | `/utilisateurs/{id}/type-peau` | body `{"typePeau":"..."}` → RabbitMQ |
| GET | `/utilisateurs/{id}/routine` | **Feign** → routine, 404/503 |
| GET | `/utilisateurs/{id}/conflits` | **Feign** → conflits, 404/503 |
| POST | `/utilisateurs/{id}/routine/regenerer` | **Feign** `POST /routines/generate` depuis la dernière analyse ; 400 si aucune analyse |
| GET | `/analyses` | liste |
| GET | `/analyses/{id}` | détail |
| GET | `/analyses/utilisateur/{userId}` | trié DESC |
| POST | `/analyses` | **201** + publication RabbitMQ |
| GET | `/alertes` | liste |
| GET | `/alertes/utilisateur/{userId}` | filtré |

Tous les contrôleurs portent `@CrossOrigin(origins="*")`. ⚠️ Il n'existe **pas** de `DELETE /analyses/{id}` alors que le frontend l'appelle (§13 P1-8).

#### Feign
`RoutineClient` — `@FeignClient(name="ROUTINE-MS")`, résolution via Eureka : `GET /routines/user/{userId}`, `GET /routines/user/{userId}/conflicts`, `POST /routines/generate`.

#### RabbitMQ côté profil-ms
`RabbitMQConfig.java` (⚠️ modifié, voir §12) :
- `DirectExchange("skinbeauty.exchange", durable=true, autoDelete=false)`
- queue durable `conflit_detecte_queue` + **binding** exchange→queue avec routing key = nom de queue (**correctif crucial, non commité**)
- `Jackson2JsonMessageConverter` + `RabbitTemplate`
- ⚠️ aucun `SimpleRabbitListenerContainerFactory` avec ce converter → le `@RabbitListener` risque de ne pas convertir le JSON en `Map` (voir §13 P1-4)

`AlerteConflitListener.java` : `@RabbitListener(queues="conflit_detecte_queue")`, payload `{userId, routineId, conflicts[], severity}` → texte `"%s + %s → %s : %s"` → `AlerteConflit` + `LocalDateTime.now()`. `ObjectMapper` injecté mais **jamais utilisé** (code mort).

#### Données de démonstration
`ProfilMsApplication.java` — `@EnableDiscoveryClient @EnableFeignClients` + `ApplicationRunner initData` : si la table est vide, insère 4 utilisateurs + 4 analyses :

| Utilisateur | Email (MySQL) | Type | Score | Âge réel | Âge peau |
|---|---|---|---|---|---|
| Alice Dupont | alice@deepskyn.tn | I | 45 | 28 | 34 |
| Youssef Ben Ali | youssef@deepskyn.tn | III | 72 | 35 | 30 |
| Aminata Traoré | aminata@deepskyn.tn | V | 88 | 22 | 20 |
| Lucas Martin | lucas@deepskyn.tn | II | 38 | 42 | 50 |

Note : les emails MySQL sont `@deepskyn.tn` alors que Keycloak utilise `@skinbeauty.tn` ; le frontend rapproche les comptes par la **partie avant `@`** (`use-auth.ts` l.51‑55). `admin` n'a **aucun profil MySQL** → `currentUser=null` → retombée sur `userId=1` (Alice).

### 4.5 `routine-ms` (port 3001) — NestJS 10

**Stack** : Node 20, NestJS 10.3, TypeScript 5.3.3, Mongoose 8.2, `@golevelup/nestjs-rabbitmq` 4.0, `amqplib`, `eureka-js-client` 4.5, class-validator/transformer, Swagger. Scripts : `build`, `start`, `start:dev`, `start:debug`, `start:prod`, `format`, `lint` — **pas de script `test`**. **Pas de `package-lock.json`** (build non reproductible, `npm install --legacy-peer-deps` dans le Dockerfile).

**Configuration** :
- `app.module.ts` : `ConfigModule.forRoot({isGlobal:true, envFilePath:'.env'})`, `MongooseModule.forRootAsync` (URI `MONGO_URI`, défaut `mongodb://localhost:27017/routine-db`), modules `AiEngineModule`, `RoutinesModule`, `MessagingModule`, `HealthController`.
- `main.ts` : `ValidationPipe({whitelist:true, forbidNonWhitelisted:true, transform:true})`, Swagger titre « Routine MS API » v1.0 sur **`/api-docs`**, `listen(PORT ?? 3001)`, `initEureka()` en `try/catch` non bloquant.
- `eureka.config.ts` (⚠️ modifié) : `SERVICE_HOST ?? 'routine-ms'`, `SERVICE_IP ?? serviceHostName`, `instanceId=routine-ms:3001`, `app=ROUTINE-MS`, `vipAddress=routine-ms`, `maxRetries=5`, `homePageUrl=/`.
- `rabbitmq.config.ts` : exchange `skinbeauty.exchange` type `direct`, URI `RABBITMQ_URI`, `connectionInitOptions.wait=false`, reconnexion 5 s.
- `.env` **versionné** (`PORT=3001`, `MONGO_URI=localhost`, `EUREKA_*`, `RABBITMQ_URI=localhost`, `SERVICE_NAME=ROUTINE-MS`) ; `.env.example` documente les variantes Docker mais **pas** `SERVICE_HOST/SERVICE_IP`.

**Modèle MongoDB** (`routine.schema.ts`, collection `routines`) : `RoutineStep` (order, category enum cleanser/serum/moisturizer/sunscreen/treatment/toner, productName, activeIngredient, notes) · `IngredientConflict` (ingredientA/B, severity low/medium/high, recommendation) · `Routine` (`userId` **unique+index**, skinType I..VI, amSteps, pmSteps, conflicts, generatedAt, lastUpdatedAt).

**DTO** : `GenerateRoutineDto` (validations `@IsNumber @IsPositive`, `@IsEnum`, `@Min(0) @Max(100)`) · `UpdateStepsDto` (`period: 'AM'|'PM'`, `steps: RoutineStepDto[]` avec `@ValidateNested @Type`).

**`routines.controller.ts`** — base `/routines`, 7 routes (+ `/health` = 8) :

| Verbe | Chemin | Code | Remarque |
|---|---|---|---|
| POST | `/routines/generate` | 201 | `GenerateRoutineDto` |
| GET | `/routines` | 200 | |
| GET | `/routines/user/:userId` | 200/404 | **déclaré avant** `/:id` |
| GET | `/routines/user/:userId/conflicts` | 200/404 | |
| PUT | `/routines/user/:userId/steps` | 200/404 | `UpdateStepsDto` |
| DELETE | `/routines/user/:userId` | 200 | `@HttpCode(OK)` |
| GET | `/routines/:id` | 200/404 | ObjectId, déclaré en dernier |
| GET | `/health` | 200 | `{status:'UP', service:'routine-ms'}` (autre contrôleur) |

Commentaire l.28 annonce « ces 8 routes » dans ce contrôleur alors qu'il n'en a que 7.

**`routines.service.ts` (265 lignes, cœur métier)** :
- `generateRoutine(dto)` : `generateAmSteps` + `generatePmSteps` → `detectConflicts` → **`findOneAndUpdate({userId}, …, {new:true, upsert:true, runValidators:true})`** (une routine par user, `generatedAt` **réinitialisé à chaque régénération** ⚠️) → si conflit HIGH → `publishHighConflict`.
- `findAll`, `findById`, `findByUserId`, `findConflictsByUserId`.
- `updateSteps(userId, dto)` : remplace AM ou PM (cast `as any`), recalcule conflits, `lastUpdatedAt=now`, republie si HIGH.
- `updateSkinType(userId, newSkinType)` (appelé par `profil_maj_queue`) : **devine le score** (`Retinol` présent → 40, sinon 65, car le message ne le contient pas), régénère AM (SPF50↔SPF30), recalcule conflits.
- `deleteByUserId(userId)` : `deleteOne`, 404 si 0.

**Moteur IA** (système expert, aucun LLM) :
- `recommendation.service.ts` — AM : 1) nettoyant `Glycerin` (toujours) ; 2) sérum `Vitamin C` **si score < 70** ; 3) hydratant `Hyaluronic Acid` ; 4) SPF **50 pour types I-II**, **30 pour III-VI**. PM : 1) huile `Jojoba Oil` ; 2) **`Retinol` si score < 50**, sinon `Niacinamide` ; 3) crème `Hyaluronic Acid`. Le paramètre `skinType` est ignoré (`_skinType`).
- `ingredient-rules.ts` — 8 règles : Retinol+Vitamin C `medium` · Retinol+AHA/BHA `high` · Retinol+Benzoyl Peroxide `high` · Vitamin C+AHA/BHA `medium` · Niacinamide+Vitamin C `low` · Retinol+Hyaluronic Acid `low` · AHA/BHA+Benzoyl Peroxide `medium` · SPF+AHA/BHA `low`.
- `conflict-detector.service.ts` : concatène tous les `activeIngredient` (AM+PM), teste toutes les paires `i<j`, comparaison bidirectionnelle aux règles ; `hasHighSeverityConflict()` = `some(severity === 'high')`. Aucune exception.

**Messaging** : `messaging.module.ts` (`forwardRef(() => RoutinesModule)` des deux côtés) · `AnalyseConsumerService` (`@RabbitSubscribe` exchange `skinbeauty.exchange`, routing key `analyse_terminee_queue`, durable) → `generateRoutine`, erreurs **loguées non relancées** (anti retry-infini) · `ProfilConsumerService` (même motif sur `profil_maj_queue`) → `updateSkinType` · `ConflictProducerService` → `amqpConnection.publish('skinbeauty.exchange','conflit_detecte_queue', payload)` avec sévérité globale `high > medium > low`, catch non bloquant.

**Dockerfile** : `node:20-alpine` multi-stage, `npm install --legacy-peer-deps`, `npm run build`, `EXPOSE 3001`, `CMD node dist/main`. `.dockerignore` exclut `.env`, `node_modules`, `dist`.

### 4.6 Keycloak (port 8099)

- Image `26.3.1`, `start-dev --import-realm --http-port=8099`, admin bootstrap `admin/admin`.
- **Realm monté** : `SkinBeautyRealm-realm.json` → realm `SkinBeautyRealm`, client public `skinbeauty-frontend`, `directAccessGrantsEnabled=true` (ROPC autorisé), scopes `openid profile email roles`, redirect URIs `localhost:3000/*` et `localhost:5173/*`, `accessTokenLifespan=3600`, `sslRequired=none`, `registrationAllowed=true`.
- **Comptes** (mots de passe **en clair**, `temporary:false`) : `alice/alice123` (rôle `user`, `alice@skinbeauty.tn`), `admin/admin123` (`user`+`admin`, `admin@skinbeauty.tn`), `youssef/youssef123` (`user`, `youssef@skinbeauty.tn`).
- ⚠️ 2 autres fichiers de realm non montés : `skinbeauty-realm.json` (duplicata avec `refreshTokenMaxReuse:0`) et `deepskyn-realm.json` (`DeepSkynRealm`, client `deepskyn-frontend`, emails `@deepskyn.tn`, résidu de l'ancien nom).
- ⚠️ L'import ne rejoue que sur un volume Keycloak vide (voir dépannage §15).

### 4.7 Monitoring

- `prometheus.yml` : `scrape_interval=15s`, 4 jobs **tous** sur `/actuator/prometheus` : `gateway:9999`, `profil-ms:8081`, `eureka-server:8761`, `config-server:8888`.
  - ⚠️ `eureka-server` et `config-server` n'ont **ni** `micrometer-registry-prometheus` ni `prometheus` dans `management.endpoints.web.exposure.include` → **404** garanti.
  - ⚠️ **aucun job pour `routine-ms:3001`** (qui n'expose pas de métriques Prometheus).
- Grafana : datasource `Prometheus` (proxy, `http://prometheus:9090`, défaut), provider de dashboards `SkinBeauty Dashboards` → **0 fichier JSON de dashboard** (dossier vide).

---

## 5. CONTRATS DE COMMUNICATION

### 5.1 Synchrone — OpenFeign (`profil-ms` → `routine-ms`)

| Appel | Payload / réponse |
|---|---|
| `GET /routines/user/{userId}` | `RoutineDTO` |
| `GET /routines/user/{userId}/conflicts` | `List<ConflictDTO>` |
| `POST /routines/generate` | `GenerateRoutineRequestDTO` → `RoutineDTO` |

Résolution via Eureka (`ROUTINE-MS`) + LoadBalancer ; si Eureka est down → `503` géré dans `UtilisateurController`.

### 5.2 Asynchrone — RabbitMQ

**Exchange** : `skinbeauty.exchange`, type `direct`, durable. **Routing key = nom de la queue.**

| Queue | Producteur | Consommateur | Payload |
|---|---|---|---|
| `analyse_terminee_queue` | `AnalyseService.save()` — `convertAndSend(queue, payload)` ⚠️ **exchange par défaut `""`** | `AnalyseConsumerService` (`@RabbitSubscribe`, exchange `skinbeauty.exchange`) | `{userId, skinScore, skinType, realAge, skinAge}` |
| `profil_maj_queue` | `UtilisateurService.updateTypePeau()` ⚠️ exchange par défaut | `ProfilConsumerService` | `{userId, newSkinType}` |
| `conflit_detecte_queue` | `ConflictProducerService` (exchange `skinbeauty.exchange`) | `AlerteConflitListener` (queue+**binding** déclarés dans `RabbitMQConfig`) | `{userId, routineId, conflicts[], severity}` |

⚠️ Incohérence de contrat : les deux producteurs Java publient sur l'exchange **par défaut** alors que les consommateurs NestJS sont liés à `skinbeauty.exchange`. Le routing fonctionne « par accident » (le default exchange route par nom de queue) **uniquement si la queue existe déjà**, c.-à-d. si `routine-ms` est démarré. Un message publié avant le démarrage de routine-ms est perdu. Aucun DLX, TTL ni retry configuré.

### 5.3 Séquence complète « analyse → routine → alerte »

1. Frontend `POST /analyses` → profil-ms sauvegarde en MySQL → publie sur `analyse_terminee_queue`.
2. routine-ms consomme → `generateRoutine` (AM/PM + conflits) → `upsert` MongoDB.
3. Si conflit `high` → publication sur `conflit_detecte_queue`.
4. profil-ms `AlerteConflitListener` → sauvegarde `AlerteConflit` en MySQL.
5. Frontend affiche la routine (`GET /utilisateurs/{id}/routine` → Feign) et les alertes (`GET /alertes/utilisateur/{id}`).

### 5.4 Séquence « changement de type de peau »

`PUT /utilisateurs/{id}/type-peau` → MySQL + `profil_maj_queue` → `updateSkinType` → SPF 50↔30 régénéré + conflits recalculés.

---

## 6. MODÈLE DE DONNÉES

**MySQL `profil_db`** (Hibernate `ddl-auto=update`) : `utilisateurs`, `analyses_cutanees` (FK `utilisateur_id`), `alertes_conflits`, `alerte_details` (collection d'`AlerteConflit`).

**MongoDB `routine-db`**, collection `routines` : un document par `userId` (index unique), avec `skinType`, `amSteps[]`, `pmSteps[]`, `conflicts[]`, `generatedAt`, `lastUpdatedAt`.

**Aucune cascade** : supprimer un utilisateur laisse ses analyses et sa routine orphelines.

---

## 7. MOTEUR IA (RÈGLES)

Voir §4.5. En résumé : `score < 70` → Vitamine C (AM) ; `score < 50` → Rétinol (PM) ; type I-II → SPF50 / III-VI → SPF30 ; 8 règles de conflits, dont 2 `high` (Retinol+AHA/BHA, Retinol+Benzoyl Peroxide) déclenchent une alerte. **Déterministe, auditable, aucun appel réseau externe, pas de persistance de l'historique des règles.**

---

## 8. SÉCURITÉ

### 8.1 Côté backend
- Keycloak Realm `SkinBeautyRealm`, rôles `user`/`admin`, JWT RS256 vérifié par la Gateway via JWK set.
- Matrice Gateway : voir §4.3. ⚠️ `PUT`/`DELETE /routines/**` tombent dans `anyExchange().authenticated()` → **n'importe quel utilisateur authentifié peut modifier/supprimer la routine d'un autre**.
- ⚠️ `profil-ms` et `routine-ms` sont exposés directement sur l'hôte (8081/3001) **sans aucun contrôle JWT** (pas de `spring-boot-starter-security` dans profil-ms, pas de guard NestJS) ; CORS `*`. La Gateway peut être contournée.
- ⚠️ issuer `http://keycloak:8099/...` dans la Gateway vs tokens obtenus en direct sur `localhost:8099` → **401** si le token n'est pas obtenu via le proxy `/realms` du frontend.

### 8.2 Côté frontend
- Auth **artisanale** (`src/lib/keycloak.ts`, 181 lignes) : **aucune librairie Keycloak/OIDC installée** (`keycloak-js`, `oidc-client-ts` absents). Flux réel = **ROPC** (`grant_type=password`), alors que le commentaire annonce PKCE.
- Tokens **en mémoire uniquement** (`_accessToken`, `_refreshToken`, `_tokenExpiry`) → F5 = déconnecté ; aucun `localStorage`.
- `getAccessToken()` rafraîchit si expiré (`-10 s` de marge) ; `refreshToken()` avec rotation ; `logout()` révoque le refresh token mais **n'est jamais appelé par l'UI** (aucun bouton « Se déconnecter » dans la Navbar).
- `decodeJwtPayload()` lit `realm_access.roles` côté client sans vérification de signature (acceptable côté UI mais non faisant foi).
- `use-auth.ts` (`isLoggedIn, isAdmin, currentUser, loading`) résout le profil via `GET /utilisateurs` en comparant le préfixe de l'email au `preferred_username`. `useEffect([])` → état figé.
- ⚠️ **Aucune route protégée** (`beforeLoad`/`redirect` absents) : `/dashboard`, `/analysis`, `/routine`, `/notifications`, `/settings` accessibles anonymement ; seul l'affichage de boutons admin est masqué.
- ⚠️ « Mode démo » : sur erreur réseau au login, navigation vers `/dashboard` **sans token** (`auth.tsx` l.51‑60).
- ⚠️ Deux appels (`utilisateurApi.delete`, `configApi.getWelcome`) contournent `apiFetch` et **n'envoient pas le JWT**.

---

## 9. FRONTEND — DESCRIPTION DÉTAILLÉE

### 9.1 Stack
React **19.2**, **TanStack Start** (SSR, `ssr:true`) + **TanStack Router** file-based + **TanStack Query 5**, Vite **8**, Tailwind **4**, TypeScript 5.8, Framer Motion 12, Recharts, sonner, react-hook-form + zod, lucide-react, ~25 paquets Radix (shadcn/ui). `@lovable.dev/vite-tanstack-config` centralise la config Vite. **Pas de tests**. Double lockfile `package-lock.json` + `bun.lock`.

### 9.2 Routes (7)

| URL | Fichier | Rôle | Protection |
|---|---|---|---|
| `/` | `index.tsx` (1300 lignes) | Landing marketing (vidéos, carrousel, citations, témoignages) | aucune |
| `/auth` | `auth.tsx` (203) | Login/register (register factice) | aucune |
| `/dashboard` | `dashboard.tsx` (344) | Profil, score, alertes, historique analyses | aucune |
| `/analysis` | `analysis.tsx` (381) | Créer/supprimer une analyse + graphique Recharts | aucune |
| `/routine` | `routine.tsx` (516) | Routine AM/PM, conflits, édition étapes, régénération | aucune |
| `/notifications` | `notifications.tsx` (240) | Alertes RabbitMQ + 5 rappels codés en dur | aucune |
| `/settings` | `settings.tsx` (613) | CRUD utilisateurs (admin), préférences locales, type Fitzpatrick | aucune |

`__root.tsx` : `QueryClientProvider`, `<Outlet/>`, Toaster, 404 et error boundaries avec remontage Lovable. `routeTree.gen.ts` auto-généré (199 lignes). Aucun layout intermédiaire, aucune route dynamique.

### 9.3 Couche API (`src/lib/api.ts`, 233 lignes)
`apiFetch()` injecte `Authorization: Bearer` si token, `Content-Type: application/json` **même sur GET/DELETE**, lève `new Error("${status}: ${text}")` et appelle **`res.json()` systématiquement** (⚠️ casse les réponses 204).

Bases : `VITE_PROFIL_API_URL` / `VITE_ROUTINE_API_URL` (vides en `.env.local` → chemins relatifs via proxy). Endpoints complets :

**profil-ms** : `GET/POST /utilisateurs`, `GET/PUT/DELETE /utilisateurs/{id}`, `PUT /utilisateurs/{id}/type-peau`, `GET /utilisateurs/{id}/routine`, `GET /utilisateurs/{id}/conflits`, `POST /utilisateurs/{id}/routine/regenerer`, `GET /analyses`, `GET /analyses/{id}`, `GET /analyses/utilisateur/{userId}`, `POST /analyses`, **`DELETE /analyses/{id}` (n'existe pas au backend)**, `GET /alertes`, `GET /alertes/utilisateur/{userId}`, `GET /welcome`.

**routine-ms** : `GET /routines`, `GET /routines/{id}`, `GET /routines/user/{userId}`, `GET /routines/user/{userId}/conflicts`, `POST /routines/generate`, `PUT /routines/user/{userId}/steps`, `DELETE /routines/user/{userId}`, `GET /health`.

**Keycloak** via `/realms` : token (password/refresh), userinfo, logout.

Plusieurs fonctions exportées ne sont jamais appelées (`getById`, `getRoutine`, `getConflits`, `generate`, `health`, `configApi.*`, `hasRole`).

### 9.4 Pages — points fonctionnels
- **Dashboard** : `selectedUserId` démarre à **1** puis est aligné sur `currentUser.id` ; sélecteur admin ; cartes profil/type/âges + `GlowRing` ; tableaux alertes et analyses ; `latestAnalyse = analyses[0]` sans tri client.
- **Analysis** : formulaire score/âges, `POST /analyses` (déclenche la routine par MQ), suppression (⚠️ 405), graphique Recharts des 7 dernières valeurs inversées, sélecteur admin.
- **Routine** : onglets AM/PM, accordion étapes, conflits colorés, célébration quand tout est coché, régénération Feign, édition `PUT /steps`, suppression admin. ⚠️ Le bouton global « Modifier étapes » est **inopérant** (voir §13 P1-15) ; ⚠️ `<button>` imbriqués (HTML invalide).
- **Notifications** : alertes + 5 « Rappels beauté » **statiques** (aucun lien backend).
- **Settings** : CRUD users (admin, react-hook-form+zod), préférences **factices** (toast seulement), boutons Fitzpatrick I–VI → `PUT /type-peau`. ⚠️ `enabled: isAdmin` sur la query users rend la section Fitzpatrick invisible pour un user simple.
- **Landing** : marque « **SkinAura** » dans le footer (l.1260) au lieu de SkinBeauty.

### 9.5 Configuration / Docker
- `vite.config.ts` : cibles via variables **Node** `PROFIL_API_TARGET` (8081), `ROUTINE_API_TARGET` (3001), `KEYCLOAK_TARGET` (8099) ; proxy `/utilisateurs|/analyses|/alertes|/welcome`, `/routines|/health`, `/realms` ; `tanstackStart.server.entry = "server"` ; port 3000 strictPort:false en dev ET preview.
- `.env.local` (ignoré git et Docker) : URLs vides + realm/client ID.
- `frontend/Dockerfile` : `node:22-alpine`, `npm install`, `npm run build`, runtime copie `node_modules`, `dist`, **`src` et `vite.config.ts`** (nécessaire au plugin TanStack au démarrage de preview), `CMD npx vite preview --host 0.0.0.0 --port 3000 --strictPort`, `EXPOSE 3000`. **Pas d'`index.html`** dans `dist/client` (SSR) → nginx ne conviendrait pas.
- ⚠️ Hors docker-compose, le conteneur frontend retombe sur `localhost:8081/3001/8099` **en interne** → services injoignables (les bonnes cibles ne sont fournies que par le compose).

---

## 10. CI/CD

`.github/workflows/ci-cd.yml` — déclenchement push `main`/`develop`, PR vers `main` :

| Job | Étapes | ⚠️ |
|---|---|---|
| `build-java` | matrix 4 services, JDK17, `mvn clean package -DskipTests`, `mvn test` (`continue-on-error: true`) | tests ignorés en cas d'échec |
| `build-nestjs` | Node 20, **`npm ci`** avec `cache-dependency-path: backend/routine-ms/package-lock.json` | **ce lockfile n'existe pas** → job casse |
| `build-frontend` | Node 20, `npm ci`, `npm run build` (`continue-on-error: true`) | erreurs de build tolérées |
| `docker-push` | login Docker Hub, buildx, push 5 images (`*-eureka-server`, `*-config-server`, `*-profil-ms`, `*-routine-ms`, `*-gateway`) sur `main` | `needs: [build-java, build-nestjs]` (pas frontend), secrets `DOCKER_USERNAME`/`DOCKER_PASSWORD` attendus, aucune image frontend poussée |

---

## 11. DOCUMENTATION EXISTANTE & FIABILITÉ

| Document | Qualité | Divergences avec le code |
|---|---|---|
| `README.md` | Moyen | Realm `DeepSkynRealm` et client `deepskyn-frontend` (faux : `SkinBeautyRealm`/`skinbeauty-frontend`) ; configuration Keycloak « manuelle » alors qu'elle est importée ; `cd backend && docker-compose up --build` (faux) ; frontend annoncé port 3000 alors que Docker = 8083 ; table des rôles « admin = CRUD complet » (faux pour `/routines/**`) ; 5 règles de conflit listées au lieu de 8 ; CI/CD décrit comme vert alors que le job NestJS casse |
| `GUIDE_PROJET.md` (45 ko, 823 lignes) | **Très bon** | Section 15 « Limites connues » fidèle au code ; quelques points déjà corrigés localement (binding) ; mentionne encore 3307 pour XAMPP (cohérent avec `application-local`, pas avec le compose) |
| `ARCHITECTURE_COMPLETE.md` (37 ko, ~640 lignes) | Bon mais périmé | §14.6 dit MySQL **3307** (faux : 3308) ; arbre §15 montre `backend/docker-compose.yml` (supprimé) ; §14.7 dit « en production, passer par Gateway » (faux : le front appelle directement les services) ; javadocs DeepSkyn ; `deepskyn-realm.json` présent mais non utilisé |
| `backend/routine-ms/README.md` (127 lignes) | Bon | l.102‑106 « depuis la racine du backend : docker-compose up --build » (faux) |
| `frontend/src/routes/README.md` | Bon | conventions de routage exactes |

**Conclusion** : pour comprendre le projet, lire **ce document + `GUIDE_PROJET.md`** en priorité ; utiliser `README.md`/`ARCHITECTURE_COMPLETE.md` comme contexte historique uniquement.

---

## 12. ÉTAT GIT — TRAVAIL NON COMMITÉ (CRITIQUE)

Branche `main`, synchro `origin/main`, derniers commits : `d867f3a resolve merge conflict`, `2daa156 initial commit SkinBeauty full microservices + frontend`, `c059ff7 Initial commit`.

**16 fichiers modifiés/supprimés + 5 fichiers non suivis (21 au total).**

### 12.1 Les 3 correctifs backend vitaux (non commités)

| Fichier | Modification | Pourquoi c'est vital |
|---|---|---|
| `backend/profil-ms/.../config/RabbitMQConfig.java` (+51 lignes) | Ajout de `DirectExchange("skinbeauty.exchange")`, queue durable et **binding `conflit_detecte_queue`** | Sans binding, les messages publiés par routine-ms sur l'exchange ne sont **jamais routés** → historique d'alertes vide. Le commentaire du code le dit explicitement. |
| `backend/profil-ms/.../entity/AnalyseCutanee.java` | `@ManyToOne(fetch=LAZY)` → **`EAGER`** | Correction probable de sérialisation/lazy-loading. |
| `backend/routine-ms/src/config/eureka.config.ts` | Ajout `SERVICE_HOST`/`SERVICE_IP`, `homePageUrl`, `maxRetries 3→5`, défaut `routine-ms` au lieu de `localhost` | Nécessaire en Docker (injecté par le compose) ; mais **défaut cassé en local** (voir §13 P1-3). |

⚠️ Les `.class` dans `profil-ms/target/` datent du 21/06 alors que les sources datent du 23/06 → **artefacts compilés périmés**, ne pas s'y fier ; faire `mvn clean package`.

### 12.2 Autres modifications

- `backend/docker-compose.yml` **supprimé** ; `docker-compose.yml` racine **non versionné** (avec changement de port 3307→3308 et `SERVICE_HOST/IP`).
- `backend/.idea/vcs.xml` modifié (mapping Git parent) — métadonnées IDE, sans impact fonctionnel.
- `README.md` modifié (ajout des liens vers `GUIDE_PROJET.md` et du port 8083).
- `frontend/` : `Dockerfile`, `.dockerignore`, `src/hooks/use-auth.ts` **non suivis** ; `api.ts`, `keycloak.ts`, `vite.config.ts`, `package-lock.json` et 6 routes modifiés (~1250 insertions) → **toute la couche auth est un travail en cours**.
- `GUIDE_PROJET.md`, `ARCHITECTURE_COMPLETE.md`, `AUDIT_COMPLET.md` : non versionnés.

**Action recommandée avant toute livraison** : committer (ou intégrer proprement) l'ensemble après correction des anomalies P0/P1, et ajouter `.gitignore` pour `backend/.idea/`, `backend/*/target/`, artefacts `dist/`.

---

## 13. AUDIT DES ANOMALIES — CLASSÉES PAR CRITICITÉ

### P0 — Bloquant / sécurité

| # | Anomalie | Localisation | Impact | Correction |
|---|---|---|---|---|
| P0-1 | Binding RabbitMQ `conflit_detecte_queue` **non commité** | `RabbitMQConfig.java` | Alertes jamais persistées depuis un checkout propre | Commiter le correctif |
| P0-2 | Aucune protection de route frontend ; session en mémoire ; mode démo sans token | `src/routes/*`, `keycloak.ts`, `auth.tsx` | Accès anonyme aux écrans, F5 = logout, illusion de session | `beforeLoad` + garde, persistance sécurisée (refresh httpOnly), supprimer le mode démo |
| P0-3 | `PUT`/`DELETE /routines/**` seulement `authenticated()` | `SecurityConfig.java` l.83 | N'importe quel user modifie/supprime la routine d'autrui | Ajouter `hasRole("admin")` sur ces verbes (ou ownership check) |
| P0-4 | profil-ms/routine-ms exposés sans JWT, CORS `*` | `application.properties`, `docker-compose.yml` | Contournement total de la Gateway | Restreindre les ports aux réseaux internes ou appliquer la sécurité |
| P0-5 | docker-compose versionné ni au bon endroit ; docs avec ancienne commande | racine / `README.md` / docs | `cd backend && docker-compose up` échoue ; CI ne teste pas le compose | Commiter le compose racine, corriger les docs |
| P0-6 | CI job `build-nestjs` référence un `package-lock.json` inexistant | `.github/workflows/ci-cd.yml` l.73,77 | Pipeline rouge en permanence | Générer le lockfile et le committer ; `npm ci` |
| P0-7 | Issuer JWT `keycloak:8099` vs tokens `localhost:8099` | Gateway + `keycloak.ts` | 401 sur la Gateway | Obtenir le token via le proxy `/realms` (comme le fait le front) ou aligner l'issuer |

### P1 — Fonctionnel majeur

| # | Anomalie | Localisation | Impact | Correction |
|---|---|---|---|---|
| P1-1 | Producteurs Java publient sur **l'exchange par défaut** | `AnalyseService`, `UtilisateurService` | Messages perdus si routine-ms n'est pas encore démarré (queue pas créée) | `convertAndSend(EXCHANGE, ROUTING_KEY, payload)` |
| P1-2 | Converter JSON absent du listenercontainer | `RabbitMQConfig.java` | `AlerteConflitListener` peut échouer à convertir la `Map` → alerte perdue silencieusement | Déclarer `SimpleRabbitListenerContainerFactory` avec `Jackson2JsonMessageConverter` |
| P1-3 | Défaut Eureka `SERVICE_HOST='routine-ms'` en local | `eureka.config.ts` | En dev, health-check non résolvable (`routine-ms:3001`) | Défaut `localhost` ; ne passer `routine-ms` que via le compose |
| P1-4 | `apiFetch` appelle `res.json()` sur 204 | `api.ts` l.94 | `DELETE /analyses` et `DELETE /routines` lèvent `SyntaxError` | Lire le texte et parser conditionnellement |
| P1-5 | `utilisateurApi.delete` et `configApi.getWelcome` contournent `apiFetch` | `api.ts` l.123,231 | Pas de JWT, pas de gestion d'erreur | Passer par `apiFetch` |
| P1-6 | `DELETE /analyses/{id}` appelé par le front mais absent du backend | `analysis.tsx` / `AnalyseController` | 405 | Ajouter l'endpoint ou retirer le bouton |
| P1-7 | Port MySQL hôte 3307 (local/docs) vs 3308 (compose) | 3 fichiers | Confusion / échec de connexion | Alignier sur 3308 |
| P1-8 | `admin` Keycloak sans profil MySQL → `userId=1` (Alice) | `use-auth.ts`, seed | Données d'un autre utilisateur affichées à l'admin | Créer le profil admin ou bloquer l'affichage |
| P1-9 | Inscription et préférences Settings **factices** | `auth.tsx`, `settings.tsx` | Functions annoncées non opérationnelles | Implémenter ou retirer l'UI |
| P1-10 | Modal « Modifier étapes » globale inopérante (`editedStep=null`) | `routine.tsx` l.214‑227 | Bouton sans effet | Initialiser `editedStep` depuis l'étape cliquée / retirer le bouton |
| P1-11 | `<button>` imbriqués | `routine.tsx` l.339/358/365 | HTML invalide, warnings React/hydratation SSR | Remplacer le conteneur par un `<div>` |
| P1-12 | `enabled: isAdmin` sur la query users dans Settings | `settings.tsx` | Le changement de type de peau est inaccessible à un user simple | Activer la query pour tous ; filtrer l'affichage admin seulement |
| P1-13 | Prometheus scrute 2 cibles mortes et ignore routine-ms | `prometheus.yml`, POM | 404/004 dans Grafana | Ajouter les dépendances+exposition actuator, ajouter un job routine-ms |
| P1-14 | 3 realms Keycloak, dont un obsolète et 2 duplicata | `backend/keycloak/` | Confusion d'import, mots de passe en clair | Ne garder que `SkinBeautyRealm-realm.json` |
| P1-15 | `updateSkinType` devine le score (40/65) | `routines.service.ts` | Routine recalculée sur une hypothèse fausse | Transmettre `skinScore` dans le message `profil_maj_queue` |

### P2 — Qualité / dette

| # | Anomalie | Localisation |
|---|---|---|
| P2-1 | `generatedAt` réinitialisé à chaque régénération | `routines.service.ts` l.94‑95 |
| P2-2 | Détection de conflits sur toutes les paires AM+PM, sans tenir compte du moment d'application | `conflict-detector.service.ts` |
| P2-3 | `MySQL8Dialect` déprécié/supprimé en Hibernate 6.5 | `profil-ms/application.properties` |
| P2-4 | `spring.config.import` + `cloud.config.enabled=false` dans le Gateway | `gateway/application.properties` |
| P2-5 | `config/routine-ms.properties` inutilisé | `config-server` |
| P2-6 | Swagger rendu public par le Gateway mais non routé | `SecurityConfig` + routes Gateway |
| P2-7 | `ObjectMapper` injecté jamais utilisé | `AlerteConflitListener.java` |
| P2-8 | Code mort : `hasRole`, multiples `api.*`, `Edit`, `hero-serum.jpg`, `5.mp4` | frontend |
| P2-9 | ~40 composants shadcn inutilisés + ~25 dépendances Radix mortes ; `use-mobile` ne sert que `sidebar.tsx` mort | `frontend/src/components/ui/` |
| P2-10 | Duplication : sélecteur utilisateur dans 5 routes, `Field` dans 2, tableau d'alertes dans 2 | frontend |
| P2-11 | 4 casts `as any` dans Settings | `settings.tsx` |
| P2-12 | `ThemeToggle` : flash light, ignore `prefers-color-scheme` | `ThemeToggle.tsx` |
| P2-13 | Marque « SkinAura » dans le footer | `index.tsx` l.1260 |
| P2-14 | `index.tsx` monolithe 1300 lignes, 4 vidéos ~5,9 Mo sans lazy loading | `index.tsx` |
| P2-15 | Commentaires/doc obsolètes (« 8 routes », « PKCE », `use-auth` interface, DeepSkyn partout, HELP.md 3.5.15) | multiples |
| P2-16 | Aucun dashboard Grafana JSON provisionné | `monitoring/grafana/dashboards/` |
| P2-17 | 4 tests Java vides, 0 test NestJS/front ; tests backend en `continue-on-error` | `src/test/`, CI |
| P2-18 | Double lockfile (npm + bun), `npm install` au lieu de `npm ci`, `routine-ms` sans lockfile ni `.gitignore` (`.env` versionné) | builds |
| P2-19 | Aucun timeout/AbortController, `retry:1` répété manuellement, `defaultPreloadStaleTime:0` | `api.ts`, `router.tsx` |
| P2-20 | Métadonnées IDE `.idea/` versionnées (`workspace.xml` contient un ancien chemin `stage_4ème`) | `backend/.idea/` |

---

## 14. COMPTES, URLs ET VÉRIFICATIONS

### 14.1 Comptes de test (realm importé)

| Username | Mot de passe | Rôles | Email Keycloak | Profil MySQL ? |
|---|---|---|---|---|
| `alice` | `alice123` | user | alice@skinbeauty.tn | ✅ Alice Dupont (id 1) |
| `admin` | `admin123` | user + admin | admin@skinbeauty.tn | ❌ (retombée sur id 1) |
| `youssef` | `youssef123` | user | youssef@skinbeauty.tn | ✅ |

Admin Keycloak : `admin/admin` (port 8099). RabbitMQ : `guest/guest`. Grafana : `admin/admin`.

### 14.2 URLs

| Service | URL |
|---|---|
| Frontend (Docker) | http://localhost:8083 |
| Frontend (dev) | http://localhost:3000 |
| Eureka | http://localhost:8761 |
| Config Server | http://localhost:8888 |
| profil-ms | http://localhost:8081 (`/welcome`, `/utilisateurs`…) |
| routine-ms Swagger | http://localhost:3001/api-docs |
| Gateway | http://localhost:9999 |
| Keycloak | http://localhost:8099 |
| RabbitMQ UI | http://localhost:15672 |
| Prometheus | http://localhost:9090 |
| Grafana | http://localhost:3000 |

### 14.3 Vérifications rapides

```bash
curl -s http://localhost:8081/welcome            # "Bienvenue ... config-server"
curl -s http://localhost:3001/health             # {"status":"UP","service":"routine-ms"}
curl -s http://localhost:9999/utilisateurs       # 401 sans token
docker compose ps
docker logs -f skinbeauty-routine
```

### 14.4 Dépannage (extrait de `GUIDE_PROJET.md` §16)

| Symptôme | Cause |
|---|---|
| « Welcome to nginx » / page blanche | ancienne image ; rebuild du frontend (le runtime doit être `vite preview`, pas nginx — pas d'`index.html`) |
| « Identifiants incorrects » | username = partie avant `@` de l'email |
| « Keycloak indisponible — mode démo » | proxy `/realms` KO ou Keycloak pas encore `healthy` (attendre ~1 min) |
| Routine non créée après analyse | queue/binding manquant ou routine-ms down |
| Alertes vides malgré conflit `high` | binding `conflit_detecte_queue` absent (P0-1) |
| `401` Gateway avec token valide | issuer `localhost` vs `keycloak` (P0-7) |
| Port 3306 occupé | XAMPP : utiliser 3308 |
| Port 3000 occupé | Grafana : frontend Docker = 8083 |

---

## 15. OÙ INTERVENIR SELON LA TÂCHE

| Objectif | Fichier(s) |
|---|---|
| Ajouter une page | `frontend/src/routes/<nom>.tsx` + `frontend/src/components/skin-beauty/Navbar.tsx` |
| Ajouter un appel API front | `frontend/src/lib/api.ts` |
| Corriger l'auth / protections | `frontend/src/lib/keycloak.ts`, `frontend/src/hooks/use-auth.ts`, `src/router.tsx`, `src/routes/*` |
| Ajouter une règle AM/PM | `backend/routine-ms/src/ai-engine/recommendation.service.ts` |
| Ajouter un conflit | `backend/routine-ms/src/ai-engine/knowledge-base/ingredient-rules.ts` |
| Ajouter un champ utilisateur | `Utilisateur.java` + service + controller + `api.ts` + `settings.tsx` |
| Ajouter un événement MQ | déclarer exchange/queue/binding dans `RabbitMQConfig.java` **et** `rabbitmq.config.ts`, puis producteur/consommateur |
| Ajouter une route Gateway | `backend/gateway/.../application.properties` **et** `SecurityConfig.java` |
| Changer les ports | `docker-compose.yml` + `frontend/vite.config.ts` + `application-local.properties` |
| Changer les comptes de test | `backend/keycloak/SkinBeautyRealm-realm.json` (import seulement sur volume vide) |
| Ajouter une métrique | Actuator (Java) / `/metrics` custom (Node) + `monitoring/prometheus.yml` |
| Corriger la CI | `.github/workflows/ci-cd.yml` + générer `backend/routine-ms/package-lock.json` |

---

## 16. LEXIQUE ET PIÈGES DE NOMMAGE

- **DeepSkyn** = ancien nom du projet. Subsiste dans les javadocs Java, les emails `@deepskyn.tn` du seed MySQL, `deepskyn-realm.json`, les packages `tn.esprit.microservice.*` et `README.md`. Le produit actuel est **SkinBeauty** (realm `SkinBeautyRealm`, client `skinbeauty-frontend`).
- **SkinAura** = autre résidu de marque, uniquement dans le footer de `index.tsx`.
- **BeautySkyn** = troisième variante, dans la bannière du `README.md`.
- **Glow Score** = `AnalyseCutanee.score` (0‑100), affiché par `GlowRing`.
- **Fitzpatrick** = `typePeau` I→VI, choisit le SPF (I-II → 50, III-VI → 30).
- **Upsert MongoDB** = une seule routine par `userId` (`findOneAndUpdate(..., {upsert:true})`, index unique).
- **`login` = ROPC**, pas PKCE malgré les commentaires.
- **La Gateway n'est pas sur le chemin du frontend** : le proxy Vite pointe directement vers les microservices. Les règles de rôles décrites dans les docs ne s'appliquent donc pas aux appels de l'UI.

---

## 17. CONCLUSION POUR UN AGENT

1. **Lire ce document en entier**, puis `GUIDE_PROJET.md` pour les cas d'usage et le dépannage.
2. **Ne pas faire confiance** à `README.md` / `ARCHITECTURE_COMPLETE.md` sur les ports, le realm et la commande de lancement.
3. **Avant toute modification** : sauvegarder / committer l'état actuel, car 3 correctifs vitaux et toute la couche auth frontend ne sont pas versionnés.
4. **Avant tout diagnostic « ça ne marche pas »** : vérifier (a) binding RabbitMQ, (b) `SERVICE_HOST` dans l'environnement de routine-ms, (c) port MySQL 3308, (d) token obtenu via `/realms` et non directement sur 8099.
5. **Avant toute mise en production** : traiter les P0 et P1 de §13, ajouter des tests (actuellement 4 tests vides), figer les dépendances (lockfiles) et protéger les secrets (mots de passe en clair dans les realms, properties et `.env` versionné).

---

## ANNEXE — CHECKLIST DE PRISE EN MAIN (agent receveur)

- [ ] J'ai lu l'intégralité de ce dossier (§1 à §17).
- [ ] J'ai identifié les 5 microservices et les 12 conteneurs (§2, §3).
- [ ] Je connais les 16 endpoints `profil-ms`, les 8 de `routine-ms` et les 7 routes frontend (§4, §9).
- [ ] Je connais les 3 queues RabbitMQ, leurs payloads et le binding critique (§5.2, §12.1).
- [ ] Je sais que le frontend ne passe PAS par la Gateway et que l'auth est en ROPC maison (§8.2, §9.5).
- [ ] Je n'ai pas exécuté de commande Git destructive (§12).
- [ ] Je sais que le compose à utiliser est celui de la **racine** (`docker compose up --build`) et que MySQL hôte = **3308**.
- [ ] Je connais les comptes de test : `alice/alice123` (user), `admin/admin123` (admin, sans profil MySQL), `youssef/youssef123` (§14.1).
- [ ] J'ai pris connaissance des anomalies P0/P1 avant toute modification (§13).
- [ ] Je sais où intervenir selon la tâche (§15) et quels sont les pièges de nommage DeepSkyn / SkinAura / BeautySkyn (§16).

**Fin du dossier de passation.**
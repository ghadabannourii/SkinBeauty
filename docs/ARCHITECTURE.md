# Architecture — état réel du dépôt

> Cartographie du code et de `docker-compose.yml` (15 services par défaut : 12 historiques + Redis, MinIO et le BFF ; 17 avec `--profile ai`, qui ajoute Ollama et `ai-service`).
> Cible et arbitrages : [`architecture/TARGET_ARCHITECTURE.md`](architecture/TARGET_ARCHITECTURE.md). Inventaire : [`PROJECT_INVENTORY.md`](PROJECT_INVENTORY.md). Contrats HTTP : [`architecture/API_CONTRACTS.md`](architecture/API_CONTRACTS.md). Aucun secret n'est reproduit ici.

## 1. Services (`docker-compose.yml`)

| Service | Rôle | Hôte → conteneur | Notes |
|---|---|---|---|
| `mysql` | Base `profil_db` | `3308:3306` | `mysql:8`, volume `mysql_data`, healthcheck `mysqladmin ping` |
| `mongo` | Base `routine-db` | `27017:27017` | `mongo:7`, volume `mongo_data` |
| `rabbitmq` | Broker AMQP + UI | `5672:5672`, `15672:15672` | `rabbitmq:3-management`, healthcheck `rabbitmq-diagnostics ping` |
| `keycloak` | Identité / rôles | `8099:8099` | `start-dev --import-realm --http-port=8099` ; seul `backend/keycloak/SkinBeautyRealm-realm.json` est monté (lecture seule) dans `/opt/keycloak/data/import/` |
| `eureka-server` | Registre | `8761:8761` | `EurekaServerApplication` |
| `config-server` | Configuration native | `8888:8888` | `classpath:/config`, démarre après Eureka `healthy` |
| `profil-ms` | Profil, analyses, alertes, facturation sandbox | `8081:8081` | Spring Boot ; **pas de healthcheck Compose** |
| `routine-ms` | Routines, conflits, historique, suivi | `3001:3001` | NestJS ; Swagger `/api-docs` |
| `gateway` | Point d'entrée JWT | `9999:9999` | Spring Cloud Gateway ; JWT Keycloak |
| `prometheus` | Métriques | `9090:9090` | `backend/monitoring/prometheus.yml` en lecture seule, volume `prometheus_data` |
| `grafana` | Tableaux de bord | `3000:3000` | volumes `grafana_data` + datasources/dashboards |
| `frontend` | React 19 / TanStack Start | `8083:3000` | build SSR servi par Vite preview |
| `ollama` *(profil `ai`)* | LLM/embeddings locaux | `11434:11434` | volume `ollama_data`, healthcheck `ollama list` |
| `ai-service` *(profil `ai`)* | FastAPI : chat, RAG, vision `QUALITY_ONLY` | `8000:8000` | volumes `chroma_data`, `ai_data` ; healthcheck `GET /api/v1/ai/health` |

Volumes nommés : `mysql_data`, `mongo_data`, `prometheus_data`, `grafana_data`, `ollama_data`, `chroma_data`, `ai_data`.
`docker-compose.test-override.yml` (pile E2E locale) retire le port hôte de `mongo` et expose Grafana en `3005`.

## 2. Flux de requêtes

```
Navigateur (Docker :8083 / dev :3000)
  │
  ├─ /api/v1/ai/** ──────────────────► gateway:9999 ──► ai-service:8000 (URI statique)
  ├─ /utilisateurs, /analyses, /alertes, /welcome, /api/** ──► profil-ms:8081  (proxy Vite)
  ├─ /routines, /health ──────────────────────────────────► routine-ms:3001  (proxy Vite)
  ├─ /realms/** ───────────────────────────────────────────► keycloak:8099   (proxy Vite)
  └─ appel direct à la gateway :9999 ──► lb://PROFIL-MS | lb://ROUTINE-MS (Eureka)
```

Routes de la gateway (`backend/gateway/src/main/resources/application.properties:14-34`) :

| Ordre | ID | Prédicat | Destination |
|---:|---|---|---|
| 0 | `ai-service` | `Path=/api/v1/ai/**` | `http://ai-service:8000` (hors Eureka) |
| 1 | `profil-service` | `/utilisateurs/**`, `/analyses/**`, `/alertes/**`, `/welcome`, `/api/v1/**` | `lb://PROFIL-MS` |
| 2 | `routine-service` | `/routines/**`, `/health` | `lb://ROUTINE-MS` |

Le service discovery locator est activé avec des identifiants en minuscules. Le proxy Vite (`frontend/vite.config.ts:10-33`) déclare `/api/v1/ai` **avant** `/api` pour éviter que le préfixe générique capture l'AI ; cibles par défaut : `8081`, `3001`, `8099`, `9999`. En développement, profil-ms et routine-ms sont donc appelés directement, sans passer par la gateway (écart documenté dans `docs/SECURITY_AUDIT.md` §3).

Côté client (`frontend/src/routes/`) : routes `/`, `/auth`, `/auth-callback`, `/onboarding`, `/dashboard`, `/analysis`, `/routine`, `/chat`, `/notifications` (alertes réelles uniquement), `/settings` (profil persisté via `PATCH /api/v1/me/profile` et listings admin), `/subscription` (plans serveur, checkout sandbox, annulation, paiements). La navbar comporte un lien « Premium ». Les scripts disponibles sont `dev`, `build`, `build:dev`, `preview`, `lint`, `format`, `test`, `test:watch`, `test:coverage`.

## 3. Identité et autorisation

- Realm Keycloak `SkinBeautyRealm`, client public `skinbeauty-frontend` (Authorization Code + PKCE ; ROPC uniquement derrière `VITE_ENABLE_ROPC_LOGIN`). Rôles `user` / `admin`, token 3600 s. Voir `backend/keycloak/SkinBeautyRealm-realm.json`.
- La gateway valide JWT (JWKS + expiration + liste fermée d'issuers) et mappe `realm_access.roles` en `ROLE_<rôle>` (`KeycloakRoleConverter`, `backend/gateway/.../SecurityConfig.java:57-79,89-146`). `/actuator/**`, `/eureka/**`, Swagger et `POST /api/v1/billing/webhook` sont publics ; `/api/v1/admin/**` exige `admin`.
- `profil-ms` revalide le JWT en défense en profondeur ; les endpoints `/api/v1/me/**`, `/api/v1/alertes` et `/api/v1/billing/**` résolvent l'identité depuis le claim `sub` (aucun `userId` client). `CurrentUserService.assertOwnership` protège les ressources personnelles.
- `routine-ms` exige `Bearer` (`CurrentUserGuard`) puis résout le profil via `GET {PROFIL_MS_URL}/api/v1/me/profile` ; `OwnershipGuard` compare le `userId` de la route/du corps au `profileId` issu du `sub`. `GET /routines/:id` vérifie la propriété après lecture, sans contournement admin (`backend/routine-ms/src/routines/routines.controller.ts:199-208`).
- `ai-service` revérifie signature/expiration/issuer et filtre ses conversations par `owner_sub` (`docs/AI_AUDIT.md`).

## 4. Persistance

| Store | Contenu | Mécanisme |
|---|---|---|
| MySQL `profil_db` | utilisateurs, analyses, alertes, abonnements, paiements | JPA, `spring.jpa.hibernate.ddl-auto=update` ; seed idempotent `ApplicationRunner` (4 utilisateurs, 4 analyses) |
| MongoDB `routine-db` | routines, conflits, historique, suivi journalier | schémas Mongoose |
| SQLite `AI_CONVERSATIONS_DB` | conversations / messages IA | `CREATE TABLE IF NOT EXISTS`, index `owner_sub`, cascade |

Aucun module Maven agrégateur à la racine : 4 POM indépendants (`backend/eureka-server`, `backend/config-server`, `backend/profil-ms`, `backend/gateway`), Java 17, Spring Boot 3.3.5, Spring Cloud 2023.0.3. Aucun Flyway/Liquibase.

Appel synchrone interne : OpenFeign `profil-ms` → `routine-ms` (`/routines/user/{userId}`, `/conflicts`, `POST /routines/generate`).

## 5. Messagerie

Exchange direct `skinbeauty.exchange` ; la routing key est le nom de la queue (`backend/profil-ms/.../config/RabbitMQConfig.java:32-36`, `backend/routine-ms/src/config/rabbitmq.config.ts:14`) :

| Routing key | Producteur → consommateur | Effet |
|---|---|---|
| `analyse_terminee_queue` | `profil-ms` → `routine-ms` | génère/écrase la routine après `POST /analyses` |
| `profil_maj_queue` | `profil-ms` → `routine-ms` | recalcule la routine après changement de type de peau |
| `conflit_detecte_queue` | `routine-ms` → `profil-ms` | crée une alerte lors d'un conflit `high` |

Le cahier prévoit une envelope corrélée, des DLQ et des événements normalisés (`skin.analysis.*`, `routine.*`) : voir [`architecture/API_CONTRACTS.md` §9](architecture/API_CONTRACTS.md) et [`TARGET_ARCHITECTURE.md` §3.7](architecture/TARGET_ARCHITECTURE.md). Ces éléments sont des écarts à arbitrer, pas une description du comportement actuel.

## 6. Profil IA (optionnel)

`--profile ai` ajoute `ollama` et `ai-service`. `CHROMA_ENABLED=false` : le vector store est en mémoire, `chroma_data` est réservé à une installation future de `chromadb` (absent de `requirements.txt`). Le service démarre en mode dégradé sans Ollama ; `/api/v1/ai/health` est informatif (`DEGRADED` → 200) tandis que `/api/v1/ai/ready` renvoie 503 si une dépendance requise manque. La vision reste `QUALITY_ONLY` : aucun score ni diagnostic fabriqué. Contrat détaillé dans [`ai-service/README.md`](../ai-service/README.md) et [`AI_AUDIT.md`](AI_AUDIT.md).

## 7. Écarts à arbitrer par le jury

| Écart constaté | Référence |
|---|---|
| Stack du cahier (Prisma, PostgreSQL, Vertex AI/Gemini, Cloud Storage, Konnect) absente du code ; conservation de l'existant proposée | [`CDC_TRACEABILITY.md`](CDC_TRACEABILITY.md), [`TARGET_ARCHITECTURE.md`](architecture/TARGET_ARCHITECTURE.md) |
| AI : 2 conteneurs (`ollama`, `ai-service`) au lieu des 3 prévus ; Chroma non installé, `chroma_data` inutilisé | [`DEPLOYMENT_GUIDE.md` §7](DEPLOYMENT_GUIDE.md) |
| Proxy Vite direct vers profil-ms/routine-ms : la gateway n'est pas sur tout le trafic frontend | [`SECURITY_AUDIT.md`](SECURITY_AUDIT.md) (SEC-04) |
| Identifiants de démonstration versionnés, ports hôte larges, absence de TLS/HSTS | [`SECURITY_AUDIT.md`](SECURITY_AUDIT.md) |
| Pas de migrations de base versionnées (`ddl-auto=update`) | [`BACKEND_AUDIT.md`](BACKEND_AUDIT.md), [`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md) |
| Pas de limitation de débit distribuée au niveau de la gateway ; limiteur AI en mémoire par processus | [`SECURITY_AUDIT.md`](SECURITY_AUDIT.md), `ai-service/app/core/rate_limit.py` |
| Schéma d'erreur / enveloppe de pagination uniforme non généralisé hors `/api/v1` | [`architecture/API_CONTRACTS.md` §7](architecture/API_CONTRACTS.md) |
| Fournisseur de paiement réel et modèle de vision validé absents (sandbox HMAC et `QUALITY_ONLY` seulement) | [`BACKEND_AUDIT.md`](BACKEND_AUDIT.md), [`AI_AUDIT.md`](AI_AUDIT.md) |

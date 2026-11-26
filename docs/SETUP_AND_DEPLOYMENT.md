# Setup et déploiement — SkinBeauty

> Procédure courte, alignée sur le dépôt. Guide détaillé et checklist de durcissement : [`DEPLOYMENT_GUIDE.md`](DEPLOYMENT_GUIDE.md). Architecture : [`ARCHITECTURE.md`](ARCHITECTURE.md). Tests : [`TEST_AUDIT.md`](TEST_AUDIT.md). Aucun secret n'est reproduit ici : seuls les **noms** de variables sont listés.

## 1. Prérequis

| Outil | Version attendue | Remarque |
|---|---|---|
| Docker Engine + Compose Plugin | Compose v2 | `docker compose config --quiet` doit passer |
| JDK / Maven | Java 17, Maven 3.9+ | 4 POM indépendants, pas d'agrégateur à la racine ; Spring Boot 3.3.5 / Spring Cloud 2023.0.3 |
| Node.js | 24 (CI frontend), 20 (CI routine-ms) | image Docker frontend `node:22-alpine` ; aucun champ `engines` dans `frontend/package.json` |
| Python | 3.11 (CI IA) | `ai-service/requirements.txt` |

Conflits de port connus : MySQL est exposé sur l'hôte en `3308` (pas `3306`) ; le port `3000` est utilisé par Grafana en Docker et par Vite en développement. `docker-compose.test-override.yml` (pile E2E) retire le port hôte de MongoDB et déplace Grafana en `3005`.

## 2. Démarrage (depuis la racine du dépôt)

```bash
# Validation puis pile par défaut : 12 services
docker compose -f docker-compose.yml config --quiet
docker compose -f docker-compose.yml up --build -d
docker compose -f docker-compose.yml ps

# Pile avec l'assistant IA : 14 services (ajoute ollama et ai-service)
docker compose -f docker-compose.yml --profile ai config --services
docker compose -f docker-compose.yml --profile ai up --build

# Variante E2E locale (MongoDB sans port hôte, Grafana en 3005)
docker compose -f docker-compose.yml -f docker-compose.test-override.yml up -d
```

Le realm Keycloak `SkinBeautyRealm` est importé automatiquement depuis `backend/keycloak/SkinBeautyRealm-realm.json` (monté en lecture seule). Les autres fichiers `*-realm.json` du dossier ne sont pas montés.

## 3. Ports exposés

| Service | Hôte → conteneur | URL utile |
|---|---|---|
| `mysql` | `3308:3306` | base `profil_db` (volume `mysql_data`) |
| `mongo` | `27017:27017` | base `routine-db` (volume `mongo_data`) |
| `rabbitmq` | `5672:5672`, `15672:15672` | AMQP + UI de gestion |
| `keycloak` | `8099:8099` | console + realm `SkinBeautyRealm` |
| `eureka-server` | `8761:8761` | tableau de bord Eureka |
| `config-server` | `8888:8888` | configuration native |
| `profil-ms` | `8081:8081` | `GET /welcome` |
| `routine-ms` | `3001:3001` | `GET /health`, Swagger `/api-docs` |
| `gateway` | `9999:9999` | routes JWT `/utilisateurs/**`, `/api/v1/**`, `/api/v1/ai/**` |
| `prometheus` | `9090:9090` | métriques |
| `grafana` | `3000:3000` | tableaux de bord |
| `frontend` | `8083:3000` | application (SSR via Vite preview) |
| `ollama` *(profil `ai`)* | `11434:11434` | modèles locaux |
| `ai-service` *(profil `ai`)* | `8000:8000` | `/api/v1/ai/health`, `/docs` |

Volumes persistants : `mysql_data`, `mongo_data`, `prometheus_data`, `grafana_data`, `ollama_data`, `chroma_data`, `ai_data`.

## 4. Variables d'environnement (noms uniquement)

| Service | Variables |
|---|---|
| `mysql` | `MYSQL_DATABASE`, `MYSQL_ROOT_PASSWORD` |
| `rabbitmq` | `RABBITMQ_DEFAULT_USER`, `RABBITMQ_DEFAULT_PASS` |
| `keycloak` | `KC_BOOTSTRAP_ADMIN_USERNAME`, `KC_BOOTSTRAP_ADMIN_PASSWORD` |
| `grafana` | `GF_SECURITY_ADMIN_USER`, `GF_SECURITY_ADMIN_PASSWORD`, `GF_USERS_ALLOW_SIGN_UP` |
| `profil-ms` | `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME`, `SPRING_DATASOURCE_PASSWORD`, `SPRING_JPA_HIBERNATE_DDL_AUTO`, `EUREKA_CLIENT_SERVICEURL_DEFAULTZONE`, `SPRING_RABBITMQ_HOST`, `SPRING_RABBITMQ_PORT`, `SPRING_RABBITMQ_USERNAME`, `SPRING_RABBITMQ_PASSWORD`, `SPRING_CONFIG_IMPORT`, `BILLING_WEBHOOK_SECRET` |
| `routine-ms` | `PORT`, `MONGO_URI`, `EUREKA_HOST`, `EUREKA_PORT`, `RABBITMQ_URI`, `PROFIL_MS_URL`, `SERVICE_NAME`, `SERVICE_HOST`, `SERVICE_IP` |
| `gateway` | `EUREKA_CLIENT_SERVICEURL_DEFAULTZONE`, `SPRING_SECURITY_OAUTH2_RESOURCESERVER_JWT_ISSUER_URI`, `SPRING_SECURITY_OAUTH2_RESOURCESERVER_JWT_JWK_SET_URI` |
| `frontend` (conteneur) | `PROFIL_API_TARGET`, `ROUTINE_API_TARGET`, `KEYCLOAK_TARGET`, `AI_API_TARGET` |
| `frontend` (build/client) | `VITE_PROFIL_API_URL`, `VITE_ROUTINE_API_URL`, `VITE_AI_API_URL`, `VITE_KEYCLOAK_URL`, `VITE_KEYCLOAK_REALM`, `VITE_KEYCLOAK_CLIENT_ID`, `VITE_AUTH_REDIRECT_URI`, `VITE_ENABLE_ROPC_LOGIN` (legacy) |
| `ollama` / `ai-service` | `OLLAMA_BASE_URL`, `OLLAMA_ENABLED`, `CHROMA_ENABLED`, `CHROMA_PERSIST_DIR`, `AI_AUTH_ENABLED`, `AI_JWT_ALGORITHM`, `AI_JWT_ISSUER`, `AI_JWKS_URL`, `AI_CONVERSATIONS_DB`, `AI_ENVIRONMENT`, `AI_RATE_LIMIT_CHAT_PER_MINUTE`, `AI_RATE_LIMIT_VISION_PER_MINUTE`, `AI_RATE_LIMIT_WINDOW_SECONDS` |

Les valeurs de démonstration sont fournies par `docker-compose.yml`, `backend/profil-ms/src/main/resources/application.properties`, `frontend/.env.example` et le realm importé ; elles ne sont pas reproduites ici. La configuration IA complète est dans [`ai-service/README.md` §2](../ai-service/README.md). `AI_API_TARGET` pointe vers la gateway (`http://gateway:9999`) pour que le chatbot passe par la vérification JWT.

### Comptes de démonstration

| Utilisateur | Rôle |
|---|---|
| `alice` | `user` |
| `youssef` | `user` |
| `admin` | `admin` |

Les mots de passe sont définis dans le realm importé ; voir [`DEPLOYMENT_GUIDE.md` §3](DEPLOYMENT_GUIDE.md). À remplacer avant toute exposition.

## 5. Santé, readiness et vérifications

```bash
curl -f http://localhost:3001/health                       # routine-ms, public
curl -i http://localhost:3001/routines/user/1              # 401 sans Bearer
curl -f http://localhost:9999/actuator/health              # gateway
curl -H "Authorization: Bearer <ACCESS_TOKEN>" \
     http://localhost:8081/api/v1/me/profile
curl -f http://localhost:8000/api/v1/ai/health             # profil ai
```

- `/health` de `routine-ms` est une réponse constante, même si MongoDB/RabbitMQ sont indisponibles.
- `GET /api/v1/ai/health?strict=false` (défaut) renvoie 200 même en `DEGRADED` ; `GET /api/v1/ai/ready` est strict (503 dès qu'une dépendance requise manque) et doit servir de sonde de déploiement. Le healthcheck Compose d'`ai-service` interroge `/api/v1/ai/health` ; `profil-ms` n'a pas de healthcheck Compose.
- MySQL, MongoDB, RabbitMQ, Keycloak, Eureka, Config Server, Ollama et `ai-service` déclarent des healthchecks dans `docker-compose.yml`.

## 6. Tests (commandes exactes, depuis la racine)

```bash
# Java — 4 modules indépendants
mvn -f backend/eureka-server/pom.xml test
mvn -f backend/config-server/pom.xml test
mvn -f backend/profil-ms/pom.xml test
mvn -f backend/gateway/pom.xml test

# routine-ms
cd backend/routine-ms && npm ci && npm run build && npm run lint && npm test

# frontend
cd frontend && npm ci && npx tsc --noEmit -p tsconfig.json && npm run lint && npm test && npm run build

# ai-service
cd ai-service && python -m pytest -q
```

CI (`.github/workflows/ci.yml`) : jobs indépendants `frontend` (Node 24, typage, lint, `test:coverage`, build), `java` (matrice des 4 modules, JDK 17), `nestjs` (Node 20, build/lint/test/coverage), `ai` (Python 3.11, `pytest -q`), `docker` (`config` par défaut et `--profile ai`, builds avec `push: false`), `security` (`npm audit` frontend + routine-ms, `pip-audit` IA). Aucun `continue-on-error`. `.github/workflows/ci-cd.yml` ne publie sur Docker Hub que si `DOCKER_USERNAME` et `DOCKER_PASSWORD` existent. L'exécution GitHub live reste à examiner (`NEEDS_VALIDATION`) ; les exécutions locales rapportées sont dans [`TEST_AUDIT.md`](TEST_AUDIT.md).

## 7. Durcissements connus avant production

- Identifiants de démonstration versionnés dans le compose et le realm ; à injecter par secret/vault.
- Ports hôte largement ouverts : limiter la liaison à l'interface locale et n'exposer que la gateway.
- Absence de TLS de bout en bout et de HSTS.
- Aucune migration de schéma versionnée : `spring.jpa.hibernate.ddl-auto=update`, pas de Flyway/Liquibase.
- Pas de limitation de débit distribuée à la gateway ; le limiteur IA est local au processus (`ai-service/app/core/rate_limit.py`).
- `CHROMA_ENABLED=false` et `chromadb` absent : `chroma_data` n'est pas utilisé et Chroma n'entre pas dans la readiness.
- Proxies Vite directs vers profil-ms/routine-ms en développement (gateway contournée) ; ROPC activable via `VITE_ENABLE_ROPC_LOGIN`.
- Facturation sandbox uniquement ; aucun fournisseur de paiement réel, aucun modèle de vision validé (`QUALITY_ONLY`).

Suivi des décisions et écarts : [`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md), [`SECURITY_AUDIT.md`](SECURITY_AUDIT.md), [`CDC_TRACEABILITY.md`](CDC_TRACEABILITY.md).

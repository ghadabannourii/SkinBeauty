# Setup et déploiement — SkinBeauty

> Procédure courte, alignée sur le dépôt. Guide détaillé : [`DEPLOYMENT_GUIDE.md`](DEPLOYMENT_GUIDE.md). Durcissement : [`SECURITY_HARDENING.md`](SECURITY_HARDENING.md). Architecture : [`ARCHITECTURE.md`](ARCHITECTURE.md). Tests : [`TEST_AUDIT.md`](TEST_AUDIT.md). Aucun secret n'est reproduit ici : seuls les **noms** de variables sont listés.

> **Comptage des services** : la pile livrée comporte **15 services par défaut et 17 avec `--profile ai`** (12 services historiques + Redis, MinIO et le BFF ; Ollama et `ai-service` s'ajoutent avec le profil `ai`). Vérification exécutée localement : `docker compose --env-file .env.example -f docker-compose.yml config --services` → 15, avec `--profile ai` → 17.

## 1. Prérequis et secrets

| Outil | Version attendue | Remarque |
|---|---|---|
| Docker Engine + Compose Plugin | Compose v2 | `docker compose --env-file .env.example -f docker-compose.yml config --quiet` doit passer |
| JDK / Maven | Java 17, Maven 3.9+ | 4 POM indépendants, pas d'agrégateur à la racine ; Spring Boot 3.3.5 / Spring Cloud 2023.0.3 |
| Node.js | 24 (CI frontend/Playwright), 20 (CI routine-ms) | image Docker frontend `node:22-alpine` ; aucun champ `engines` dans `frontend/package.json` |
| Python | 3.11 (CI IA) | `ai-service/requirements.txt` |

Avant le premier démarrage :

```bash
cp .env.example .env
# Remplacer les valeurs fictives CHANGE_ME_* par des valeurs propres, stockées
# dans un gestionnaire de secrets. Le .env racine est ignoré par Git.
```

Le `.env.example` ne contient que des valeurs **fictives** : il permet de valider la configuration Compose en CI sans secret réel. Les noms de variables sont listés au §4 et dans [`SECURITY_HARDENING.md`](SECURITY_HARDENING.md) §1. **Ne jamais committer le `.env` ni transmettre les valeurs réelles dans un ticket ou un log.**

### Où récupérer les valeurs à mettre dans `.env`

| Variables | Source à contacter | Effet si absente |
|---|---|---|
| `MYSQL_ROOT_USERNAME`, `MYSQL_ROOT_PASSWORD`, `MYSQL_DATABASE` | Secret d'infrastructure MySQL (Vault / gestionnaire d'équipe) | Compose refuse de démarrer |
| `RABBITMQ_DEFAULT_USER`, `RABBITMQ_DEFAULT_PASS` | Secret d'infrastructure RabbitMQ | Compose refuse de démarrer |
| `KEYCLOAK_ADMIN_USERNAME`, `KEYCLOAK_ADMIN_PASSWORD` | Compte admin du realm Keycloak (à créer hors dépôt) | Compose refuse de démarrer |
| `GRAFANA_ADMIN_USER`, `GRAFANA_ADMIN_PASSWORD` | Secret de l'instance Grafana | Compose refuse de démarrer |
| `REDIS_PASSWORD`, `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD` | Secret d'infrastructure Redis / MinIO (bucket `skinbeauty-private` à créer) | Compose refuse de démarrer |
| `BILLING_WEBHOOK_SECRET` | Secret partagé avec le fournisseur du webhook sandbox | Compose refuse de démarrer ; webhook rejeté |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_SUCCESS_URL` | Dashboard **Stripe mode TEST** → *Developers → API keys* et *Webhooks* (endpoint `POST /api/v1/billing/webhook/stripe`) | Sandbox interne inchangé ; `/checkout/stripe` répond `503 PROVIDER_NOT_CONFIGURED` |
| `VITE_BFF_URL` (`/bff`), `BFF_CORS_ORIGIN` | Valeur de déploiement (aucun secret) | Session en mémoire, déconnexion au F5 |
| `VITE_BILLING_PROVIDER` (`stripe`) | Choix de configuration (aucun secret) | Sandbox interne inchangé |
| `VITE_GOOGLE_SSO_ENABLED` (`true`) | Nécessite un IdP Google configuré dans Keycloak | Bouton désactivé avec explication |
| `AI_REDIS_URL`, `AI_REDIS_DB`, `AI_STORAGE_*` | Voir [`ai-service/README.md`](../ai-service/README.md) | Limiteur mémoire ; aucune image stockée |

Les variables `VITE_*` du client sont injectées au **build** Vite (args du `frontend/Dockerfile`) : modifier `.env` impose un `docker compose up --build` pour qu'elles prennent effet.

Conflits de port connus : MySQL est exposé sur l'hôte en `3308` (pas `3306`) ; le port `3000` est utilisé par Grafana en Docker et par Vite en développement. `docker-compose.test-override.yml` (pile E2E) retire le port hôte de MongoDB et déplace Grafana en `3005`.

## 2. Démarrage (depuis la racine du dépôt)

```bash
# Validation puis pile par défaut : 15 services
docker compose --env-file .env.example -f docker-compose.yml config --quiet
docker compose --env-file .env.example -f docker-compose.yml up --build -d
docker compose --env-file .env.example -f docker-compose.yml ps

# Pile avec l'assistant IA : 17 services (ajoute ollama et ai-service)
docker compose --env-file .env.example -f docker-compose.yml --profile ai config --services
docker compose --env-file .env.example -f docker-compose.yml --profile ai up --build

# Variante E2E locale (MongoDB sans port hôte, Grafana en 3005)
docker compose --env-file .env.example -f docker-compose.yml -f docker-compose.test-override.yml up -d
```

Pour un environnement réel, remplacer `.env.example` par votre `.env` dans ces commandes et appliquer les mesures de [`SECURITY_HARDENING.md`](SECURITY_HARDENING.md). Le realm Keycloak `SkinBeautyRealm` est importé automatiquement depuis `backend/keycloak/SkinBeautyRealm-realm.json` (monté en lecture seule) ; les autres fichiers `*-realm.json` du dossier ne sont pas montés.

## 3. Ports exposés

| Service | Hôte → conteneur | URL utile |
|---|---|---|
| `mysql` | `3308:3306` | base `profil_db` (volume `mysql_data`) |
| `mongo` | `27017:27017` | base `routine-db` (volume `mongo_data`) |
| `rabbitmq` | `5672:5672`, `15672:15672` | AMQP + UI de gestion |
| `redis` | `6379:6379` | cache / files légères (mot de passe requis, volume `redis_data`) |
| `minio` | `9000:9000`, `9001:9001` | API S3 + console (volume `minio_data`) |
| `keycloak` | `8099:8099` | console + realm `SkinBeautyRealm` |
| `eureka-server` | `8761:8761` | tableau de bord Eureka |
| `config-server` | `8888:8888` | configuration native |
| `profil-ms` | `8081:8081` | `GET /welcome` |
| `routine-ms` | `3001:3001` | `GET /health`, Swagger `/api-docs` |
| `gateway` | `9999:9999` | routes `/utilisateurs/**`, `/analyses/**`, `/alertes/**`, `/welcome`, `/api/v1/**`, `/routines/**`, `/health`, `/api/v1/ai/**` |
| `bff` | `8084:8084` | `/auth/session`, `/auth/logout`, proxy `GET /api/**` (session HttpOnly) |
| `prometheus` | `9090:9090` | métriques |
| `grafana` | `3000:3000` | tableaux de bord provisionnés |
| `frontend` | `8083:3000` | application (SSR via Vite preview) |
| `ollama` *(profil `ai`)* | `11434:11434` | modèles locaux |
| `ai-service` *(profil `ai`)* | `8000:8000` | `/api/v1/ai/health`, `/ready`, `/metrics`, `/docs` |

Volumes persistants : `mysql_data`, `mongo_data`, `redis_data`, `minio_data`, `prometheus_data`, `grafana_data`, `ollama_data`, `chroma_data`, `ai_data`. Aucun n'est chiffré au repos : voir [`SECURITY_HARDENING.md`](SECURITY_HARDENING.md) §4.

En développement, `frontend/vite.config.ts` route tout le trafic applicatif vers la gateway (`http://localhost:9999`) : `/api/**` (dont `/api/v1/ai/**` déclaré avant `/api`), `/utilisateurs`, `/analyses`, `/alertes`, `/welcome`, `/routines`, `/health`. `/realms` reste dirigé vers Keycloak pour le flux PKCE et `/bff` vers `http://localhost:8084` si le BFF est déployé. En conteneur, les variables Node `GATEWAY_TARGET`, `KEYCLOAK_TARGET` et `BFF_TARGET` sont injectées par le compose.

## 4. Variables d'environnement (noms uniquement)

| Service / usage | Variables |
|---|---|
| `.env` racine (obligatoires) | `MYSQL_DATABASE`, `MYSQL_ROOT_USERNAME`, `MYSQL_ROOT_PASSWORD`, `RABBITMQ_DEFAULT_USER`, `RABBITMQ_DEFAULT_PASS`, `KEYCLOAK_ADMIN_USERNAME`, `KEYCLOAK_ADMIN_PASSWORD`, `GRAFANA_ADMIN_USER`, `GRAFANA_ADMIN_PASSWORD`, `BILLING_WEBHOOK_SECRET`, `REDIS_PASSWORD`, `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD` |
| `.env` racine (optionnels) | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_SUCCESS_URL`, `VITE_BFF_URL`, `VITE_BILLING_PROVIDER`, `VITE_GOOGLE_SSO_ENABLED`, `BFF_CORS_ORIGIN` |
| `mysql` | `MYSQL_DATABASE`, `MYSQL_ROOT_USERNAME`, `MYSQL_ROOT_PASSWORD` |
| `rabbitmq` | `RABBITMQ_DEFAULT_USER`, `RABBITMQ_DEFAULT_PASS` |
| `redis` | `REDIS_PASSWORD` (appliqué via `redis-server --requirepass` au démarrage) |
| `minio` | `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD` |
| `keycloak` | `KC_BOOTSTRAP_ADMIN_USERNAME`, `KC_BOOTSTRAP_ADMIN_PASSWORD` (alimentés par `KEYCLOAK_ADMIN_*`) |
| `grafana` | `GF_SECURITY_ADMIN_USER`, `GF_SECURITY_ADMIN_PASSWORD`, `GF_USERS_ALLOW_SIGN_UP` (les deux premiers alimentés par `GRAFANA_ADMIN_*`) |
| `profil-ms` | `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME`, `SPRING_DATASOURCE_PASSWORD`, `SPRING_JPA_HIBERNATE_DDL_AUTO`, `EUREKA_CLIENT_SERVICEURL_DEFAULTZONE`, `SPRING_RABBITMQ_HOST`, `SPRING_RABBITMQ_PORT`, `SPRING_RABBITMQ_USERNAME`, `SPRING_RABBITMQ_PASSWORD`, `SPRING_CONFIG_IMPORT`, `BILLING_WEBHOOK_SECRET`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_SUCCESS_URL` |
| `routine-ms` | `PORT`, `MONGO_URI`, `EUREKA_HOST`, `EUREKA_PORT`, `RABBITMQ_URI`, `PROFIL_MS_URL`, `SERVICE_NAME`, `SERVICE_HOST`, `SERVICE_IP` |
| `gateway` | `EUREKA_CLIENT_SERVICEURL_DEFAULTZONE`, `SPRING_SECURITY_OAUTH2_RESOURCESERVER_JWT_ISSUER_URI`, `SPRING_SECURITY_OAUTH2_RESOURCESERVER_JWT_JWK_SET_URI` |
| `bff` | `PORT`, `NODE_ENV`, `GATEWAY_URL`, `KEYCLOAK_ISSUER`, `KEYCLOAK_CLIENT_ID`, `BFF_CORS_ORIGIN` |
| `frontend` (conteneur) | `GATEWAY_TARGET`, `KEYCLOAK_TARGET`, `BFF_TARGET` (variables Node du proxy Vite) |
| `frontend` (build/client) | `VITE_PROFIL_API_URL`, `VITE_ROUTINE_API_URL`, `VITE_AI_API_URL`, `VITE_KEYCLOAK_URL`, `VITE_KEYCLOAK_REALM`, `VITE_KEYCLOAK_CLIENT_ID`, `VITE_AUTH_REDIRECT_URI`, `VITE_ENABLE_ROPC_LOGIN` (legacy), `VITE_BFF_URL`, `VITE_BILLING_PROVIDER`, `VITE_GOOGLE_SSO_ENABLED` |
| `ollama` / `ai-service` | `OLLAMA_BASE_URL`, `OLLAMA_ENABLED`, `CHROMA_ENABLED`, `CHROMA_PERSIST_DIR`, `AI_AUTH_ENABLED`, `AI_JWT_ALGORITHM`, `AI_JWT_ISSUER`, `AI_JWKS_URL`, `AI_CONVERSATIONS_DB`, `AI_ENVIRONMENT`, `AI_RATE_LIMIT_CHAT_PER_MINUTE`, `AI_RATE_LIMIT_VISION_PER_MINUTE`, `AI_RATE_LIMIT_WINDOW_SECONDS`, `AI_REDIS_DB`, `AI_REDIS_URL`, `AI_STORAGE_ENABLED`, `AI_STORAGE_ENDPOINT`, `AI_STORAGE_BUCKET`, `AI_STORAGE_ACCESS_KEY`, `AI_STORAGE_SECRET_KEY` |

Les valeurs de démonstration ne sont plus fournies par `docker-compose.yml` : seules des références `${VAR:?message}` y figurent. `.env.example` contient des valeurs fictives `CHANGE_ME_*` ; `frontend/.env.example`, `backend/routine-ms/.env.example` et `ai-service/.env.example` documentent les variables spécifiques à chaque module. La configuration IA complète est dans [`ai-service/README.md` §2](../ai-service/README.md). Si le mot de passe RabbitMQ contient des caractères spéciaux, l'encoder dans l'URI AMQP construite par le compose ; même règle pour `REDIS_PASSWORD` dans `AI_REDIS_URL`. Le service `ai-service` (profil `ai`) reçoit ces URL : le limiteur Redis retombe en mémoire si le driver/Redis est indisponible ; `AI_STORAGE_ENABLED=false` tant que le bucket MinIO `skinbeauty-private` n'est pas créé et validé.

### Comptes de démonstration

| Utilisateur | Rôle |
|---|---|
| `alice` | `user` |
| `youssef` | `user` |
| `admin` | `admin` |

Les mots de passe de ces comptes restent définis dans `backend/keycloak/SkinBeautyRealm-realm.json` (fichier non modifié) : **risque résiduel**, à remplacer avant toute exposition, voir [`SECURITY_HARDENING.md`](SECURITY_HARDENING.md) §1. Les comptes administratifs (`Keycloak`, `Grafana`, `RabbitMQ`, `MySQL`, `Redis`, `MinIO`) sont configurés exclusivement via les noms de variables listés ci-dessus ; aucune valeur réelle n'est documentée.

## 5. Santé, readiness et vérifications

```bash
curl -f http://localhost:3001/health                       # routine-ms, public (réponse constante)
curl -i http://localhost:3001/routines/user/1              # 401 sans Bearer (via gateway en dev)
curl -f http://localhost:9999/actuator/health              # gateway
curl -H "Authorization: Bearer <ACCESS_TOKEN>" \
     http://localhost:9999/api/v1/me/profile                # via gateway
docker compose --env-file .env.example exec redis sh -c 'redis-cli -a "$REDIS_PASSWORD" ping'
curl -f http://localhost:9000/minio/health/live             # MinIO (aucun healthcheck Compose)
curl -f http://localhost:8000/api/v1/ai/health              # profil ai
```

- `/health` de `routine-ms` est une réponse constante, même si MongoDB/RabbitMQ sont indisponibles.
- `GET /api/v1/ai/health?strict=false` (défaut) renvoie 200 même en `DEGRADED` ; `GET /api/v1/ai/ready` est strict (503 dès qu'une dépendance requise manque) et doit servir de sonde de déploiement. Le healthcheck Compose d'`ai-service` interroge encore `/api/v1/ai/health`.
- MySQL, MongoDB, RabbitMQ, Redis, Keycloak, Eureka, Config Server, Ollama et `ai-service` déclarent des healthchecks dans `docker-compose.yml` ; MinIO et `profil-ms` n'en ont pas.
- Dashboards Grafana provisionnés depuis `backend/monitoring/grafana/dashboards/*.json` : `services-runtime.json` (JVM via Prometheus ; textes explicites pour NestJS/FastAPI), `rabbitmq.json` (sources CLI/UI, aucun exporteur configuré), `ai-service.json` (compteurs réellement exposés par `/api/v1/ai/metrics`, non scrapés). Aucun dashboard n'invente de métrique. Le provisioning `dashboard.yml` pointe déjà sur ce dossier : aucune modification n'était nécessaire.

## 6. Tests (commandes exactes, depuis la racine)

```bash
# Java — 4 modules indépendants
mvn -f backend/eureka-server/pom.xml test
mvn -f backend/config-server/pom.xml test
mvn -f backend/profil-ms/pom.xml test
mvn -f backend/gateway/pom.xml test

# routine-ms
cd backend/routine-ms && npm ci && npm run build && npm run lint && npm test

# bff-service (session persistante)
cd backend/bff-service && npm ci --legacy-peer-deps && npm run build && npm test

# frontend
cd frontend && npm ci && npx tsc --noEmit -p tsconfig.json && npm run lint && npm test && npm run build

# ai-service
cd ai-service && python -m pytest -q
```

CI (`.github/workflows/ci.yml`) : jobs indépendants `frontend` (Node 24, typage, lint, `test:coverage`, build), `playwright` (Node 24, `npx playwright install --with-deps chromium`, `npm test:e2e` dans `frontend`), `java` (matrice des 4 modules, JDK 17), `nestjs` (Node 20, build/lint/test/coverage), `bff` (Node 20, build/Jest), `ai` (Python 3.11, `pytest -q`), `docker` (`config` par défaut et `--profile ai` avec `--env-file .env.example`, builds avec `push: false`), `security` (`npm audit` frontend + routine-ms, `pip-audit` IA). Aucun `continue-on-error`. `.github/workflows/ci-cd.yml` valide également le compose avec `--env-file .env.example` (job `validate-compose`, dépendance du job de publication) et ne publie sur Docker Hub que si `DOCKER_USERNAME` et `DOCKER_PASSWORD` existent. La configuration Playwright (`playwright.config.ts`, script `test:e2e`) est fournie par un autre chantier ; le job CI est prêt mais n'a pas été exécuté localement ici. L'exécution GitHub live reste à examiner (`NEEDS_VALIDATION`) ; les exécutions locales rapportées sont dans [`TEST_AUDIT.md`](TEST_AUDIT.md).

## 7. Durcissements connus avant production

- Secrets du compose externalisés vers `.env` (voir §1) ; **mots de passe de démonstration toujours présents dans le realm Keycloak importé** (fichier non modifié).
- Ports hôte largement ouverts : limiter la liaison à l'interface locale et n'exposer que la gateway derrière un reverse proxy TLS (voir [`SECURITY_HARDENING.md`](SECURITY_HARDENING.md) §5).
- Absence de TLS de bout en bout et de HSTS (§2) ; chiffrement au repos non implémenté, à faire valider par l'infra (§4).
- BFF livré (`backend/bff-service`) avec cookie `HttpOnly; SameSite=Strict` et `Secure` en production ; le frontend reste en PKCE mémoire tant que `VITE_BFF_URL` est vide. Le store du BFF est **en mémoire** : à remplacer par Redis avant toute exécution multi-instances. Le refresh silencieux est réel (Keycloak) mais non vérifié ici avec un realm en ligne (`NEEDS_VALIDATION`).
- Stripe est câblé mais inactif sans `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET` ; la sandbox HMAC reste le comportement par défaut. Le compte Stripe test et le webhook doivent être fournis par l'équipe.
- Migrations Flyway V1–V3 ajoutées pour `keycloak_subject` et les tables de facturation, avec un fallback Resilience4j sur l'appel Feign vers `routine-ms`. Le profil de test désactive Flyway (`ddl-auto=create-drop`) : **validation sur MySQL réel `NEEDS_VALIDATION`**.
- Pas de limitation de débit distribuée à la gateway ; le limiteur IA peut utiliser Redis mais reste local au processus en repli (§7 du document de durcissement).
- `CHROMA_ENABLED=false` et `chromadb` absent : `chroma_data` n'est pas utilisé et Chroma n'entre pas dans la readiness.
- Proxies Vite directs supprimés : tout le trafic applicatif passe par la gateway en développement ; `/realms` reste une exception nécessaire au PKCE navigateur.
- Trois dashboards Grafana sont provisionnés (`services-runtime`, `rabbitmq`, `ai-service`) et validés comme JSON ; le scrape et les alertes live ne sont pas prouvés ici (`NEEDS_VALIDATION`).
- Facturation sandbox par défaut ; adaptateur Stripe optionnel mais sans compte TEST ni webhook live. Aucun modèle de vision validé (`QUALITY_ONLY`).

Suivi des décisions et écarts : [`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md), [`SECURITY_AUDIT.md`](SECURITY_AUDIT.md), [`SECURITY_HARDENING.md`](SECURITY_HARDENING.md), [`CDC_TRACEABILITY.md`](CDC_TRACEABILITY.md).

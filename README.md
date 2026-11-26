# SkinBeauty — Companion Dermatologique IA

✨🌿 BeautySkyn🌿✨  🤖 AI-powered skincare companion    👤 Skin profile management  📊 Skin analysis tracking  🧴 Personalized skincare routines  🔒 Secure &amp; scalable microservices architecture    🚀 Spring Boot • NestJS • React • RabbitMQ • Keycloak • Docker

> 📘 **Guide complet du projet (architecture, use cases, gestions, comptes de test, limites) : [`GUIDE_PROJET.md`](GUIDE_PROJET.md)**
> Frontend Docker : **http://localhost:8083** (build TanStack Start servi via Vite preview).

## Démarrage rapide

- Cartographie réelle et écarts : [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- Commandes, ports, variables et durcissements : [`docs/SETUP_AND_DEPLOYMENT.md`](docs/SETUP_AND_DEPLOYMENT.md)
- Guide détaillé : [`docs/DEPLOYMENT_GUIDE.md`](docs/DEPLOYMENT_GUIDE.md)
- Endpoints : [`docs/API_DOCUMENTATION.md`](docs/API_DOCUMENTATION.md) et [`docs/architecture/API_CONTRACTS.md`](docs/architecture/API_CONTRACTS.md)

Depuis la racine :

```bash
docker compose -f docker-compose.yml config --quiet
docker compose -f docker-compose.yml up --build -d
# Assistant IA optionnel (Ollama + FastAPI) :
docker compose -f docker-compose.yml --profile ai up --build
```

---

## Architecture globale

```
              Navigateur — React 19 / TanStack Start / Tailwind
                  Docker :8083  |  dev :3000  (proxy Vite)
                              │
        ┌─────────────────────┼──────────────────────┐
        │  /api/v1/ai/**      │  /utilisateurs, /analyses,
        │                     │  /alertes, /api, /routines
        ▼                     ▼
  Gateway :9999          proxys Vite (dev) ──► profil-ms:8081
  JWT Keycloak +              │                routine-ms:3001
  rôles user/admin            └──────────────► keycloak:8099
        │  lb://PROFIL-MS / lb://ROUTINE-MS (Eureka)
        └──► profil-ms:8081 ──► routine-ms:3001
                    │                  │
                    └──► RabbitMQ :5672 / :15672 ──► skinbeauty.exchange
                          analyse_terminee_queue | profil_maj_queue
                          conflit_detecte_queue

  profil-ms ──► MySQL :3308 (profil_db)       routine-ms ──► MongoDB :27017 (routine-db)
  Infra : Eureka :8761 · Config :8888 · Keycloak :8099 · Prometheus :9090 · Grafana :3000
  Profil ai : ollama :11434 · ai-service :8000 (SQLite conversations, Chroma désactivé)
```

Le `sub` du JWT Keycloak est la source d'identité : `/api/v1/me/profile`, `/api/v1/alertes` et `/api/v1/billing/**` n'acceptent aucun `userId` client. Détails dans [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) et l'[architecture cible](docs/architecture/TARGET_ARCHITECTURE.md).

## Microservices

| Service | Technologie | Port hôte | Données |
|---|---|---|---|
| `eureka-server` | Spring Boot 17 | 8761 | — |
| `config-server` | Spring Boot 17 (profil `native`) | 8888 | — |
| `profil-ms` | Spring Boot 17 + JPA | 8081 | MySQL `profil_db` |
| `routine-ms` | NestJS | 3001 | MongoDB `routine-db` |
| `gateway` | Spring Cloud Gateway | 9999 | — |
| `frontend` | React 19 / TanStack Start / Vite | 8083 → 3000 | — |
| `mysql` | mysql:8 | 3308 → 3306 | volume `mysql_data` |
| `mongo` | mongo:7 | 27017 | volume `mongo_data` |
| `rabbitmq` | rabbitmq:3-management | 5672, 15672 | AMQP + UI |
| `keycloak` | realm `SkinBeautyRealm` (importé) | 8099 | client public `skinbeauty-frontend` |
| `prometheus` / `grafana` | monitoring | 9090 / 3000 | volumes dédiés |
| `ollama` *(profil `ai`)* | modèles locaux | 11434 | volume `ollama_data` |
| `ai-service` *(profil `ai`)* | FastAPI | 8000 | SQLite + volumes `ai_data`, `chroma_data` |

12 services par défaut, 14 avec `--profile ai`.

## Communication

- **Synchrone** : OpenFeign `profil-ms` → `routine-ms` (`/routines/user/{id}`, `/conflicts`, `POST /routines/generate`) ; gateway → services via Eureka ; AI via URI statique `http://ai-service:8000`.
- **Asynchrone** : exchange direct `skinbeauty.exchange` avec routing keys `analyse_terminee_queue` (profil → routine), `profil_maj_queue` (profil → routine), `conflit_detecte_queue` (routine → profil, création d'alerte).
- **IA** : `/api/v1/ai/**` derrière la gateway ; conversation isolée par `sub` ; vision `QUALITY_ONLY` sans score ni diagnostic inventé. Règles déterministes de `routine-ms` source de vérité des conflits.

## Sécurité — Keycloak

Realm `SkinBeautyRealm`, rôles `user` (lecture) et `admin` (CRUD annuaire, administration facturation). Client public `skinbeauty-frontend` : Authorization Code + PKCE par défaut, ROPC uniquement derrière `VITE_ENABLE_ROPC_LOGIN`. La gateway valide JWT (JWKS, expiration, liste fermée d'issuers) et applique les rôles ; les services vérifient aussi l'ownership. Comptes de démonstration : `alice`, `youssef`, `admin` (les mots de passe ne sont pas reproduits ici ; voir [`DEPLOYMENT_GUIDE.md` §3](docs/DEPLOYMENT_GUIDE.md)).

## Tests (commandes depuis la racine)

```bash
mvn -f backend/eureka-server/pom.xml test
mvn -f backend/config-server/pom.xml test
mvn -f backend/profil-ms/pom.xml test
mvn -f backend/gateway/pom.xml test

cd backend/routine-ms && npm ci && npm run build && npm run lint && npm test
cd frontend         && npm ci && npx tsc --noEmit -p tsconfig.json && npm run lint && npm test && npm run build
cd ai-service       && python -m pytest -q
```

CI : `.github/workflows/ci.yml` (frontend, java, nestjs, ai, docker, security ; aucun `continue-on-error`) et `.github/workflows/ci-cd.yml` (publication Docker conditionnée aux secrets `DOCKER_USERNAME` / `DOCKER_PASSWORD`). Commandes détaillées dans [`docs/SETUP_AND_DEPLOYMENT.md`](docs/SETUP_AND_DEPLOYMENT.md).

## État courant

**Preuves exécutées dans l'arbre courant** : **356 tests, 0 échec** (commandes rejouées le 2026-11-26 ; détail dans `docs/TEST_AUDIT.md`).

| Composant | Tests exécutés |
|---|---:|
| Frontend | 63 |
| Java (eureka 2 + config 2 + profil-ms 51 + gateway 6) | 61 |
| routine-ms | 53 |
| ai-service | 179 |

Aucun résultat de run GitHub Actions live n'est revendiqué : `NEEDS_VALIDATION`. Les statuts par module et les limites sont dans les rapports canoniques ci-dessous ; [`docs/TEST_AUDIT.md`](docs/TEST_AUDIT.md) contient des instantanés d'exécution antérieurs.

- [`docs/PROJECT_INVENTORY.md`](docs/PROJECT_INVENTORY.md) — inventaire du dépôt
- [`docs/BACKEND_AUDIT.md`](docs/BACKEND_AUDIT.md) · [`docs/FRONTEND_AUDIT.md`](docs/FRONTEND_AUDIT.md) · [`docs/AI_AUDIT.md`](docs/AI_AUDIT.md)
- [`docs/SECURITY_AUDIT.md`](docs/SECURITY_AUDIT.md) · [`docs/TEST_AUDIT.md`](docs/TEST_AUDIT.md) · [`docs/TEST_STRATEGY.md`](docs/TEST_STRATEGY.md)
- [`docs/CDC_TRACEABILITY.md`](docs/CDC_TRACEABILITY.md) · [`docs/IMPLEMENTATION_PLAN.md`](docs/IMPLEMENTATION_PLAN.md)
- [`docs/architecture/TARGET_ARCHITECTURE.md`](docs/architecture/TARGET_ARCHITECTURE.md) · [`docs/architecture/API_CONTRACTS.md`](docs/architecture/API_CONTRACTS.md)
- [`ai-service/README.md`](ai-service/README.md) — contrat et limites du service IA

Écarts à arbitrer par le jury : stack du cahier (Prisma/PostgreSQL/Vertex AI/Cloud Storage/Konnect) non présente, Chroma non installé, proxys Vite contournant la gateway, absence de TLS/HSTS et de migrations versionnées, absence de limitation de débit distribuée. Détails dans [`docs/ARCHITECTURE.md` §7](docs/ARCHITECTURE.md).

## Structure du projet

```text
SkinBeauty/
├── docker-compose.yml               # 12 services + profil ai
├── docker-compose.test-override.yml # variante E2E locale
├── .github/workflows/ci.yml, ci-cd.yml
├── backend/
│   ├── eureka-server/  config-server/  profil-ms/  gateway/
│   ├── routine-ms/                    # NestJS
│   ├── keycloak/SkinBeautyRealm-realm.json
│   └── monitoring/                    # Prometheus + Grafana
├── frontend/                         # React 19 / TanStack Start
├── ai-service/                       # FastAPI (profil ai)
├── docs/                             # architectures, audits, rapports
└── README.md
```

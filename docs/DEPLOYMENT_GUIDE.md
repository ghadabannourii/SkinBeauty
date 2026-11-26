# Guide de déploiement — SkinBeauty / DeepSkyn

> **Date** : 2026-11-19
> Ce guide décrit le démarrage **réellement reproductible** du dépôt tel qu'il se présente aujourd'hui. Il distingue explicitement ce qui fonctionne, ce qui reste une extension optionnelle (service IA) et ce qui doit être renforcé avant une mise en production.

---

## 1. Prérequis

| Outil | Version vérifiée | Remarque |
|---|---|---|
| Docker Engine + Compose Plugin | Docker Compose v2 | `docker compose config` doit passer |
| JDK | Temurin 21 | Les 4 services Java sont testés en local avec JDK 21 |
| Maven | 3.9+ | `mvn test -B -q` |
| Node.js | 20 (CI) / 24 (local) | `npm ci` avec lockfiles présents |
| Python | 3.11 (CI cible) | Service `ai-service/` (extension) |

**Conflit de port connu** : MySQL est exposé sur l'hôte au port **3308** (et non 3306) pour éviter XAMPP/WAMP. Arrêter tout MySQL local sur 3308 avant de démarrer la pile. Le port **3000** (Grafana) peut aussi être occupé par le frontend en développement (`vite`).

---

## 2. Topologie et ports (inchangés)

| Service | Conteneur | Port hôte | Port interne | Rôle |
|---|---|---|---|---|
| `mysql` | skinbeauty-mysql | 3308 | 3306 | `profil_db` (JPA) |
| `mongo` | skinbeauty-mongo | 27017 | 27017 | `routine-db` (Mongoose) |
| `rabbitmq` | skinbeauty-rabbitmq | 5672, 15672 | 5672, 15672 | AMQP + UI |
| `keycloak` | skinbeauty-keycloak | 8099 | 8099 | Realm `SkinBeautyRealm` |
| `eureka-server` | skinbeauty-eureka | 8761 | 8761 | Registre |
| `config-server` | skinbeauty-config | 8888 | 8888 | Config native `classpath:/config` |
| `profil-ms` | skinbeauty-profil | 8081 | 8081 | Identité, profils, analyses, alertes |
| `routine-ms` | skinbeauty-routine | 3001 | 3001 | Routines, historique, suivi, moteur de règles |
| `gateway` | skinbeauty-gateway | 9999 | 9999 | Point d'entrée JWT (prédicat `/api/v1/**`) |
| `prometheus` | skinbeauty-prometheus | 9090 | 9090 | Métriques |
| `grafana` | skinbeauty-grafana | 3000 | 3000 | Tableaux de bord |
| `frontend` | skinbeauty-frontend | 8083 | 3000 | Build SSR TanStack Start servi par `vite preview` |
| `ollama` *(profil `ai`)* | skinbeauty-ollama | 11434 | 11434 | Modèles locaux `llama3.1:8b` + `nomic-embed-text` |
| `ai-service` *(profil `ai`)* | skinbeauty-ai | 8000 | 8000 | FastAPI : chat RAG, outils, conversations, vision |

Volumes persistants : `mysql_data`, `mongo_data`, `prometheus_data`, `grafana_data`.

---

## 3. Démarrage local (stack historique, 12 conteneurs)

```bash
# 1. Valider la configuration avant toute chose
docker compose -f docker-compose.yml config --quiet

# 2. Construire et démarrer
docker compose -f docker-compose.yml up --build -d

# 3. Suivre l'ordre de disponibilité (healthchecks)
docker compose -f docker-compose.yml ps
```

Démarrage attendu : MySQL, MongoDB, RabbitMQ et Keycloak d'abord ; Eureka puis Config Server ; ensuite `profil-ms`, `routine-ms` et la gateway ; enfin monitoring et frontend. Les `depends_on` avec `condition: service_healthy` garantissent cet ordre.

### Comptes de démonstration (realm importé automatiquement)

| Utilisateur | Mot de passe | Email | Rôle |
|---|---|---|---|
| `alice` | `alice123` | `alice@skinbeauty.tn` | user |
| `youssef` | `youssef123` | `youssef@skinbeauty.tn` | user |
| `admin` | `admin123` | `admin@skinbeauty.tn` | admin |

> Ces emails correspondent exactement à ceux des seeders `profil-ms` : la liaison JIT du `sub` Keycloak peut donc s'effectuer sans créer de profil fictif.

### URLs utiles

- Application : `http://localhost:8083`
- Connexion : `http://localhost:8083/auth`
- Gateway : `http://localhost:9999`
- Swagger routine-ms : `http://localhost:3001/api-docs`
- Eureka : `http://localhost:8761`
- Keycloak : `http://localhost:8099`
- RabbitMQ UI : `http://localhost:15672` (`guest`/`guest`)
- Prometheus : `http://localhost:9090`
- Grafana : `http://localhost:3000` (`admin`/`admin`)
- AI (profil `ai`) : `http://localhost:8000/api/v1/ai/health`, `http://localhost:8000/docs`

---

## 4. Variables d'environnement importantes

Le fichier `docker-compose.yml` fournit déjà les valeurs de démonstration. En production, **toutes** doivent être surchargées :

| Variable | Service | Rôle |
|---|---|---|
| `SPRING_DATASOURCE_URL` / `_USERNAME` / `_PASSWORD` | profil-ms | MySQL |
| `SPRING_RABBITMQ_HOST` / `_USERNAME` / `_PASSWORD` | profil-ms | Broker |
| `SPRING_SECURITY_OAUTH2_RESOURCESERVER_JWT_ISSUER_URI` | gateway, profil-ms | Validation JWT (issuer Keycloak) |
| `SPRING_SECURITY_OAUTH2_RESOURCESERVER_JWT_JWK_SET_URI` | gateway, profil-ms | Clés publiques |
| `MONGO_URI` | routine-ms | MongoDB |
| `RABBITMQ_URI` | routine-ms | Broker |
| `PROFIL_MS_URL` | routine-ms | Résolution d'identité (`http://profil-ms:8081`) |
| `EUREKA_HOST` / `EUREKA_PORT` / `SERVICE_HOST` / `SERVICE_IP` | routine-ms | Enregistrement Eureka (correctif préservé) |
| `PROFIL_API_TARGET` / `ROUTINE_API_TARGET` / `KEYCLOAK_TARGET` | frontend | Cibles du proxy Vite en conteneur |
| `VITE_KEYCLOAK_URL` / `VITE_KEYCLOAK_REALM` / `VITE_KEYCLOAK_CLIENT_ID` | frontend | Client public Keycloak |

> **Attention** : en développement, `frontend/vite.config.ts` proxifie `/api` directement vers `profil-ms` et conserve des proxies directs. La gateway n'est donc pas sur le chemin en dev. Ce point est documenté comme risque SEC-04 dans `docs/SECURITY_REPORT.md`.

---

## 5. Vérification post-démarrage

```bash
# Santé des conteneurs
docker compose -f docker-compose.yml ps

# Endpoints publics / sécurisés
curl -f http://localhost:3001/health                      # 200 (public)
curl -i http://localhost:3001/routines/user/1             # 401 sans Bearer
curl -f http://localhost:9999/actuator/health             # gateway

# Identité (Bearer requis)
curl -H "Authorization: Bearer <ACCESS_TOKEN>" \
     http://localhost:8081/api/v1/me/profile

# Alertes paginées
curl -H "Authorization: Bearer <ACCESS_TOKEN>" \
     'http://localhost:8081/api/v1/alertes?page=0&size=20'

# Historique / suivi routine
curl -H "Authorization: Bearer <ACCESS_TOKEN>" \
     'http://localhost:3001/routines/user/<PROFILE_ID>/history?page=1&limit=20'
```

Attendus : 401 sans token, 403 avec le token d'un autre utilisateur, 200 pour le propriétaire. Ces codes sont couverts par les tests HTTP (`ownership.integration.spec.ts`).

---

## 6. Tests avant déploiement

```bash
# Java (4 services)
for s in eureka-server config-server profil-ms gateway; do
  (cd backend/$s && mvn -B test)
done

# NestJS
(cd backend/routine-ms && npm ci && npm run build && npm run lint && npm test)

# Frontend
(cd frontend && npm ci && npx tsc --noEmit -p tsconfig.json && npm run lint && npm run test:coverage && npm run build)

# IA (extension)
(cd ai-service && python -m pytest -q)

# CI complète (tous jobs indépendants)
# .github/workflows/ci.yml — jobs : frontend, java, nestjs, ai, docker, security
```

---

## 7. Extension IA (FastAPI / Ollama / ChromaDB)

> **État courant (novembre 2026)** : la pile par défaut compte désormais **15 services** (Redis, MinIO et le BFF s'ajoutent aux 12 historiques) et **17 avec `--profile ai`**. Les secrets sont lus depuis `.env` via `--env-file` ; les commandes ci-dessous sont mises à jour en conséquence. Le paragraphe « Vérifications effectuées » plus bas reste un jalon historique de la phase 10.

Le service `ai-service/` est autonome et raccordé au `docker-compose.yml` via un profil optionnel.

```bash
# Valider (15 services par défaut, 17 avec le profil ai)
docker compose --env-file .env.example -f docker-compose.yml config --quiet
docker compose --env-file .env.example -f docker-compose.yml --profile ai config --services   # 17 services

# Démarrer l'assistant (Ollama + FastAPI)
docker compose --env-file .env -f docker-compose.yml --profile ai up --build
```

Le profil `ai` ajoute deux conteneurs : `ollama` (port hôte **11434**, volume `ollama_data`) et `ai-service` (port hôte **8000**, volumes `ai_data` pour les conversations et `chroma_data` réservé au RAG, healthcheck sur `/api/v1/ai/health`). **Écart documenté** : le cahier prévoyait 3 services ; `chromadb` reste une dépendance optionnelle non installée, donc le vector store est en mémoire (`CHROMA_ENABLED=false`). Le volume `chroma_data` ne devient utile qu'après ajout réel de `chromadb` et recalibrage RAG.

Variables injectées par le profil : `OLLAMA_BASE_URL=http://ollama:11434`, `CHROMA_ENABLED=false`, `CHROMA_PERSIST_DIR=/data/chroma`, `AI_CONVERSATIONS_DB=/data/ai/conversations.sqlite3`, `AI_JWT_ALGORITHM=RS256`, `AI_JWT_ISSUER`/`AI_JWKS_URL` pointant vers Keycloak. Le mode dégradé (Ollama indisponible) est supporté : `/health` indique `DEGRADED` et `/chat` renvoie 503 **sans texte inventé**.

**Vérifications effectuées** : `docker compose config --quiet` ✅, `--profile ai config --services` ✅, `docker build -t skinbeauty/ai-service:verify ./ai-service` ✅, `python -m pytest -q` → 164 tests ✅. Depuis la phase 10, le conteneur `ai-service` a **effectivement démarré** (`healthy`) après correction des droits `/data`, et la persistance a été relue après redémarrage via la Gateway. La phase 11 ajoute l'UX vision `QUALITY_ONLY` avec question non interprétée, couverte par les tests. **Non fait** : téléchargement des modèles (`llama3.1:8b`, `nomic-embed-text`), appel LLM/Chroma effectif, appel Groq. Voir `ai-service/README.md` et `docs/implementation/PHASE_11_REPORT.md` pour les limites détaillées.

---

## 8. Mise en production — checklist de durcissement

- [x] Authorization Code + PKCE en place ; BFF livré avec cookie `HttpOnly; SameSite=Strict` (`Secure` en production), à activer par `VITE_BFF_URL=/bff`. Reste à valider avec un realm Keycloak réel et à migrer le store vers Redis (SEC-01).
- [x] Secrets externalisés vers `.env` (gitignoré, valeurs fictives dans `.env.example`) ; fournir les valeurs réelles depuis Vault/SOPS/Secret Manager avant production (SEC-02).
- [x] Tout le trafic applicatif passe par la Gateway en développement (`/realms` et `/bff` restent des exceptions documentées) (SEC-04).
- [ ] Activer TLS de bout en bout et HSTS.
- [ ] Chiffrer les volumes `mysql_data` / `mongo_data` et les images uploadées (SEC-03).
- [ ] Fournir un script de migration `keycloakSubject` (Flyway/Liquibase) avant la mise à jour du schéma JPA.
- [ ] Ajouter un outil de rejeu et une alerte sur la DLQ RabbitMQ (SEC-06).
- [ ] Ajouter un audit immuable des accès d'exception admin (SEC-05).
- [ ] Remplacer `SPRING_JPA_HIBERNATE_DDL_AUTO=update` par des migrations versionnées.
- [ ] Configurer les dashboards Grafana et les alertes Prometheus (actuellement 2 cibles mortes, 0 dashboard).
- [ ] Exécuter le job `security` de la CI et traiter les findings `high`.

---

## 9. Limitations connues

- Aucune image NUnit/Testcontainers/Playwright n'est exécutée : la validation repose sur des tests unitaires et HTTP avec mocks.
- Le frontend est un build **SSR TanStack Start** (`dist/client`, `dist/server`) servi par `vite preview` : il n'y a pas de `index.html` statique à la racine.
- Le dépôt contient des fins de ligne mixtes (LF/CRLF) : `.prettierrc` utilise `endOfLine: "auto"` intentionally.
- Aucune modification d'historique Git n'a été effectuée (pas de force push, rebase ou merge dans `main`) ; les changements sont commités et poussés sur `backend+fastAPI`, conformément aux contraintes Lovable.

# Audit CI/CD — SkinBeauty

> **Audit réalisé le 2026-11-19 dans le cadre de la mission de transformation Full Stack/IA**
>
> Périmètre : `.github/workflows/ci-cd.yml` (183 lignes), état réel des tests et couverture dans les 5 microservices, Dockerfiles associés et secrets attendus.
> Source de vérité : `AGENT_HANDOFF.md` (§10, §12, §13), recoupée avec `GUIDE_PROJET.md`, `.github/workflows/ci-cd.yml`, `frontend/package.json`, `backend/routine-ms/package.json`, `frontend/Dockerfile` et les 4 fichiers `src/test/**/*Tests.java`. **Le code fait foi.**

---

## 1. Verdict

**La pipeline existe mais n'est pas fiable et ne protège rien.** Sur 4 jobs, un est structurellement cassé (`build-nestjs` : `npm ci` sur un lockfile inexistant), deux tolèrent l'échec (`continue-on-error: true` sur les tests Java, le build frontend et le lint NestJS), et le job de publication ne dépend pas du frontend. Les seuls tests exécutés sont 4 méthodes `contextLoads()` vides ; il n'existe **aucun test frontend, aucun test NestJS et aucune mesure de couverture**. En l'état, un commit peut casser le build frontend ou faire échouer tous les tests Java sans que le pipeline ne devienne rouge — et le job `docker-push` n'atteindra jamais `main` car il dépend du job `build-nestjs` défaillant.

---

## 2. Déclencheurs et contexte (`ci-cd.yml` l.14-22)

| Ligne | Élément | Observation |
|---|---|---|
| l.14-18 | `on.push.branches: ["main", "develop"]` | Push sur 2 branches. |
| l.17-18 | `on.pull_request.branches: ["main"]` | PR vers `main` **uniquement** (pas de PR vers `develop`). |
| — | `workflow_dispatch`, `concurrency`, `timeout-minutes`, `permissions` | **Absents** : pas de relance manuelle, pas d'annulation des runs redondants, pas de limite de temps, pas de durcissement du `GITHUB_TOKEN`. |
| l.20-21 | `env.DOCKER_REGISTRY: docker.io` | **Défini mais jamais utilisé** dans les étapes (les tags ne le référencent pas). |
| l.22 | `env.DOCKER_IMAGE_PREFIX: ${{ secrets.DOCKER_USERNAME }}/skinbeauty` | Dépend d'un secret ; si le secret est vide, les tags deviennent `/skinbeauty-…-latest` (invalides). Aucune garde. |

**Secrets attendus (exhaustif)** : `DOCKER_USERNAME` (l.22, l.134), `DOCKER_PASSWORD` (l.135). Aucun autre secret n'est référencé. Aucun secret n'est documenté dans le dépôt au-delà de cette référence, et aucun contrôle de présence n'est fait avant le login.

---

## 3. Analyse job par job

### 3.1 `build-java` — « Build Java Microservices » (l.29-55)

| Élément | Valeur relevée |
|---|---|
| `runs-on` | `ubuntu-latest` (l.31) |
| `strategy.matrix.service` | `[eureka-server, config-server, profil-ms, gateway]` (l.35) — **4 services Java** |
| `fail-fast` | non défini → valeur par défaut `true` |
| Checkout | `actions/checkout@v4` (l.39) |
| JDK | `actions/setup-java@v4`, `java-version: '17'`, `distribution: 'temurin'`, `cache: maven` (l.41-46) |
| Build | `mvn clean package -DskipTests -B` dans `backend/${{ matrix.service }}` (l.48-50) |
| Tests | `mvn test -B` (l.52-54) |
| **`continue-on-error`** | **`true` sur les tests (l.55)** |

Anomalies :
1. Les tests Java sont **non bloquants** : un échec de `mvn test` est vert. C'est exactement l'inverse d'un filet de sécurité.
2. Double compilation à chaque run (`package -DskipTests` puis `test`) : temps perdu, et les deux étapes peuvent diverger si le POM change entre temps.
3. `mvn test` n'inclut pas de phase de vérification de couverture ni de quality gate.
4. `routine-ms` est un service NestJS, correctement absent de cette matrix ; mais aucun job ne couvre encore le futur `ai-service`.
5. Aucun upload d'artefact JAR : les binaries construits ne sont pas conservés pour les jobs suivants (le `docker-push` les reconstruit dans les contextes Docker).

### 3.2 `build-nestjs` — « Build NestJS routine-ms » (l.60-86) — **JOB CASSÉ**

| Ligne | Étape | Problème |
|---|---|---|
| l.68-73 | `actions/setup-node@v4`, Node `20`, `cache: 'npm'`, `cache-dependency-path: backend/routine-ms/package-lock.json` | **Ce fichier n'existe pas** (vérifié : aucun `backend/routine-ms/package-lock.json` dans le dépôt). `setup-node` échoue sur la résolution du chemin de cache avant même l'installation. |
| l.75-77 | `npm ci` dans `backend/routine-ms` | `npm ci` **exige** un lockfile : même en neutralisant l'étape de cache, cette commande échoue avec `ENOENT: package-lock.json`. |
| l.79-81 | `npm run build` | Non atteint dans l'état actuel. Le script existe (`nest build`, `backend/routine-ms/package.json` l.9). |
| l.83-86 | `npm run lint` avec **`continue-on-error: true`** | Doublement inutile : le script `lint` du `package.json` l.15 contient `--fix` (`eslint "{src,apps,libs,test}/**/*.ts" --fix`) → il **modifie les sources** dans le runner et masque la plupart des erreurs de style. |
| — | Tests | **Aucune étape `npm test`** : le script `test` n'existe pas dans `backend/routine-ms/package.json` l.8-16 (seuls `build`, `format`, `start*`, `lint`). `@nestjs/testing` est bien en devDependency (l.36) mais inutilisé. |

Contexte : le `Dockerfile` de `routine-ms` contourne le problème avec `npm install --legacy-peer-deps` (cf. `AGENT_HANDOFF.md` §4.5), ce qui rend l'image non reproductible. Le correctif est de **générer et committer `backend/routine-ms/package-lock.json`**, puis d'utiliser `npm ci` partout (CI + Dockerfile).

**Impact en cascade** : `docker-push` a `needs: [build-java, build-nestjs]` (l.124). Tant que `build-nestjs` échoue, **aucune image n'est jamais poussée sur `main`**.

### 3.3 `build-frontend` — « Build Frontend » (l.91-116)

| Ligne | Étape | Observation |
|---|---|---|
| l.99-104 | Node `20`, `cache: 'npm'`, `cache-dependency-path: frontend/package-lock.json` | Ce lockfile **existe** → cache OK. Mais `frontend/bun.lock` existe aussi : **double lockfile non arbitré** (`AGENT_HANDOFF.md` §13 P2-18). |
| l.106-108 | `npm ci` dans `frontend` | Reproductible **dans la CI** ; en revanche `frontend/Dockerfile` l.5 utilise `npm install` → incohérence CI vs image. |
| l.110-116 | `npm run build` avec `VITE_PROFIL_API_URL=http://localhost:8081`, `VITE_ROUTINE_API_URL=http://localhost:3001` (l.113-115) | Variables injectées **au build** ; or `src/lib/api.ts` l.15-16 utilise `?? ""` et `.env.local` est vide → en runtime classique le front utilise des chemins relatifs. Ce build CI produit donc un artefact au comportement différent de l'image Docker. `VITE_KEYCLOAK_URL` n'est pas fourni. |
| l.116 | **`continue-on-error: true`** | **Un build frontend cassé ne fait pas échouer le pipeline.** |
| — | Lint / tests | Aucune étape `npm run lint` (pourtant définie dans `frontend/package.json` l.11) et aucun test (aucun runner installé, aucun script `test`). |
| — | Artefact | Aucun `upload-artifact` du `dist/` SSR. |

### 3.4 `docker-push` — « Docker Build & Push » (l.121-183)

| Élément | Valeur relevée |
|---|---|
| `needs` | `[build-java, build-nestjs]` (l.124) — **`build-frontend` absent** |
| Condition | `github.ref == 'refs/heads/main' && github.event_name == 'push'` (l.125) — uniquement les pushes sur `main` ; rien sur `develop` ni sur PR |
| Login | `docker/login-action@v3` avec `secrets.DOCKER_USERNAME` / `secrets.DOCKER_PASSWORD` (l.131-135) |
| Buildx | `docker/setup-buildx-action@v3` (l.137-138) |
| Images poussées | **5** : `-eureka-server` (l.140-147), `-config-server` (l.149-156), `-profil-ms` (l.158-165), `-routine-ms` (l.167-174), `-gateway` (l.176-183) |
| Tags | `${{ env.DOCKER_IMAGE_PREFIX }}-<service>:latest` **uniquement** — aucun tag de SHA, de version ni de date |
| Cache | `cache-from: type=gha` / `cache-to: type=gha,mode=max` sur chaque build (l.146-147, etc.) |
| Frontend | **Aucune étape de build/push de l'image frontend**, alors que `frontend/Dockerfile` existe (23 l.) et que le compose racine contient le service `skinbeauty-frontend` |
| Autres services du compose | Keycloak, MySQL, MongoDB, RabbitMQ, Prometheus, Grafana = images tierces, non poussées (normal) |

Autres risques factuels :
- Le `frontend/Dockerfile` et le `frontend/.dockerignore` sont **non versionnés** (`AGENT_HANDOFF.md` §12.2) : même en ajoutant une étape `build-push` avec `context: ./frontend`, un checkout propre ne contient pas le Dockerfile.
- Aucune analyse de vulnérabilités (Trivy/Grype), aucune signature (cosign), aucun test de smoke sur les images.
- Aucun `platforms:` explicite, aucun `labels:`, aucun `provenance:`/`sbom:`.
- Les actions sont référencées par tags flottants (`@v4`, `@v3`, `@v5`) et non épinglées par SHA.

---

## 4. État réel des tests

### 4.1 Tests existants : 4 méthodes vides

| Fichier | Contenu |
|---|---|
| `backend/gateway/src/test/java/tn/esprit/microservice/gateway/GatewayApplicationTests.java` (l.9-10) | `@Test void contextLoads() {}` |
| `backend/eureka-server/src/test/java/tn/esprit/microservice/eurekaserver/EurekaServerApplicationTests.java` (l.9-10) | `@Test void contextLoads() {}` |
| `backend/config-server/src/test/java/tn/esprit/microservice/configserver/ConfigServerApplicationTests.java` (l.9-10) | `@Test void contextLoads() {}` |
| `backend/profil-ms/src/test/java/tn/esprit/microservice/profilms/ProfilMsApplicationTests.java` (l.9-10) | `@Test void contextLoads() {}` |

Ces tests vérifient uniquement que le contexte Spring démarre — et leur échec est **toléré** par `ci-cd.yml` l.55. Aucune assertion métier : ni règles AM/PM, ni détection de conflits, ni contrats Feign/RabbitMQ, ni matrice de rôles de la Gateway, ni seed de données.

### 4.2 Tests absents

| Cible | État | Preuve |
|---|---|---|
| `profil-ms` (Java) | **BROKEN** | Uniquement `contextLoads()` vide. |
| `gateway`, `eureka-server`, `config-server` (Java) | **BROKEN** | Idem. |
| `routine-ms` (NestJS) | **MISSING** | Aucun fichier de test, aucun script `test` dans `backend/routine-ms/package.json` l.8-16 ; `@nestjs/testing` (l.36) inutilisé. Moteur de règles (`recommendation.service.ts`, `conflict-detector.service.ts`) et consumers RabbitMQ non couverts. |
| Frontend | **MISSING** | Aucun `*.test.*` / `*.spec.*`, aucun script `test`, aucune dépendance Vitest/Jest/Testing Library/Playwright dans `frontend/package.json` l.6-90. |
| Intégration / E2E | **MISSING** | Aucun test de la séquence « analyse → routine → alerte », aucun test de la matrice de rôles, aucun test Docker Compose. |
| Contrats d'API | **MISSING** | Aucun test de non-régression sur les 16 endpoints `profil-ms` / 8 endpoints `routine-ms`. |

### 4.3 Couverture

**Absente à tous les niveaux** : le workflow ne configure aucun outil (ni JaCoCo pour Maven, ni c8/Istanbul pour Node, ni couverture V8/Vitest pour le frontend), n'exécute aucune phase `verify` avec rapport, n'uploade aucun artefact lcov/XML et ne publie rien vers Codecov/Sonar/Qodana. Aucun seuil minimal n'est défini. La « couverture » affichée par un éventuel badge n'existe pas dans ce dépôt.

---

## 5. Images Docker : état des lieux

| Image | Dockerfile | Construite en CI | Poussée | Reproductible |
|---|---|---|---|---|
| `…-eureka-server:latest` | `backend/eureka-server/Dockerfile` | oui (`ci-cd.yml` l.140-147) | oui (main push) | dépend du build Maven |
| `…-config-server:latest` | `backend/config-server/Dockerfile` | oui (l.149-156) | oui | idem |
| `…-profil-ms:latest` | `backend/profil-ms/Dockerfile` | oui (l.158-165) | oui | idem |
| `…-routine-ms:latest` | `backend/routine-ms/Dockerfile` | oui (l.167-174) | **non dans la pratique** (job amont cassé) | **non** : `npm install --legacy-peer-deps`, pas de lockfile |
| `…-gateway:latest` | `backend/gateway/Dockerfile` | oui (l.176-183) | oui | dépend du build Maven |
| **frontend** | `frontend/Dockerfile` (non versionné) | **non** | **non** | **non** : `npm install` l.5 + double lockfile |
| keycloak / mysql / mongo / rabbitmq / prometheus / grafana | images tierces du compose | n/a | n/a | hors périmètre |

Le compose racine (12 services, non versionné selon `AGENT_HANDOFF.md` §12.2) attend donc une image frontend que la CI ne produit jamais. Il n'existe pas non plus de tag immuable permettant de déployer une version identifiée : seul `:latest` est poussé.

---

## 6. Tableau de statuts

| # | Élément | Statut | Justification |
|---|---|---|---|
| 1 | Workflow GitHub Actions présent | **DONE** | `.github/workflows/ci-cd.yml` (183 l.), 4 jobs déclarés. |
| 2 | Déclencheurs push `main`/`develop` + PR `main` | **DONE** | l.14-18. |
| 3 | Matrix Java 4 services + JDK 17 + cache Maven | **DONE** | l.33-46. |
| 4 | Build Java `mvn clean package` | **DONE** | l.48-50 (hors tests). |
| 5 | Tests Java exécutés | **BROKEN** | `mvn test` l.54 avec `continue-on-error: true` l.55, et 4 tests vides. |
| 6 | Job `build-nestjs` | **BROKEN** | `cache-dependency-path` l.73 + `npm ci` l.77 sur `backend/routine-ms/package-lock.json` inexistant. |
| 7 | Lint NestJS | **BROKEN** | l.85 `continue-on-error` + script `--fix` (`package.json` l.15). |
| 8 | Build frontend | **BROKEN** | `npm ci` OK (l.108) mais `npm run build` en `continue-on-error: true` (l.116). |
| 9 | Lint frontend en CI | **MISSING** | Script `lint` défini (`frontend/package.json` l.11) mais jamais appelé. |
| 10 | Tests frontend / NestJS | **MISSING** | Aucun runner, aucun script `test`, aucun fichier de test. |
| 11 | Couverture de code | **MISSING** | Aucun outil, aucun rapport, aucun seuil. |
| 12 | `docker-push` sur `main` | **BROKEN** | `needs: [build-java, build-nestjs]` (l.124) alors que `build-nestjs` casse en permanence. |
| 13 | Image frontend publiée | **MISSING** | Aucune étape dans l.121-183 ; Dockerfile non versionné. |
| 14 | Secrets Docker Hub | **PARTIAL** | `DOCKER_USERNAME` / `DOCKER_PASSWORD` référencés (l.22/134/135), non documentés ni validés. |
| 15 | Tags d'images | **PARTIAL** | `:latest` uniquement (l.145, 154, 163, 172, 181) : pas de traçabilité SHA/version. |
| 16 | Cache Docker Buildx | **DONE** | `type=gha` / `mode=max` sur les 5 builds. |
| 17 | Sécurité supply chain (scan/signature/épinglage) | **MISSING** | Aucune étape dédiée ; actions en tags flottants. |
| 18 | `ci.yml` cible de la mission (6 jobs indépendants, zéro `continue-on-error`) | **PROPOSED** | Voir §7. |
| 19 | Job `ai-service` | **PROPOSED** | Le moteur IA est aujourd'hui intégré à `routine-ms` (`AGENT_HANDOFF.md` §7) : **aucun service `backend/ai-service/` n'existe**. Le job ne peut être activé qu'après extraction réelle du service. |

Légende : **DONE** = vérifié dans le fichier ; **PARTIAL** = présent mais incomplet ; **BROKEN** = présent mais inopérant ou neutralisé ; **MISSING** = absent ; **PROPOSED** = cible de la mission, non implémentée.

---

## 7. Proposition : futur `.github/workflows/ci.yml` conforme à la mission

Objectifs : **jobs indépendants** `frontend`, `profil-ms`, `routine-ms`, `ai-service`, `docker`, `security` ; **aucun `continue-on-error`** ; tests et couverture bloquants ; publication conditionnée au succès de tous les builds.

```yaml
name: SkinBeauty CI

on:
  push:
    branches: [main, develop]
  pull_request:
    branches: [main, develop]
  workflow_dispatch:

concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: true

permissions:
  contents: read

env:
  DOCKER_REGISTRY: docker.io
  DOCKER_IMAGE_PREFIX: ${{ secrets.DOCKER_USERNAME }}/skinbeauty

jobs:
  # 1) FRONTEND — indépendant
  frontend:
    name: Frontend (lint, test, build SSR)
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
          cache: npm
          cache-dependency-path: frontend/package-lock.json   # lockfile unique à figer
      - run: npm ci
        working-directory: frontend
      - run: npm run lint          # supprimer le continue-on-error actuel
        working-directory: frontend
      - run: npm test -- --coverage  # script + runner à ajouter (Vitest)
        working-directory: frontend
      - run: npm run build
        working-directory: frontend
      - uses: actions/upload-artifact@v4
        with:
          name: frontend-dist
          path: frontend/dist

  # 2) PROFIL-MS — indépendant (inclut eureka/config/gateway dans la matrix)
  profil-ms:
    name: Java services (tests + couverture)
    runs-on: ubuntu-latest
    timeout-minutes: 20
    strategy:
      fail-fast: false
      matrix:
        service: [eureka-server, config-server, profil-ms, gateway]
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-java@v4
        with:
          java-version: '17'
          distribution: temurin
          cache: maven
      - run: mvn -B verify        # tests inclus, JaCoCo à activer dans les POM
        working-directory: backend/${{ matrix.service }}
      - uses: actions/upload-artifact@v4
        with:
          name: coverage-${{ matrix.service }}
          path: backend/${{ matrix.service }}/target/site/jacoco

  # 3) ROUTINE-MS — indépendant
  routine-ms:
    name: routine-ms (lockfile, lint, test, build)
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: '20'
          cache: npm
          cache-dependency-path: backend/routine-ms/package-lock.json  # À générer + committer
      - run: npm ci
        working-directory: backend/routine-ms
      - run: npm run lint          # retirer "--fix" du script lint
        working-directory: backend/routine-ms
      - run: npm test -- --coverage # script Jest + coverage à ajouter
        working-directory: backend/routine-ms
      - run: npm run build
        working-directory: backend/routine-ms

  # 4) AI-SERVICE — PROPOSED : à activer dès que backend/ai-service/ existe.
  # Aujourd'hui le moteur de règles vit dans routine-ms (src/ai-engine/).
  # ai-service:
  #   name: ai-service (tests + build)
  #   runs-on: ubuntu-latest
  #   steps:
  #     - uses: actions/checkout@v4
  #     - uses: actions/setup-node@v4
  #       with: { node-version: '20', cache: npm,
  #               cache-dependency-path: backend/ai-service/package-lock.json }
  #     - run: npm ci
  #       working-directory: backend/ai-service
  #     - run: npm test -- --coverage
  #       working-directory: backend/ai-service
  #     - run: npm run build
  #       working-directory: backend/ai-service

  # 5) DOCKER — dépend de TOUS les builds (aucun continue-on-error en amont)
  docker:
    name: Build & push images
    runs-on: ubuntu-latest
    timeout-minutes: 30
    needs: [frontend, profil-ms, routine-ms]   # ajouter ai-service quand il existera
    if: github.event_name == 'push' && github.ref == 'refs/heads/main'
    steps:
      - uses: actions/checkout@v4
      - uses: docker/login-action@v3
        with:
          username: ${{ secrets.DOCKER_USERNAME }}
          password: ${{ secrets.DOCKER_PASSWORD }}
      - uses: docker/setup-buildx-action@v3
      - name: Build & push the 6 application images
        run: |
          set -euo pipefail
          TAG="${{ github.sha }}"
          for ctx in frontend backend/eureka-server backend/config-server \
                     backend/profil-ms backend/routine-ms backend/gateway; do
            name=$(basename "$ctx")
            docker buildx build --push \
              --cache-from=type=gha --cache-to=type=gha,mode=max \
              -t "${DOCKER_IMAGE_PREFIX}-${name}:${TAG}" \
              -t "${DOCKER_IMAGE_PREFIX}-${name}:latest" "$ctx"
          done
        env:
          DOCKER_IMAGE_PREFIX: ${{ env.DOCKER_IMAGE_PREFIX }}

  # 6) SECURITY — indépendant, bloquant
  security:
    name: Security (SCA, secrets, images)
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v4
      - name: Scan secrets (gitleaks)
        uses: gitleaks/gitleaks-action@v2
      - name: Scan dependencies (Trivy fs)
        uses: aquasecurity/trivy-action@master
        with:
          scan-type: fs
          scan-ref: .
          severity: HIGH,CRITICAL
          exit-code: '1'   # aucune tolérance d'échec
```

Points d'attention sur cette proposition (à valider avec le porteur de mission) :
- Le job `profil-ms` porte la matrix des 3 autres services Java (`eureka-server`, `config-server`, `gateway`) pour ne pas réintroduire la régression actuelle ; si la mission exige strictement 6 jobs, il faut alors ajouter ces 3 services à la matrix du job `docker` **avec** leurs tests Maven.
- Le job `ai-service` est volontairement commenté : l'activer aujourd'hui ferait échouer la CI sur un `working-directory` inexistant. Il devient actif dès l'extraction du moteur de règles de `backend/routine-ms/src/ai-engine/` vers un service dédié.
- Le job `security` introduit de nouvelles actions (gitleaks, Trivy) : à épingler par SHA avant adoption.
- Aucun `continue-on-error` n'apparaît dans ce fichier : un test, un lint ou un scan qui échoue bloque le merge et empêche la publication d'images.

---

## 8. Plan de correction priorisé

| Priorité | Action | Fichier(s) / ligne(s) |
|---|---|---|
| **P0-1** | Générer et committer `backend/routine-ms/package-lock.json` ; utiliser `npm ci` dans le Dockerfile de `routine-ms` au lieu de `npm install --legacy-peer-deps`. | `backend/routine-ms/` (lockfile à créer), `backend/routine-ms/Dockerfile` |
| **P0-2** | Supprimer **tous** les `continue-on-error: true` : tests Java (l.55), lint NestJS (l.86), build frontend (l.116). | `.github/workflows/ci-cd.yml` |
| **P0-3** | Réparer le chaînage : faire dépendre `docker-push` de `build-frontend` également, ou remplacer le workflow par la proposition §7. | `.github/workflows/ci-cd.yml` l.124 |
| **P0-4** | Retirer `--fix` du script `lint` de `routine-ms` pour que le lint soit vérifiant, non modifiant. | `backend/routine-ms/package.json` l.15 |
| **P0-5** | Versionner `frontend/Dockerfile` et `frontend/.dockerignore`, choisir un lockfile unique (`package-lock.json` **ou** `bun.lock`), remplacer `npm install` par `npm ci`. | `frontend/Dockerfile` l.4-5, `frontend/package-lock.json`, `frontend/bun.lock` |
| **P1-1** | Ajouter de vrais tests Java (Gateway `SecurityConfig` / `KeycloakRoleConverter`, Feign, listeners RabbitMQ, moteur de règles via Feign stub) et activer JaCoCo avec un seuil minimal. | `backend/*/src/test/`, POM Maven, `ci.yml` job `profil-ms` |
| **P1-2** | Créer un runner de test NestJS (`jest`, `@nestjs/testing` déjà présent) et couvrir `recommendation.service.ts`, `conflict-detector.service.ts`, `routines.service.ts`, les 2 consumers et le producer. | `backend/routine-ms/package.json` l.8-16, `src/**/*.spec.ts` |
| **P1-3** | Ajouter Vitest + tests du frontend : `apiFetch` (cas 204, erreurs, JWT), `keycloak.ts`, `use-auth.ts`, rendu de `routine.tsx` (HTML valide, modale). | `frontend/package.json` l.6-13, `frontend/src/**/*.test.*` |
| **P1-4** | Ajouter un test de smoke Docker Compose (séquence analyse → routine → alerte) et un job `security` (scan de secrets + dépendances + images). | nouveau `ci.yml`, `docker-compose.yml` racine |
| **P2-1** | Tagger les images avec le SHA du commit en plus de `:latest` ; ajouter `permissions:`, `concurrency:`, `timeout-minutes:`, épingler les actions par SHA. | `.github/workflows/ci-cd.yml` l.20-22, l.140-183 |
| **P2-2** | Étendre les déclencheurs aux PR vers `develop`, ajouter `workflow_dispatch`, publier des images sur `develop` avec un tag dédié. | `.github/workflows/ci-cd.yml` l.14-18, l.125 |
| **P2-3** | Remplacer `mvn clean package -DskipTests` + `mvn test` par un unique `mvn -B verify` (une seule compilation, couverture incluse). | `.github/workflows/ci-cd.yml` l.48-55 |
| **P2-4** | Documenter les secrets `DOCKER_USERNAME` / `DOCKER_PASSWORD` et ajouter une étape de validation explicite avant le login. | `.github/workflows/ci-cd.yml` l.131-135, documentation projet |

---

## 9. Conclusion

Le workflow actuel donne une **illusion de CI** : 4 jobs dont un structurellement rouge, trois mécanismes de tolérance d'erreur (`continue-on-error`), 4 tests vides, zéro couverture et aucune image frontend publiée. La mission de transformation Full Stack/IA impose de repartir d'un `ci.yml` à six jobs indépendants, sans tolérance d'échec, avec des tests et une couverture réellement bloquants, un lockfile figé par service, une image frontend construite et poussée, et un job de sécurité. Tant que `backend/routine-ms/package-lock.json` n'existe pas, **aucune publication d'image ne peut avoir lieu** : c'est le correctif P0-1.

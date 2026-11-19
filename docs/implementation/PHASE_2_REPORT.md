# Rapport de phase 2 — Backend métier, identité `sub` et sécurité

> **Date** : 2026-11-19 · **Portée** : phase 2 de `docs/implementation/IMPLEMENTATION_ROADMAP.md`
> **Règle appliquée** : aucun statut `DONE` sans preuve (code + tests exécutés). Aucune commande destructive (`git reset --hard`, `git clean`, `git checkout .`). Aucun lockfile supprimé. `frontend/src/routeTree.gen.ts` intact. Aucun commit/push effectué.

---

## 1. Fichiers créés

### 1.1 `profil-ms` — identité, sécurité, alertes, RabbitMQ

| Fichier | Raison |
|---|---|
| `backend/profil-ms/src/main/java/.../config/SecurityConfig.java` | Resource server OAuth2/JWT (validation locale du JWT Keycloak), CORS restreint, `prePostEnabled` |
| `backend/profil-ms/src/main/java/.../config/FeignAuthInterceptor.java` | Propagation du `Bearer` entrant vers `routine-ms` via OpenFeign |
| `backend/profil-ms/src/main/java/.../security/KeycloakRoleConverter.java` | Conversion `realm_access.roles` → `ROLE_*` |
| `backend/profil-ms/src/main/java/.../service/CurrentUserService.java` | **Unique** source d'identité : `sub` → profil lié, ownership, admin non prioritaire |
| `backend/profil-ms/src/main/java/.../controller/MeController.java` | `GET /api/v1/me/profile`, `POST /api/v1/me/profile/link` |
| `backend/profil-ms/src/main/java/.../dto/CreateMeProfileRequestDTO.java` | Liaison JIT explicite (phototype choisi par l'utilisateur) |
| `backend/profil-ms/src/main/java/.../dto/UpdateMeProfileRequestDTO.java` | Mise à jour du profil lié |
| `backend/profil-ms/src/main/java/.../dto/UtilisateurResponseDTO.java` | Réponse publique incluant `admin` issu du JWT vérifié |
| `backend/profil-ms/src/main/java/.../dto/AlertePageResponseDTO.java` | Contrat paginé `/api/v1/alertes` + compteur non lus |
| `backend/profil-ms/src/main/java/.../controller/AlerteV1Controller.java` | Lecture filtrée/paginée, `PATCH .../read`, `PATCH .../read-all` |
| `backend/profil-ms/src/test/java/.../IdentitySecurityTests.java` | 13 tests : `sub`, JIT, IDOR, admin, ownership |
| `backend/profil-ms/src/test/java/.../RabbitMQReliabilityTests.java` | 5 tests : DLQ, envelope, idempotence, retry |
| `backend/profil-ms/src/test/java/.../AlertReadAndPaginationTests.java` | 5 tests : filtres, pagination bornée, marquage lu, ownership |

### 1.2 `routine-ms` — guards, enveloppe d'événement, historique et suivi

| Fichier | Raison |
|---|---|
| `src/auth/current-user.interface.ts`, `current-user.guard.ts`, `current-user.decorator.ts` | Identité propagée depuis `profil-ms`, 401 sans Bearer |
| `src/auth/ownership.guard.ts`, `public.decorator.ts`, `auth.module.ts` | 403 sur `userId` étranger (horizontal + vertical), `/health` public |
| `src/auth/identity.service.ts` | Résolution du token via `GET /api/v1/me/profile` (Feign) |
| `src/auth/guards.spec.ts` (8), `identity.service.spec.ts` (6), `ownership.integration.spec.ts` (14) | Tests unitaires et HTTP (Supertest) 401/403/200 |
| `src/messaging/event-envelope.ts`, `event-envelope.spec.ts` | `eventId` UUID v4, `version`, `occurredAt`, `correlationId` |
| `src/routines/schemas/routine-history.schema.ts` | Snapshots immuables des versions suppléées (index `userId, archivedAt`) |
| `src/routines/schemas/routine-daily-progress.schema.ts` | Suivi journalier, unicité composée `(userId, date, period)` |
| `src/routines/dto/routine-history.dto.ts`, `routine-progress.dto.ts` | Validation pagination, date `YYYY-MM-DD`, période, étapes |
| `src/routines/routine-history.service.spec.ts` (14) | Archivage, `generatedAt` invariant, pagination, upsert, série |

### 1.3 Frontend — garde de route et tests

| Fichier | Raison |
|---|---|
| `frontend/src/components/skin-beauty/RequireAuth.tsx` | Aucune donnée privée rendue avant résolution du `sub` ; loading / login / onboarding |
| `frontend/src/components/skin-beauty/RequireAuth.test.tsx` (4) | Tests RTL des 4 états du garde |
| `frontend/src/hooks/use-auth.test.tsx` (2), `src/lib/api.test.ts` (5) | Identité dérivée du `sub`, gestion 204/erreurs |
| `frontend/vitest.config.ts`, `src/test/setup.ts` | Configuration Vitest/RTL +-jsdom |

---

## 2. Fichiers modifiés

| Fichier | Modification | Raison |
|---|---|---|
| `backend/profil-ms/.../entity/Utilisateur.java` | `keycloakSubject` nullable+unique, index, `lastUpdatedAt` | Migration non destructive ; unicité garantie en base |
| `backend/profil-ms/.../repository/UtilisateurRepository.java` | `findByKeycloakSubject`, `findByEmailIgnoreCase` | JIT sans suppression de données |
| `backend/profil-ms/.../entity/AlerteConflit.java` | `lu`, `eventId` | Suivi de lecture + idempotence |
| `backend/profil-ms/.../repository/AlerteConflitRepository.java` | `search`, `existsByEventId`, `findByIdAndUtilisateurId`, comptages, `markAllAsRead...` | Requêtes scoped par propriétaire |
| `backend/profil-ms/.../service/AlerteService.java` | `findPage`, `markAsRead`, `markAllAsRead`, bornes de page | Pagination honnête, pas d'extract massif |
| `backend/profil-ms/.../messaging/AlerteConflitListener.java` | Envelope, idempotence par `eventId`, routage DLQ | Fiabilité RabbitMQ |
| `backend/profil-ms/.../controller/{Utilisateur,Analyse,Alerte}Controller.java` | `@PreAuthorize` + vérification ownership | Suppression des IDOR sur les contrôles legacy |
| `backend/profil-ms/src/main/resources/application.properties` | JWT issuer/JWK, CORS, `PROFIL_MS_URL` | Validation locale du token |
| `backend/profil-ms/pom.xml` | Dépendances OAuth2 resource server + Feign | Support des contrôles ci-dessus |
| `backend/routine-ms/src/app.module.ts` | Guards globaux `APP_GUARD` (ordre : identité puis ownership) | 401/403 sur toutes les routes sauf `@Public` |
| `backend/routine-ms/src/routines/routines.service.ts` | Archivage sur régénération/édition/phototype, **`generatedAt` invariant** (`$setOnInsert`), méthodes historique/progress | Corrige le bug noté dans `AI_AUDIT.md`, répond à M-07/M-10 |
| `backend/routine-ms/src/routines/routines.controller.ts` | 4 endpoints `GET/POST /routines/user/:userId/history|progress|progress/summary` | Contrat réel aligné sur le style `/routines/user/:userId` |
| `backend/routine-ms/src/routines/routines.module.ts` | Enregistrement des 2 nouveaux schémas Mongoose | Persistance |
| `backend/routine-ms/src/messaging/conflict-producer.service.ts` | Envelope d'événement | Corrélation et idempotence bout en bout |
| `backend/routine-ms/src/config/rabbitmq.config.ts` | DLQ `conflit_detecte_dlq` + `skinbeauty.dlx`, retry | Fiabilité |
| `backend/routine-ms/src/health/health.controller.ts` | `@Public()` | Healthcheck sans JWT |
| `backend/gateway/src/main/resources/application.properties` | Prédicat `/api/v1/**` | Routage des nouveaux endpoints |
| `backend/{gateway,eureka-server,config-server}/src/test/.../*ApplicationTests.java` | `contextLoads()` vides remplacés par 4/2/2 tests réels (config + convertisseur) | Aucun test vide ne reste |
| `frontend/src/hooks/use-auth.ts` | `/api/v1/me/profile`, `needsOnboarding`, `linkProfile`, `logout`, plus de `userId=1` | Identité serveur |
| `frontend/src/lib/keycloak.ts` | `logout` révoque le refresh token ; tokens en mémoire conservés | Déconnexion réelle |
| `frontend/src/components/skin-beauty/AppShell.tsx` | Enveloppe `RequireAuth` | Défense en profondeur UI |
| `frontend/src/components/skin-beauty/Navbar.tsx` | Bouton LOGOUT + reload vers `/auth` | Reset cohérent des `useAuth()` |
| `frontend/src/routes/{dashboard,routine,analysis,notifications}.tsx` | Sélecteurs cross-user retirés ; identité = `currentUser.id` | Admin n'accède pas aux données privées d'autrui |
| `frontend/vite.config.ts` | Proxy `/api` → `PROFIL_TARGET` | Accès aux endpoints v1 |
| `frontend/.prettierrc` | `printWidth: 100`, `endOfLine: "auto"` | Dépôt à retours de ligne mixtes |
| `frontend/package.json` / `package-lock.json` | `@testing-library/user-event` | Tests d'interaction RTL |
| `frontend/vitest.config.ts` | `RequireAuth.tsx` ajouté au `coverage.include` | Couverture mesurée, non falsifiée |
| `docs/audit/REQUIREMENTS_TRACEABILITY.md` | Preuves phase 2, statuts recalculés (8/15/3/20/0) | Traçabilité |
| `docs/implementation/IMPLEMENTATION_ROADMAP.md` | Phase 2 → **DONE** | Suivi de progression |

**Correctifs préexistants préservés, non écrasés** : `RabbitMQConfig.java` (binding), `AnalyseCutanee.java` (`FetchType.EAGER`), `routine-ms/src/config/eureka.config.ts` (`SERVICE_HOST`/`SERVICE_IP`).

---

## 3. Tests exécutés

| # | Commande (répertoire) | Résultat |
|---|---|---|
| 1 | `mvn test -B -q` (`backend/profil-ms`) | ✅ `Tests run: 28, Failures: 0, Errors: 0, Skipped: 0` (5 + 13 + 5 + 5) |
| 2 | `mvn test -B -q` (`backend/gateway`) | ✅ `Tests run: 4, Failures: 0, Errors: 0, Skipped: 0` |
| 3 | `mvn test -B -q` (`backend/eureka-server`) | ✅ `Tests run: 2, Failures: 0, Errors: 0, Skipped: 0` |
| 4 | `mvn test -B -q` (`backend/config-server`) | ✅ `Tests run: 2, Failures: 0, Errors: 0, Skipped: 0` |
| 5 | `npm run build` (`backend/routine-ms`) | ✅ `nest build`, exit 0 |
| 6 | `npm test` (`backend/routine-ms`) | ✅ **5 suites, 44 tests, 0 échec** (8+6+14+2+14) |
| 7 | `npm run lint` (`backend/routine-ms`) | ✅ exit 0 |
| 8 | `npx tsc --noEmit -p tsconfig.json` (`frontend`) | ✅ 0 erreur de type |
| 9 | `npm run lint` (`frontend`) | ✅ exit 0 — 6 avertissements `react-refresh/only-export-components` **préexistants**, 0 erreur |
| 10 | `npm run test:coverage` (`frontend`) | ✅ **3 fichiers, 11 tests** ; couverture : 55,18 % statements / 76,19 % branches / 32,5 % functions / 55,18 % lines |
| 11 | `git diff --check` | ✅ aucun whitespace error |

Environnement : Windows 11, Node 24.13.1, npm 11.8.0, Maven 3.9.11, JDK Temurin 21.0.13. Aucun service externe (MySQL/Mongo/RabbitMQ/Ollama) requis pour ces suites.

> **Mise à jour 2026-11-20** : ces chiffres sont ceux de la phase 2. Après la remédiation de dépendances (commit `5578e6d`), `routine-ms` passe à **6 suites / 49 tests** (client Eureka natif) et la couverture frontend est **43,42 % de statements sous Vitest 5** (changement de calcul de l'outil, 11 tests toujours verts). Voir `docs/TEST_REPORT.md` pour les valeurs finales.

---

## 4. Résultats

- **Identité** : `keycloakSubject` unique et nullable, liaison JIT non destructive par email Keycloak, `/api/v1/me/profile`. Le `userId=1` implicite a disparu de tous les écrans. 13 tests JUnit dédiés.
- **Ownership** : profil-ms valide le JWT localement et applique l'ownership sur les contrôles legacy ; routine-ms applique des guards globaux (401 sans token, 403 sur `userId` étranger, admin non prioritaire). 8 + 14 tests Jest/Supertest.
- **Admin** : les sélecteurs qui permettaient de consulter autrui ont été retirés du frontend ; seule la vue agrégée `/alertes` reste, car le backend l'autorise explicitement pour le rôle admin.
- **RabbitMQ** : envelope versionnée, `eventId` idempotent, DLQ `skinbeauty.dlx`/`conflit_detecte_dlq`, retry ; 5 + 2 tests.
- **Alertes** : statut `lu`, filtres `lu`/`severite`, pagination bornée à 100, ownership ; 5 tests JUnit.
- **Historique / suivi** : snapshots immuables sur régénération, édition et changement de phototype ; `generatedAt` rendu invariant ; suivi journalier unique par `(userId, date, period)` avec `completed` recalculé serveur ; 14 tests Jest.
- **Tests vides supprimés** : les 3 `contextLoads()` restants ont été remplacés par 8 tests de configuration/convertisseur réels.
- **Couverture** : seule la couverture frontend est mesurée (55,18 %) et elle est **partielle et honnête** ; `keycloak.ts` affiche 0 % car il est mocké. Aucune cible 80 % atteinte ni revendiquée.

---

## 5. Problèmes rencontrés

1. **Migration non destructive** : un `keycloakSubject` `NOT NULL` aurait cassé les lignes existantes. **Décision** : colonne nullable + unique (unicité SQL effective pour les non-NULL), liaison JIT par email + choix explicite du phototype ; aucune ligne supprimée.
2. **Identité dupliquée** : routine-ms ne doit pas re-valider le JWT avec un secret partagé. **Décision** : `IdentityService` appelle `GET /api/v1/me/profile` via Feign avec propagation du `Bearer` (`FeignAuthInterceptor`) ; profil-ms reste l'unique source de vérité.
3. **Admin vs vieux sélecteurs** : les contrôles legacy exposaient tous les utilisateurs. **Décision** : retrait des sélecteurs cross-user (UI) **et** vérification ownership (serveur). La vue admin agrégée de notifications est conservée et documentée comme exception backend explicite.
4. **Test eureka erroné** : ma première version supposait `eureka.client.serviceUrl.defaultZone`, absent du serveur qui ne s'enregistre pas lui-même. **Décision** : le test affirme désormais les vraies valeurs (`register-with-eureka=false`, `fetch-registry=false`, `enable-self-preservation=false`). Corrigé, vert.
5. **Mock Supertest trop statique** : le mock `findHistory` renvoyait `limit: 20` fixe, masquant les arguments. **Décision** : mock renvoyant `page`/`limit` reçus, assertion `toHaveBeenCalledWith(7, 1, 10)` effective. Corrigé, vert.
6. **Retours de ligne mixtes** : Prettier modifiait en masse des fichiers CRLF. **Décision** : `endOfLine: "auto"` et `printWidth: 100` dans `.prettierrc`, puis formatage ciblé des seuls fichiers touchés.
7. **Déconnexion incohérente** : plusieurs instances de `useAuth()` pouvaient rester « connectées ». **Décision** : `keycloakLogout()` puis `window.location.assign("/auth")` : reload complet, état mémoire remis à zéro.

---

## 6. Risques résiduels

| Risque | État | JUSTIFICATION / phase de traitement |
|---|---|---|
| **ROPC toujours utilisé, pas de PKCE/BFF** | NON TRAITÉ | M-11 reste `BROKEN`. Tokens en mémoire (pas de `localStorage`) mais exposition au JS : nécessite décision BFF/cookies HttpOnly. Phase 7. |
| **Contournement de la Gateway** | NON TRAITÉ | `vite.config.ts` proxifie `/api` directement vers `profil-ms` et conserve d'anciens proxies de service. La gateway n'est donc pas sur le chemin en dev. Phase 8. |
| **Aucun test E2E Playwright / Testcontainers** | NON TRAITÉ | Les tests HTTP utilisent des mocks (Supertest) ; aucune vraie base MySQL/Mongo ni vrai navigateur. Phase 7/8. |
| **Couverture frontend 55 % (cible 80 %)** | NON TRAITÉ | Chiffre réel ; `keycloak.ts` 0 % car mocké. Cible non atteinte, non masquée. |
| **Pas de script de migration SQL `keycloakSubject` pour la prod** | NON TRAITÉ | Schéma JPA automatique en dev ; fournir un script Flyway/Liquibase avant déploiement. |
| **DLQ sans rejeu manuel** | NON TRAITÉ | Les messages sont routés et conservés, mais aucun outil de rejeu n'est fourni. |
| **Audit des accès d'exception admin** | NON TRAITÉ | M-20 reste `PARTIAL` : pas de log horodaté des consultations privées par admin. |
| **`ai-service/` vérifié après la phase 2** | TRAITÉ (socle) | `python -m pytest -q` → **151 passed, 0 échec, 0 skip** ; `docker build` ✅. Socle FastAPI noté `DONE` (M-03), mais Ollama/Chroma réels et évaluation RAG ≥ 50 cas restent absents (M-04…M-08 `PARTIAL`) — voir `docs/AI_EVALUATION_REPORT.md`. |
| **Aucun commit effectué** | EN ATTENTE | Décision utilisateur requise (AGENTS.md : historique publié sur Lovable). |

---

## 7. Vérification des régressions

| Contrôle | Commande | Constat |
|---|---|---|
| Intégrité du diff | `git diff --check` | ✅ aucun erreur |
| Tests profil-ms (phase 1 + phase 2) | `mvn test -B -q` | ✅ 28 tests, dont les 5 initiaux toujours verts |
| Tests gateway/eureka/config | `mvn test -B -q` × 3 | ✅ 8 tests, `contextLoads()` supprimés |
| Typage + lint frontend | `npx tsc --noEmit`, `npm run lint` | ✅ inchangés après retraits des sélecteurs |
| Tests frontend | `npm run test:coverage` | ✅ 11/11 (dont 4 nouveaux sur `RequireAuth`) |
| Build + lint + tests routine-ms | `npm run build`, `npm run lint`, `npm test` | ✅ 44/44 (23 avant phase 2) |
| Correctifs protégés | `git diff -- <3 fichiers>` | ✅ présents et non écrasés |
| Matrice des exigences | comptage des statuts | ✅ 8 + 15 + 3 + 20 + 0 = 46 |

**Conclusion** : la porte de sortie de la phase 2 est **ouverte** pour le backend métier. Les risques ROPC/Pas-de-PKCE, contournement gateway et absence d'E2E restent explicites et sont traités aux phases 7/8. La phase 3 (service FastAPI) peut démarrer.

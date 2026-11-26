# Audit de sécurité — SkinBeauty

> **Document historique (Phase 0, 2026-11-19).** L'état courant, y compris le sandbox de facturation et les risques ouverts, est décrit dans `docs/SECURITY_AUDIT.md` et `docs/CDC_TRACEABILITY.md`.
>
Audit réalisé le 2026-11-19

Périmètre : `backend/keycloak/SkinBeautyRealm-realm.json` (seul realm monté par `docker-compose.yml`), `backend/gateway/src/main/java/**`, `backend/gateway/src/main/resources/application.properties`, `backend/profil-ms/src/main/java/**`, `backend/routine-ms/src/**`, `docker-compose.yml`, `frontend/src/lib/keycloak.ts`, `frontend/src/lib/api.ts`, `frontend/src/context/auth.tsx`, `frontend/src/hooks/use-auth.ts`, `frontend/src/router.tsx`, `frontend/vite.config.ts`, ainsi que `docs/architecture/TARGET_ARCHITECTURE.md` et `docs/implementation/IMPLEMENTATION_ROADMAP.md` pour les recommandations cibles.

Les statuts utilisent la légende de `docs/audit/REQUIREMENTS_TRACEABILITY.md` : **DONE**, **PARTIAL**, **BROKEN**, **MISSING**, **PROPOSED**. Un bouton ou une page d’administration **ne constitue pas** une preuve de sécurité : seuls les contrôles côté serveur sont comptés comme **DONE**.

## 1. Synthèse exécutive

| Constat | Gravité | Statut |
|---|---|---|
| Gateway contournable : `profil-ms:8081` et `routine-ms:3001` exposés sans authentification | Critique | BROKEN |
| `PUT/DELETE /routines/**` autorisés pour tout utilisateur authentifié (IDOR horizontal) | Critique | BROKEN |
| Aucune vérification d’ownership : un `userId` est fourni par le client et cru tel quel | Critique | BROKEN |
| Frontend sans guards, tokens en variables de module, mode démo avec `userId=1` | Critique | BROKEN |
| Client Keycloak public avec ROPC (`grant_type=password`), `sslRequired=none`, `registrationAllowed=true` | Élevée | BROKEN |
| Secrets (mots de passe DB/Rabbit/Keycloak/bootstrap) en clair dans le dépôt | Élevée | BROKEN |
| `issuer-uri` interne (`http://keycloak:8099`) et aucune vérification d’audience | Élevée | PARTIAL |
| Swagger public dans la politique Gateway ; `/actuator/**` en `permitAll()` | Moyenne | PARTIAL |
| Aucun test 401/403/IDOR, aucune revue de sécurité dans la CI | Élevée | MISSING |
| IDs prévisibles (`Long` auto-incrémentés, `userId` numérique) → IDOR facilité | Moyenne | BROKEN |

**Aucun contrôle d’autorisation de bout en bout n’est DONE aujourd’hui.** Le filtre JWT du Gateway est le seul mécanisme serveur présent, et il couvre incorrectement les verbes de modification des routines.

## 2. Keycloak : configuration réellement active

Seul `backend/keycloak/SkinBeautyRealm-realm.json` est monté dans le conteneur Keycloak via `docker-compose.yml` (`KC_IMPORT_REALM` / volume sur `/opt/keycloak/data/import`). Les fichiers `skinbeauty-realm.json` (doublon) et `deepskyn-realm.json` (résidu) **ne sont pas montés** et ne doivent pas être utilisés comme référence d’audit.

| Paramètre | Valeur observée | Analyse |
|---|---|---|
| `realm` | `SkinBeautyRealm` | Cohérent avec l’issuer du Gateway. |
| `enabled` | `true` | OK. |
| Client | `skinbeauty-frontend` | `publicClient: true` → aucun secret client, attendu pour un SPA mais incompatible avec la défense en profondeur recommandée (§7). |
| `directAccessGrantsEnabled` | `true` | Active ROPC (`grant_type=password`) : le mot de passe de l’utilisateur transite par le frontend. À désactiver. |
| `standardFlowEnabled` | probablement `true` (à confirmer) | Authorization Code est recommandé à la place de ROPC. |
| `sslRequired` | `none` | Acceptable uniquement en local ; à passer à `external` ou `all` dès que le realm quitte le poste de développement. |
| `registrationAllowed` | `true` | Inscription ouverte sans validation ni email vérifié : risque de création de comptes automatisée. |
| `resetPasswordAllowed` / `verifyEmail` | à confirmer dans le JSON | À activer/renforcer. |
| Rôles | `user`, `admin` | `admin` est le rôle Gateway pour écrire utilisateurs et analyses. |
| Comptes | `alice/alice123` (user), `admin/admin123` (user + admin), `youssef/youssef123` (user) | Mots de passe en clair dans le realm importé. |
| Bootstrap admin Keycloak | `admin/admin` dans `docker-compose.yml` | Compte super-admin avec identifiants par défaut. |

### 2.1 Défaut d’audience et d’issuer

`backend/gateway/src/main/resources/application.properties` :

```properties
spring.security.oauth2.resourceserver.jwt.issuer-uri=http://keycloak:8099/realms/SkinBeautyRealm
spring.security.oauth2.resourceserver.jwt.jwk-set-uri=http://keycloak:8099/realms/SkinBeautyRealm/protocol/openid-connect/certs
```

- L’issuer utilisé par le **Gateway** est le nom DNS interne `keycloak`, résoluble uniquement dans le réseau Docker. Le **navigateur** obtient ses jetons depuis `http://localhost:8099` (port mappé dans Compose). La revendication `iss` du jeton est déterminée par la configuration du realm côté Keycloak (en général l’URL publique configurée) : si elle diffère de `http://keycloak:8099/...`, Spring rejette tous les jetons. À vérifier par décodage d’un jeton réel (`iss`, `aud`, `azp`). **PARTIAL/BROKEN**.
- `spring.security.oauth2.resourceserver.jwt.audiences` est absent : le Gateway ne vérifie **pas** l’audience. Un jeton émis pour un autre client du même realm (ou un `azp` inattendu) peut être accepté. Recommandation : renseigner explicitement `audiences=skinbeauty-frontend` (ou le client BFF, §7) et valider `azp`.
- `sslRequired=none` plus des URL `http://` signifient que les jetons et les mots de passe circulent en clair sur le réseau local. En production : TLS obligatoire et `issuer-uri` en HTTPS public.

## 3. Matrice d’autorisation du Gateway — réel vs attendu

Source : `backend/gateway/src/main/java/tn/esprit/microservice/gateway/SecurityConfig.java`. La matrice « attendue » est celle de `GUIDE_PROJET.md`.

| Route / verbe | Règle réelle | Règle attendue | Verdict |
|---|---|---|---|
| `GET /utilisateurs/**`, `GET /analyses/**`, `GET /alertes/**` | `hasAnyRole("USER","ADMIN")` | user/admin | DONE (si le JWT est valide) |
| `POST /utilisateurs/**`, `PUT /utilisateurs/**`, `DELETE /utilisateurs/**` | `hasRole("ADMIN")` | user pour son propre profil, admin pour les autres | BROKEN : trop restrictif pour l’utilisateur, et l’UI n’envoie pas de jeton (§5). |
| `POST /analyses/**` | `hasRole("ADMIN")` | user pour sa propre analyse | BROKEN : même problème. |
| `POST /routines/**` | `hasAnyRole("USER","ADMIN")` | user/admin | PARTIAL : pas de contrôle d’ownership. |
| `PUT /routines/**` | `anyExchange().authenticated()` | admin ou propriétaire | **BROKEN — P0** |
| `DELETE /routines/**` | `anyExchange().authenticated()` | admin ou propriétaire | **BROKEN — P0** |
| `/swagger-ui.html`, `/swagger-ui/**`, `/v3/api-docs/**` | `permitAll()` | admin ou désactivé en prod | PARTIAL : public, et aucune route Gateway ne mène actuellement à Swagger. |
| `/actuator/**` | `permitAll()` | restreint au réseau d’administration | PARTIAL/PROPOSED. |
| Autres | `authenticated()` | — | Filet de sécurité correct. |

Le filtre JWT est bien enregistré (`SecurityWebFilterChain` + `AuthenticationWebFilter` avec `NimbusReactiveJwtDecoder`). Le défaut n’est donc pas l’absence de filtre, mais **l’absence d’ownership** et l’usage de `authenticated()` comme fourre-tout.

### 3.1 Conséquence exploitable

Un utilisateur `user` authentifié peut appeler :

```http
PUT /routines/user/2/steps HTTP/1.1
Host: localhost:9999
Authorization: Bearer <jeton de alice>
Content-Type: application/json

{"steps":[]}
```

et modifier la routine de l’utilisateur `2` sans être propriétaire. Le même raisonnement s’applique à `DELETE /routines/user/2`. C’est un **IDOR horizontal confirmé par lecture du code** (règle `authenticated()` + `userId` contrôlé par le client + aucune vérification dans `routine-ms`).

### 3.2 IDOR vertical

Une personne qui obtient le rôle `admin` (compte `admin/admin123` en clair dans le realm, ou inscription avec élévation ultérieure) peut modifier/supprimer **tous** les utilisateurs et analyses. Il n’existe aucune séparation des privilèges au-delà du rôle : pas de portée (`scope`), pas de ressource Keycloak, pas d’audit des actions administratives. **BROKEN**.

## 4. Services backend en direct — contournement du Gateway

| Service | Port hôte | Sécurité observée | Verdict |
|---|---|---|---|
| `profil-ms` | 8081 | Aucun `spring-boot-starter-security` dans le POM ; aucun filtre JWT ; `@CrossOrigin(origins = "*")` sur les contrôleurs (`UtilisateurController`, `AnalyseController`, `AlerteController`). | BROKEN : `curl -X DELETE http://localhost:8081/utilisateurs/1` fonctionne sans jeton. |
| `routine-ms` | 3001 | Aucun guard NestJS, aucun middleware JWT dans `main.ts` ; `GET/PUT/DELETE /routines/user/:userId` acceptent un `userId` quelconque. | BROKEN : idem. |
| `gateway` | 9999 | Filtre JWT présent. | PARTIAL : voir §3. |
| `keycloak` | 8099 | Admin console avec `admin/admin`. | BROKEN en l’état. |
| `mysql` | 3308 (et 3307 selon profils) | `root/root`, aucun utilisateur applicatif cloisonné. | BROKEN. |
| `mongo` | 27017 | Aucune authentification déclarée. | BROKEN. |
| `rabbitmq` | 5672 / 15672 | `guest/guest`. | BROKEN. |
| `phpmyadmin` | exposé | Interface d’administration DB accessible. | PROPOSED : à lier à localhost ou à retirer en production. |

Le CORS `*` de `profil-ms` aggrave le problème : une page web tiers peut lire les réponses de l’API directe si un utilisateur est sur un réseau qui l’expose. Le frontend contourne déjà volontairement le Gateway pour certaines actions (§5), ce qui normalise le motif.

**Correctif P0** : ajouter un resource server Spring Security dans `profil-ms` (mêmes `issuer-uri`/`audiences` que le Gateway, règles basées sur le `sub`), un guard JWT global dans `routine-ms`, et lier les ports 8081/3001/3308/27017/5672 à `127.0.0.1` dans `docker-compose.yml`.

## 5. Frontend : ce qui est réellement implémenté

| Fichier | Fait observé | Risque |
|---|---|---|
| `frontend/src/lib/keycloak.ts` | Appel direct `fetch('http://localhost:8099/.../token', { body: 'grant_type=password&username=...&password=...' })` | ROPC : mot de passe saisi dans l’application, pas de MFA, pas de PKCE. |
| `frontend/src/context/auth.tsx` | Mode démo : si la connexion Keycloak échoue, l’application continue sans jeton (`l.58-60`) avec un utilisateur factice | Faux sentiment de sécurité ; l’UI affiche des actions qui échouent en 401 (ou pire, qui passent en direct sur 8081). |
| `frontend/src/hooks/use-auth.ts` | Correspondance des comptes par **préfixe d’email** puis `userId = 1` par défaut | Usurpation d’identité locale : deux comptes avec le même préfixe partagent le même profil. Aucun lien avec le `sub` Keycloak. |
| `frontend/src/lib/api.ts` | `apiFetch` ajoute `Authorization: Bearer ...` sur la plupart des appels, **mais** `utilisateurApi.delete` et `configApi.getWelcome` utilisent `fetch` directement sans jeton | Incohérence : suppression et welcome appelés sans authentification. |
| `frontend/src/router.tsx` | Aucun `beforeLoad`, aucun `<ProtectedRoute>`, aucune redirection vers Keycloak | Les pages sensibles sont accessibles par changement d’URL, même non authentifié. |
| `frontend/vite.config.ts` | Proxy `/api` vers `http://localhost:9999` ; pas de gestion de jeton côté serveur | Le navigateur conserve le jeton : exposition au JavaScript (XSS). |
| Stockage des tokens | Variables de module (`let accessToken`) | Pas de persistance (F5 = déconnexion) mais pas de `HttpOnly` non plus ; le jeton est lisible par tout le code JS de la page. |

**Aucun guard frontend n’est DONE.** Les éléments visuels (boutons Admin, menu, pages) ne sont pas des contrôles de sécurité. La sécurité doit être imposée côté serveur avant d’être reflétée dans l’UI.

## 6. Données sensibles et secrets

| Secret | Emplacement | Verdict |
|---|---|---|
| `MYSQL_ROOT_PASSWORD=root` | `docker-compose.yml`, `application.properties` (`spring.datasource.password=root`) | BROKEN |
| Mot de passe MySQL local vide | `backend/profil-ms/src/main/resources/application-local.properties` | BROKEN |
| `guest/guest` RabbitMQ | properties + compose | BROKEN |
| `admin/admin` (bootstrap Keycloak) | `docker-compose.yml` | BROKEN |
| `alice123`, `admin123`, `youssef123` | `backend/keycloak/SkinBeautyRealm-realm.json` | BROKEN |
| TOKEN Keycloak en clair (si présent) | à rechercher dans les `.env`/properties avant mise en prod | PROPOSED : rotation systématique. |

Recommandations : variables d’environnement injectées par un coffre (Vault, Docker secrets, GitHub Environments), `.env` non versionné et `.gitignore` vérifié, rotation de tous les identifiants connus, comptes DB distincts par service avec privilèges minimaux (`profil_user` plutôt que `root`), suppression de phpMyAdmin en production.

## 7. Recommandations cibles (architecture visée)

Les recommandations ci-dessous sont **PROPOSED**. Elles reprennent `docs/architecture/TARGET_ARCHITECTURE.md` et `docs/implementation/IMPLEMENTATION_ROADMAP.md`.

### 7.1 Flux d’authentification

1. Remplacer ROPC par **Authorization Code + PKCE** (`standardFlowEnabled=true`, `directAccessGrantsEnabled=false`). Le frontend ne voit plus le mot de passe.
2. Évaluer un **BFF** (Backend For Frontend) : échange du code contre des jetons côté serveur, stockage du refresh token dans un cookie **HttpOnly + Secure + SameSite=Lax/Strict**, exposition au SPA d’un cookie de session opaque. Cela retire le jeton d’accès du JavaScript et rend l’XSS moins critiques. À défaut de BFF, conserver le jeton en mémoire mais accepter le risque et interdire tout `localStorage`.
3. Passer `sslRequired=external`/`all`, désactiver `registrationAllowed`, activer la vérification d’email et le reset de mot de passe, configurer un `issuer` HTTPS public cohérent avec le JWT `iss`.

### 7.2 Identité et ownership — le point structurant

- Utiliser la revendication **`sub`** de Keycloak comme identifiant d’authentification. Ne jamais faire confiance à un `userId` numérique envoyé par le client pour décider de l’accès.
- Ajouter `keycloakSubject` (String, unique, non nul) dans `Utilisateur` et `Routine` ; écrire une **migration** qui associe les comptes existants (`alice` → `sub` correspondant, etc.) avant d’activer le contrôle. Sans migration, le contrôle casse les données existantes.
- Créer `GET /api/v1/me/profile` : le Gateway extrait `sub` du `Jwt` et le transmet via un header interne (ex. `X-Auth-Subject`), ou `profil-ms` valide lui-même le JWT ; le service résout l’utilisateur courant par `keycloakSubject`. Aucun `userId` dans l’URL.
- Appliquer la règle d’ownership sur **toutes** les ressources personnelles : profil, analyses, alertes, routines, étapes, conflits, photos, conversations. Un admin peut administrer mais **n’obtient pas automatiquement** l’accès en lecture aux photos et conversations d’un autre utilisateur : cet accès doit être explicite, journalisé et singularisé (`/admin/users/{id}/photos` avec motif audité).
- Remplacer les routes `/routines/user/:userId` par `/routines/me` pour les utilisateurs, et garder `/admin/users/:userId/routines` pour les administrateurs. Cela supprime la classe d’IDOR horizontal par construction.

### 7.3 Matrice Gateway cible

| Route | Règle cible |
|---|---|
| `GET /api/v1/me/profile`, `GET /routines/me`, `GET /analyses/me`, `GET /alertes/me` | `authenticated()` + résolution depuis `sub` |
| `PUT /routines/me/steps`, `DELETE /routines/me` | `authenticated()` + ownership serveur |
| `POST /analyses/me` | `authenticated()` + ownership serveur |
| `POST /routines/generate` | `authenticated()` ; la charge utile ne contient pas de `userId` de confiance |
| `/admin/**` | `hasRole("ADMIN")` + journalisation d’audit |
| `/swagger-ui/**`, `/v3/api-docs/**`, `/actuator/**` | désactivés en production ou limités au réseau d’administration |
| Autres | `denyAll()` plutôt que `permanentRedirect` implicite |

### 7.4 Tool calling IA sécurisé

- Aucun appel LLM ne doit recevoir un jeton Keycloak ni un identifiant utilisateur arbitraire : le BFF ou le service applicatif résout `sub` → identifiant interne et n’expose à l’outil que des données strictement nécessaires (least privilege).
- Valider les arguments de tool calling avec un schéma (JSON Schema), refuser les chemins/URLs arbitraires, plafonner la taille des réponses et le nombre d’appels, journaliser l’outil appelé sans journaliser les données biométriques brutes.
- Ne jamais laisser le modèle déclencher directement des endpoints admin (`DELETE /utilisateurs/**`, `/actuator/**`). Les outils doivent être enregistrés avec des permissions distinctes et un budget par requête.

### 7.5 Durcissement transversal

- **Rate limiting** sur `/token`, `/routines/generate`, `/analyses`, `/admin/**` (ex. Resilience4j ou Spring Cloud Gateway `RequestRateLimiter` avec Redis) pour limiter force brute, abus d’IA et déni de service.
- **Masquage** des données dans les logs : mots de passe, `Authorization`, jetons, emails complets, images/base64, réponses LLM. Mettre en place un filtre de masquage et des patterns de logs structurés avec `correlationId`.
- **Validation d’entrée** : `@Valid` + annotations Bean Validation sur les DTO Java, `class-validator` sur les DTO NestJS ; rejeter les champs inconnus (`@JsonIgnoreProperties(ignoreUnknown = true)` est à éviter sur les entrées sensibles).
- **En-têtes de sécurité** : `Content-Security-Policy`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Strict-Transport-Security` (une fois TLS activé).
- **CORS** : remplacer `*` par la liste explicite des origines autorisées, par environnement.
- **Audit** : table `audit_events` (who = `sub`, what, when, target, result) pour les actions sensibles (création/suppression utilisateur, régénération de routine, accès admin aux photos/conversations).

### 7.6 Tests de sécurité à ajouter

| Test | Objectif |
|---|---|
| `401` sur toutes les routes protégées sans jeton | Vérifier le filet Gateway + les services directs. |
| `403` sur `POST/PUT/DELETE /utilisateurs/**` avec un jeton `user` | Vérifier la séparation des rôles. |
| IDOR horizontal : Alice tente `PUT/DELETE /routines/me` de Bob puis `/admin/users/bob/routines` | Doit échouer avant même l’accès Mongo. |
| IDOR vertical : jeton avec `azp`/`aud` inattendu | Doit être rejeté (audience check). |
| Ownership analyse/alerte/photo/conversation | Un `user` ne lit que ses ressources. |
| Expiration/rotation du refresh token, révocation Keycloak | Session réellement invalidée. |
| Fuite de secrets : scan Git (`gitleaks`/`trufflehog`) en CI | Aucun mot de passe versionné. |
| Test de contrat des DTO d’intégration | Aucun champ `userId` de confiance traversant les services. |

## 8. Matrice de risques

| Risque | Probabilité | Impact | Criticité | Mesure | Statut |
|---|---|---|---|---|---|
| Modification/suppression de la routine d’autrui via Gateway | Élevée (règle `authenticated()`) | Élevé (intégrité des données de santé) | **Critique** | Ownership + route `/me` + test IDOR | BROKEN → PROPOSED |
| Contournement total du Gateway via ports 8081/3001 | Élevée (exposés) | Critique (contrôle d’accès nul) | **Critique** | Resource server/guard + ports liés au localhost | BROKEN → PROPOSED |
| Usurpation de compte par préfixe d’email / fallback `userId=1` | Élevée (code présent) | Élevé (données de santé, photos) | **Critique** | `sub` → `keycloakSubject`, migration, suppression du fallback | BROKEN → PROPOSED |
| Vol du mot de passe via ROPC + `sslRequired=none` | Moyenne | Critique | **Élevée** | Authorization Code + PKCE + TLS | BROKEN → PROPOSED |
| Acceptation d’un jeton avec mauvaise audience / `iss` | Moyenne | Élevé | **Élevée** | `audiences`, `azp`, issuer public cohérent | PARTIAL → PROPOSED |
| Accès admin abusif aux photos/conversations | Moyenne | Élevé (vie privée) | **Élevée** | Accès explicite et journalisé, pas d’héritage du rôle | MISSING → PROPOSED |
| Compromission DB/Mongo/Rabbit par identifiants par défaut | Moyenne | Critique | **Élevée** | Secrets externalisés, rotation, comptes cloisonnés | BROKEN → PROPOSED |
| Fuite de secrets via dépôt Git / logs | Moyenne | Élevé | **Élevée** | Scan CI, masquage, .env non versionné | BROKEN → PROPOSED |
| Absence de détection des abus (rate limiting, audit, dashboards) | Élevée | Moyen | **Moyenne** | Rate limiting, audit_events, Prometheus/Grafana | MISSING → PROPOSED |
| XSS volant le jeton en mémoire | Faible/moyenne | Élevé | **Moyenne** | BFF/cookies HttpOnly, CSP, sanitisation | PARTIAL → PROPOSED |
| Surface Swagger/Actuator publiquement accessible | Faible actuellement (pas de route) | Moyen | **Moyenne** | `denyAll` en prod, restriction réseau | PARTIAL → PROPOSED |

## 9. Plan de remédiation par phase

### Phase 0 — Immédiat (avant toute nouvelle démonstration)

1. Lier les ports `8081`, `3001`, `3308/3307`, `27017`, `5672`, `15672` à `127.0.0.1` dans `docker-compose.yml`.
2. Remplacer dans `SecurityConfig.java` les règles `PUT/DELETE /routines/**` par `hasAnyRole("USER","ADMIN")` **et** ajouter un contrôle d’ownership dans `routine-ms`.
3. Désactiver `directAccessGrantsEnabled` et `registrationAllowed`, remplacer `sslRequired=none`, rotation de `admin/admin` Keycloak et des mots de passe DB/Rabbit.
4. Ajouter les tests `401/403/IDOR` bloquants en CI et retirer `continue-on-error: true` dans `.github/workflows/ci-cd.yml`.

**Porte de sortie** : aucun appel non authentifié ne atteint 8081/3001 ; Alice ne peut pas modifier la routine de Bob ; le pipeline échoue si un test de sécurité échoue.

### Phase 1 — Identité et ownership

1. Ajouter `keycloakSubject` (unique) dans `Utilisateur` et `Routine` ; écrire la migration des comptes existants.
2. Implémenter `/api/v1/me/profile`, `/routines/me`, `/analyses/me`, `/alertes/me` en résolvant l’utilisateur depuis le `sub` du JWT.
3. Ajouter un resource server Spring Security dans `profil-ms` et un guard JWT global dans `routine-ms` avec `audiences` explicite.
4. Supprimer le matching par préfixe d’email et le fallback `userId=1` dans `frontend/src/hooks/use-auth.ts` ; retirer le mode démo silencieux de `auth.tsx`.
5. Remplacer ROPC par Authorization Code + PKCE ; évaluer le BFF avec cookies HttpOnly.

**Porte de sortie** : aucun endpoint métier n’accepte de `userId` comme preuve d’identité ; tous les tests IDOR passent ; le frontend refuse d’afficher des données sans session valide.

### Phase 2 — Durcissement et traçabilité

1. Rate limiting sur `/token`, `/routines/generate`, `/analyses`, `/admin/**`.
2. Logs structurés avec `correlationId` et masquage des secrets/données biométriques ; table `audit_events`.
3. CORS explicite, en-têtes de sécurité, validation stricte des DTO.
4. Désactiver Swagger/Actuator en production ou les limiter au réseau d’administration.
5. Sécuriser le tool calling IA (schémas stricts, least privilege, budget, journalisation sans données brutes).

**Porte de sortie** : scan de secrets propre, audit des actions admin consultable, aucun jeton ni donnée biométrique dans les logs, tests de rate limiting en place.

### Phase 3 — Vérification continue

1. Tests de sécurité dans la CI (401/403/IDOR, expiration, audience, scan Git).
2. Revue de la matrice Gateway à chaque nouvel endpoint ; règle par défaut `denyAll()`.
3. Monitoring : métriques des refus 401/403, alertes sur pics de 403, dashboards versionnés.
4. Revue périodique du realm Keycloak (rôles, clients, utilisateurs, secrets) et rotation des credentials.

## 10. Ce qui n’est PAS à marquer DONE

Pour éviter toute interprétation optimiste, les éléments suivants restent explicitement **non DONE** malgré leur présence visuelle ou structurelle :

- Le bouton « Supprimer » dans l’UI : `utilisateurApi.delete` n’envoie pas de jeton et la règle Gateway exige ADMIN → échec, pas une preuve de contrôle.
- La page de connexion Keycloak : elle existe, mais elle utilise ROPC depuis le code frontend, sans PKCE ni MFA.
- Le champ `role` ou l’affichage « Admin » dans l’UI : aucun contrôle serveur automatique n’en découle pour les photos et conversations.
- Le filtre JWT du Gateway : présent, mais avec `authenticated()` sur `PUT/DELETE /routines/**` et sans contrôle d’audience → contrôle incomplet.
- Les rôles Keycloak `user`/`admin` : définis, mais non mappés à un ownership des ressources.
- Les endpoints `/api-docs` : publics dans la politique, et non exposés via Gateway → ni preuve de sécurité ni surface maîtrisée.
- `docker-compose.yml` : il démarre les services, mais il expose aussi les ports sensibles et injecte des secrets en clair.

## 11. Références croisées

- `BACKEND_AUDIT.md` (ce dossier) — inventaire, endpoints, RabbitMQ, monitoring, tests et besoins mission M-01…M-20.
- `AGENT_HANDOFF.md` — état Git et anomalies connues.
- `GUIDE_PROJET.md` — matrice documentée et limites du projet.
- `docs/architecture/TARGET_ARCHITECTURE.md` — cible `sub`, ownership, tool calling IA, observabilité.
- `docs/implementation/IMPLEMENTATION_ROADMAP.md` — phases et tests de porte.
- `docs/audit/REQUIREMENTS_TRACEABILITY.md` — légende des statuts.

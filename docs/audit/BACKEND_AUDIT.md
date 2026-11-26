# Audit backend — SkinBeauty

> **Document historique (Phase 0, 2026-11-19).** Pour l'état courant, les correctifs exécutés et la traçabilité des exigences, consulter `docs/BACKEND_AUDIT.md`, `docs/CDC_TRACEABILITY.md` et `docs/IMPLEMENTATION_PLAN.md`.
>
Audit réalisé le 2026-11-19

Périmètre : `AGENT_HANDOFF.md`, `GUIDE_PROJET.md`, POMs/properties des services Spring, `backend/profil-ms/src/main/java/**`, `backend/gateway/src/main/java/**`, `backend/routine-ms/src/**`, `backend/keycloak/SkinBeautyRealm-realm.json`, `docker-compose.yml`, `backend/monitoring/prometheus.yml`, `.github/workflows/ci-cd.yml` et documents `docs/` déjà présents. Les ligne citées le sont pour les fichiers dans l’état de l’arbre de travail au 2026-11-19 ; les correctifs non commités signalés ci-dessous ne doivent pas être confondus avec l’état Git `HEAD`.

La légende des statuts est celle de `docs/audit/REQUIREMENTS_TRACEABILITY.md` : **DONE** = implémenté et vérifiable de bout en bout, **PARTIAL** = éléments présents mais chaîne incomplète, **BROKEN** = présent mais inopérant, **MISSING** = absent, **PROPOSED** = recommendation d’audit non encore implémentée.

## 1. Inventaire des services

| Service | Rôle | Port interne | Port hôte (compose) | Socle | Dépôt de données | État |
|---|---|---:|---:|---|---|---|
| `config-server` | Configuration centralisée Spring Cloud | 8888 | 8888 | Spring Boot 3.3.5 / Java 17 | `backend/config-server/config-repo/` | PARTIAL : configuré, non utilisable par les clients faute d’identifiant `spring.application.name` (voir §7). |
| `eureka-server` | Registre de services | 8761 | 8761 | Spring Boot 3.3.5 / Java 17 | — | PARTIAL : les clients se déclarent, mais la discovery est désactivée dans le Gateway (voir §7). |
| `gateway` | Point d’entrée HTTP, filtre JWT, routage | 9999 | 9999 | Spring Boot 3.3.5 / Java 17, WebFlux | — | PARTIAL : routes et filtre présents, matrice d’autorisation incomplète (voir §6 et §8). |
| `profil-ms` | Utilisateurs, analyses, alertes, intégration routine | 8081 | 8081 | Spring Boot 3.3.5 / Java 17 | MySQL `profil_db` | PARTIAL : API complète en surface, erreurs de messaging et contrats de données (voir §3 et §5). |
| `routine-ms` | Génération et suivi des routines | 3001 | 3001 | NestJS + Mongoose | MongoDB `routine-db` | PARTIAL : endpoints fonctionnels, messaging incohérent avec le producteur Java (voir §4 et §5). |

`docker-compose.yml` (racine, actuellement non versionné) décrit 12 conteneurs : ces 5 services applicatifs, `mysql`, `mongo`, `rabbitmq`, `keycloak`, `phpmyadmin`, `prometheus`, `grafana`, `frontend`. L’ancien `backend/docker-compose.yml` a été supprimé. Le portail documenté est `http://localhost:9999`.

### 1.1 Dépendances déclarées

| Service | Dépendances notables | Observation |
|---|---|---|
| `config-server` | `spring-cloud-config-server`, `spring-boot-starter-actuator` | `spring.cloud.config.server.native.search-locations=classpath:/config-repo` ; profil `native` actif. |
| `eureka-server` | `spring-cloud-netflix-eureka-server`, `actuator` | `register-with-eureka=false`, `fetch-registry=false`. |
| `gateway` | `spring-cloud-starter-gateway`, `spring-security-oauth2-resource-server`, `spring-security-oauth2-jose`, `spring-boot-starter-actuator`, Eureka client | `spring.cloud.gateway.discovery.locator.enabled=false` dans `application.properties`, ce qui neutralise les routes `/profil-ms/**` et `/routine-ms/**`. |
| `profil-ms` | `spring-boot-starter-web`, `spring-data-jpa`, `mysql-connector-j`, `spring-rabbit`, `spring-cloud-openfeign`, `springfox/swagger` via `springdoc` selon le POM, Lombok, `actuator` | `spring.cloud.discovery.enabled=false` dans `application-local.properties` ; pas de `spring-boot-starter-security`. |
| `routine-ms` | `@nestjs/*`, `mongoose`, `amqplib`, `@nestjs/swagger` | Aucun client Eureka Java/Spring ; l’enregistrement est fait « manuellement » via un `setInterval` dans `src/config/eureka.config.ts` (fichier modifié, non commité). |

## 2. Endpoints exacts exposés

### 2.1 `profil-ms` (base `http://localhost:8081`)

| Méthode | Chemin | Contrôleur / comportement | Statut |
|---|---|---|---|
| `GET` | `/welcome` | `UtilisateurController` → message de bienvenue | DONE |
| `GET` | `/utilisateurs` | `UtilisateurController` → liste | DONE |
| `POST` | `/utilisateurs` | `UtilisateurController` → création | PARTIAL : le type d'utilisateur est stocké en minuscules alors que le moteur de règles compare des majuscules (§3.1). |
| `GET` | `/utilisateurs/{id}` | `UtilisateurController` → détail par `Long` | DONE |
| `PUT` | `/utilisateurs/{id}` | `UtilisateurController` → mise à jour | DONE |
| `DELETE` | `/utilisateurs/{id}` | `UtilisateurController` → suppression | BROKEN via Gateway : la règle n’autorise que `hasRole("ADMIN")` et le frontend appelle cette URL sans jeton (§6, §8). |
| `PUT` | `/utilisateurs/{id}/type-peau` | `UtilisateurController` → mise à jour du type de peau | DONE |
| `GET` | `/utilisateurs/{id}/routine` | `UtilisateurController` → délègue à `RoutineServiceClient` (Feign) | PARTIAL : dépend de l’URL `ROUTINE_MS_URL` si la discovery est off (§7). |
| `GET` | `/utilisateurs/{id}/conflits` | `UtilisateurController` → délègue à Feign `/routines/user/{id}/conflicts` | PARTIAL : idem. |
| `POST` | `/utilisateurs/{id}/routine/regenerer` | `UtilisateurController` → délègue à Feign `/routines/generate` | PARTIAL : idem, et la régénération n’est pas protégée en Gateway (§6). |
| `GET` | `/analyses` | `AnalyseController` → liste | DONE |
| `GET` | `/analyses/{id}` | `AnalyseController` → détail | DONE |
| `GET` | `/analyses/utilisateur/{userId}` | `AnalyseController` → historique par utilisateur | PARTIAL : le champ demandé `analysisType` n’existe pas dans l’entité (§3.2). |
| `POST` | `/analyses` | `AnalyseController` → création, publication RabbitMQ et appel au générateur | PARTIAL : publication sur l’exchange par défaut (§5). |
| `GET` | `/alertes` | `AlerteController` → liste | DONE |
| `GET` | `/alertes/utilisateur/{userId}` | `AlerteController` → alertes d’un utilisateur | PARTIAL : aucun champ `isRead`/`read` ni endpoint de marquage (§3.3). |

Il n’existe **pas** de `DELETE /analyses/{id}` dans le code source, malgré l’usage que le `AGENT_HANDOFF.md` décrit comme prévu. Il n’existe pas non plus de `GET /api/v1/me/profile` : le besoin M-08 reste MISSING (§10).

### 2.2 `routine-ms` (base `http://localhost:3001`)

| Méthode | Chemin | Comportement | Statut |
|---|---|---|---|
| `POST` | `/routines/generate` | Génère une routine à partir de l’analyse reçue, répond `201` | PARTIAL : la route est fonctionnelle côté NestJS ; la publication Java ne l’atteint pas (§5). |
| `GET` | `/routines` | Liste toutes les routines | DONE |
| `GET` | `/routines/user/:userId` | Routine courante d’un utilisateur | PARTIAL : pas de pagination, pas d’historique distinct (§10). |
| `GET` | `/routines/user/:userId/conflicts` | Conflits détectés | DONE (consommateur) |
| `PUT` | `/routines/user/:userId/steps` | Remplace les étapes | PARTIAL : non protégé en Gateway (§6). |
| `DELETE` | `/routines/user/:userId` | Supprime la routine utilisateur | PARTIAL : non protégé en Gateway (§6). |
| `GET` | `/routines/:id` | Détail par identifiant Mongo | DONE |
| `GET` | `/health` | Santé du service | DONE |
| `GET` | `/api-docs` | Swagger UI NestJS | PARTIAL : public et non exposé via Gateway (§8). |

### 2.3 `gateway` (base `http://localhost:9999`)

`SecurityConfig.java` définit la matrice réelle suivante ; `application.properties` définit les routes et le filtre JWT.

| Règle Gateway | Rôles requis | Couverture réelle |
|---|---|---|
| `GET /utilisateurs/**`, `GET /analyses/**`, `GET /alertes/**` | `user` ou `admin` | OK sous réserve du jeton ; le filtre JWT doit être appliqué. |
| `POST /utilisateurs/**`, `PUT /utilisateurs/**`, `DELETE /utilisateurs/**` | `admin` | OK pour la matrice, mais le frontend n’envoie pas de jeton et échoue en 401 (§8). |
| `POST /analyses/**` | `admin` | OK. |
| `POST /routines/**` | `user` ou `admin` | OK. |
| `PUT /routines/**`, `DELETE /routines/**` | `anyExchange().authenticated()` | **BROKEN** : n’importe quel utilisateur authentifié peut modifier/supprimer la routine d’un autre (§8). |
| `/swagger-ui.html`, `/swagger-ui/**`, `/v3/api-docs/**` | `permitAll()` | Public ; aucune route correspondante n’est déclarée (§8). |
| `/actuator/**` | `permitAll()` | Public ; à restreindre. |
| Tout le reste | `authenticated()` | Filet de sécurité présent. |

## 3. Modèle de données, DTO, services et dépôts de `profil-ms`

Tous les chemins ci-dessous sont relatifs à `backend/profil-ms/src/main/java/tn/esprit/microservice/profilms/`.

### 3.1 Entités JPA

| Entité | Table | Champs notables | Observation |
|---|---|---|---|
| `entity/Utilisateur.java` | `utilisateurs` | `id`, `nom`, `prenom`, `email`, `motDePasse`, `typePeau`, `dateNaissance`, `typeUtilisateur`, relation `@OneToMany` vers `AnalyseCutanee` et `Alerte` | Le type est libre (`String`) ; le moteur de règles de `routine-ms` compare `UTILISATEUR.NORMAL` / `PEAU_SENSIBLE` / `ACNE` en majuscules. `UtilisateurController` normalise en minuscules via `.toLowerCase()` : les règles ne peuvent pas s’appliquer. Aucune contrainte d’unicité sur `email` ni champ `keycloakSubject` (§8, §10). |
| `entity/AnalyseCutanee.java` | `analyses_cutanees` | `id`, `dateAnalyse`, `resultat`, `recommendations`, `utilisateur` (`ManyToOne`) | **Fichier modifié, non commité** : ajout du champ `analysisType` (`String`). Ce champ n’existe donc pas dans `HEAD` et doit être validé/_commité_ avant d’être considéré comme livré. Aucun `status`, pas de relation vers une routine. |
| `entity/Alerte.java` | `alertes` | `id`, `message`, `dateAlerte`, `utilisateur` (`ManyToOne`) | Aucun booléen `isRead`/`read`, pas de `readAt`. Le besoin « alertes lues » est MISSING (§10). |

Aucune cascade (`CascadeType.ALL` / `orphanRemoval`) n’est déclarée sur les relations ; les suppressions d’utilisateur laissent les analyses et alertes orphelines. Aucune annotation d’index (`@Index`) n’est présente sur les clés étrangères.

### 3.2 DTO

| DTO | Rôle | Observation |
|---|---|---|
| `dto/UtilisateurDTO.java` | Entrée/sortie utilisateur | Miroir de l’entité, sans validation (`@Valid`, `@NotBlank` absents). Expose le mot de passe. |
| `dto/AnalyseDTO.java` | Création d’analyse | Contient `utilisateurId`, `resultat`, `recommendations` ; pas de `analysisType`/`status` dans `HEAD`. |
| `dto/AlerteDTO.java` | Sortie alerte | Pas de champ de lecture. |
| `dto/RoutineDTO.java`, `dto/RoutineStepDTO.java`, `dto/ConflitDTO.java` | Réponses Feign depuis `routine-ms` | Contrat côté Java non aligné sur le DTO réel de NestJS : `RoutineStepDTO` attend `product/ingredient/description`, alors que le moteur de règles produit des objets `{step, phase, time, ...}`. À vérifier par un test de contrat (§5, §10). |

### 3.3 Services et dépôts

| Classe | Responsabilité | Observation |
|---|---|---|
| `repository/UtilisateurRepository.java` | `JpaRepository<Utilisateur, Long>` | Aucune méthode dérivée pour `findByEmail`/`findByKeycloakSubject`. |
| `repository/AnalyseCutaneeRepository.java` | `JpaRepository<AnalyseCutanee, Long>` | `findByUtilisateurId(Long)` présent. Pas de pagination. |
| `repository/AlerteRepository.java` | `JpaRepository<Alerte, Long>` | `findByUtilisateurId(Long)` présent. |
| `service/UtilisateurService.java` | CRUD, `updateTypePeau` | Met le type en minuscules (cf. §3.1). Aucun `@Transactional` sur les méthodes de suppression. |
| `service/AnalyseService.java` | Création d’analyse, publication Rabbit, appel générateur | Utilise le `RabbitTemplate` injecté (conversion JSON) mais publie avec `convertAndSend(queue, payload)` → exchange `""`. |
| `service/AlerteService.java` | Lecture des alertes | Pas de marquage « lu ». |
| `service/RoutineIntegrationService.java` | Pont Feign vers `routine-ms` | Encapsule les 3 appels Feign ; aucune gestion de timeout/circuit breaker. |

### 3.4 `application.properties` / `application-local.properties`

- Datasource : `jdbc:mysql://mysql:3306/profil_db`, utilisateur `root`, mot de passe `root` en clair ; profil local `jdbc:mysql://localhost:3307/profil_db` avec mot de passe vide, hôte exposé sur `3308` (§8).
- JPA : `ddl-auto=update`, `database-platform=org.hibernate.dialect.MySQL8Dialect` (déprécié sur Hibernate 6 / Spring Boot 3.3).
- RabbitMQ : `spring.rabbitmq.host=rabbitmq`, port `5672`, `username=guest`, `password=guest`.
- `ROUTINE_MS_URL=http://routine-ms:3001`, utilisé par le client Feign quand `spring.cloud.discovery.enabled=false`.
- Actuator : `management.endpoints.web.exposure.include=health,info` uniquement ; aucun `prometheus` (§7).
- `spring.application.name` absent : empêche la résolution de la configuration distante (§7).

## 4. Modèle de données et composants de `routine-ms`

Tous les chemins ci-dessous sont relatifs à `backend/routine-ms/src/`.

| Fichier | Rôle | Observation |
|---|---|---|
| `schemas/routine.schema.ts` (`Routine`, `RoutineStep`) | Modèle Mongoose, collection `routines` | `userId: Number` avec `unique: true, index: true`. Les étapes stockent `step`, `phase`, `time`, `durationMinutes`, `product`, `ingredient`. Un seul document par utilisateur : aucun historique (§10). |
| `dto/routine.dto.ts`, `dto/analyze.dto.ts` | Validation d’entrée | `AnalyzeDto` accepte `userId`, `skinType`, `skinConcerns`, `analysis`, `recommendations`. Les DTO Java de `profil-ms` n’utilisent pas ces noms. |
| `routines/routines.controller.ts` | Endpoints du §2.2 | `@Controller('routines')`. Aucun guard, aucun pipe d’autorisation. |
| `routines/routines.service.ts` | CRUD Mongo + orchestration | `findByUserId`, `generate`, `getConflicts`, `replaceSteps`, `removeByUserId`. |
| `routines/rules-engine.ts` | Moteur de règles | Compare `user.typeUtilisateur` en MAJUSCULES (`NORMAL`, `PEAU_SENSIBLE`, `ACNE`) et produit des étapes; contradictions détectées en `Conflit` avec `product1/product2`. |
| `config/rabbitmq.config.ts` | Consommateur `routine_generation_queue`, producteur `conflit_detecte_queue` | Consomme avec `JSON.parse(content.toString())` (s’attend à un JSON pur) ; publie avec `channel.sendToQueue('conflit_detecte_queue', Buffer.from(JSON.stringify(...)))` → exchange par défaut `""`. |
| `config/mongo.config.ts` | Connexion `mongodb://mongo:27017/routine-db` | OK. |
| `config/eureka.config.ts` | Enregistrement manuel auprès d’Eureka via `setInterval` | **Fichier modifié, non commité**. Même après correction, il ne s’agit pas d’un vrai client Spring Cloud (pas de leases/high-level metadata). |
| `main.ts` | Bootstrap NestJS | Swagger monté sur `/api-docs`, CORS probablement ouvert (à confirmer lors de la revue de sécurité, §8). |

Pas de test NestJS (`*.spec.ts`) dans l’arbre `routine-ms`. Pas de `package-lock.json` alors que le workflow CI le référence (§9).

## 5. RabbitMQ : état réel et rupture de contrat

| Élément | Côté producteur | Côté consommateur | Verdict |
|---|---|---|---|
| Exchange | Java `RabbitTemplate.convertAndSend("routine_generation_queue", payload)` → exchange default `""`. TypeScript `sendToQueue("conflit_detecte_queue", ...)` → exchange default `""`. | `RabbitMQConfig.java` (modifié, non commité) déclare `skinbeauty.exchange` (type `direct`) et tente de binder les files. | **BROKEN** : producteurs et consommateurs ne sont pas sur le même exchange. Tant que le producteur Java et le producteur TS ne publient pas explicitement sur `skinbeauty.exchange` avec la bonne routing key, les messages restent dans la file par défaut sans être routés vers l’exchange déclaré. |
| File `routine_generation_queue` | `AnalyseService` (Java) | `backend/routine-ms/src/config/rabbitmq.config.ts` | PARTIAL : le nom de file coïncide, mais l’exchange diffère et le format de charge utile diffère. |
| File `conflit_detecte_queue` | `rabbitmq.config.ts` (TypeScript) | `RabbitMQConfig.java` / listener Java | BROKEN : même problème d’exchange, **et** le listener Java reçoit un message converti par `Jackson2JsonMessageConverter` (en-tête `__TypeId__` attendu) alors que le producteur TS envoie un `Buffer` JSON nu. Le message est rejeté ou désérialisé en `byte[]`/`LinkedHashMap` selon la configuration du listener. |
| Binding `conflit_detecte_queue` | — | Présent dans l’arbre de travail (`RabbitMQConfig.java`), non commité | PARTIAL : à committer et à vérifier avec `rabbitmqctl list_bindings`. |
| Converter du listener | `RabbitTemplate` configure `Jackson2JsonMessageConverter` | Aucun `SimpleRabbitListenerContainerFactory` explicite pour le `@RabbitListener` | BROKEN : le message de conflit produit par Node n’est pas correctement converti. recommendations : soit publier depuis Node avec l’en-tête `__TypeId__` attendu, soit remplacer le converter Java par un converter JSON brut (`MappingJackson2MessageConverter` sans type) sur un conteneur dédié. |
| Payload | Java envoie l’entité `AnalyseCutanee` (avec `utilisateur` imbriqué) | Node attend `userId`, `skinType`, `skinConcerns` | PARTIAL : contrat à normaliser via un DTO d’intégration versionné. |

**Conclusion** : la génération automatique de routine après analyse et la remontée de conflits vers `profil-ms` ne sont pas fiables de bout en bout. Le chemin qui semble fonctionner est l’appel Feign explicite `POST /utilisateurs/{id}/routine/regenerer` (si `ROUTINE_MS_URL` est correct), pas la publication RabbitMQ.

## 6. Feign : état réel

`service/RoutineIntegrationService.java` utilise `feign/RoutineServiceClient.java` avec :

- `@FeignClient(name = "routine-ms", url = "${ROUTINE_MS_URL:http://routine-ms:3001}")`.
- `GET /routines/user/{userId}`, `GET /routines/user/{userId}/conflicts`, `POST /routines/generate`.
- Aucun `@Configuration` de timeout, aucun `ErrorDecoder`, aucun `Retryer`, aucun circuit breaker Resilience4j (absent du POM).

Le découplage est donc **PARTIAL** : l’URL est configurable, ce qui permet de contourner Eureka, mais il n’y a ni résilience ni observabilité des appels. Les DTO de retour (`RoutineDTO`, `RoutineStepDTO`, `ConflitDTO`) doivent être alignés sur les réponses réelles de `routine-ms` (§3.2).

## 7. Eureka, Config Server, MySQL, MongoDB

### 7.1 Eureka

- `eureka-server` tourne sur 8761, `register-with-eureka=false`, `fetch-registry=false` : DONE pour le serveur.
- `gateway`, `profil-ms` (profil standard) et l’enregistrement manuel de `routine-ms` se déclarent auprès de `http://eureka-server:8761/eureka/`.
- `application.properties` du Gateway : `spring.cloud.gateway.discovery.locator.enabled=false` et `include-expression=false`. Les routes `lb://PROFIL-MS/**` et `lb://ROUTINE-MS/**` restent déclarées, mais le discovery locator global est coupé : à vérifier par un appel `curl http://localhost:9999/profil-ms/welcome`. `AGENT_HANDOFF.md` signale précisément ce symptôme. **BROKEN/PARTIAL**.
- `application-local.properties` de `profil-ms` : `spring.cloud.discovery.enabled=false`, ce qui désactive le client Eureka en local et force l’usage de `ROUTINE_MS_URL`. Cohérent, mais à documenter.

### 7.2 Config Server

- `config-server` démarre avec le profil `native` et `classpath:/config-repo`. Le dépôt contient les fichiers de configuration des services. **PARTIAL**.
- Aucun service ne définit `spring.application.name` ni `spring.config.import=optional:configserver:http://config-server:8888`. Le Config Server est donc démarré mais **inutilisé** par les clients : **BROKEN** du point de vue fonctionnel.
- Le endpoint `/actuator/health` du Config Server est scrappé par Prometheus alors que le POM n’inclut pas `micrometer-registry-prometheus` et que l’exposition est limitée à `health,info` (§9).

### 7.3 MySQL

- `docker-compose.yml` : image MySQL 8, base `profil_db`, `MYSQL_ROOT_PASSWORD=root`, ports `3307:3306` (local profil) et `3308:3306` (hôte compose) selon les fichiers lus ; à harmoniser car les deux valeurs divergent entre le compose racine et `application-local.properties`.
- `ddl-auto=update` : schéma dérivé du code, non versionné (pas de Flyway/Liquibase dans les POM). Risque de dérive en production.
- `org.hibernate.dialect.MySQL8Dialect` déprécié sur Hibernate 6.
- Aucune clé étrangère avec cascade, aucun index explicite, aucune contrainte d’unicité sur `email` (§3.1).

### 7.4 MongoDB

- `mongodb://mongo:27017/routine-db`, collection `routines`, `userId` unique et indexé : DONE pour le stockage courant.
- Ports `27017` exposés sur l’hôte sans authentification : voir §8.
- Un seul document par `userId` : pas d’historique des routines (§10).

## 8. Sécurité et exposition (faits backend, détail dans `SECURITY_AUDIT.md`)

| Fait | Fichier source | Impact |
|---|---|---|
| Aucun Spring Security dans `profil-ms` ; `@CrossOrigin(origins = "*")` sur les contrôleurs | `backend/profil-ms/src/main/java/.../controller/*.java`, POM | Le service est joignable en direct sur `8081` sans jeton : Gateway contournable. |
| Aucun guard/JWT dans `routine-ms`, port `3001` exposé | `backend/routine-ms/src/**`, `docker-compose.yml` | Idem ; `PUT/DELETE /routines/user/:userId` modifie/supprime les données d’autrui. |
| `PUT/DELETE /routines/**` = `authenticated()` seulement | `backend/gateway/src/main/java/.../SecurityConfig.java` | IDOR horizontal même via Gateway (§2.3). |
| `POST /utilisateurs`, `PUT/DELETE /utilisateurs/**`, `POST /analyses` = ADMIN-only alors que le frontend n’envoie pas de jeton | `SecurityConfig.java`, `frontend/src/lib/api.ts` | Actions UI inopérantes ; marquage trompeur (§9). |
| Swagger `permitAll()` sans route déclarée dans Gateway | `SecurityConfig.java`, `application.properties` | Surface d’attaque potentielle si une route est ajoutée sans revoir la matrice. |
| `issuer-uri=http://keycloak:8099/realms/SkinBeautyRealm`, JWK set à `http://keycloak:8099/...` | `backend/gateway/src/main/resources/application.properties` | Le nom d’hôte `keycloak` n’est résoluble que dans le réseau Compose. Si le Gateway doit valider des jetons émis depuis le navigateur, l’URL d’émission vue par le client doit rester cohérente (voir `SECURITY_AUDIT.md`). |
| `spring.security.oauth2.resourceserver.jwt.audiences` absent | idem | Aucune vérification d’audience : un jeton d’un autre client du realm peut être accepté. |
| Secrets en clair (`root/root`, `guest/guest`, `admin/admin`, mots de passe Keycloak) | `docker-compose.yml`, `SkinBeautyRealm-realm.json`, properties | Voir `SECURITY_AUDIT.md`. |

## 9. Monitoring, tests et CI

### 9.1 Prometheus / Grafana

`backend/monitoring/prometheus.yml` déclare 4 jobs :

| Job | Cible | Verdict |
|---|---|---|
| `skinbeauty-gateway` | `gateway:9999/actuator/prometheus` | PARTIAL : actuator présent, mais exposition `health,info` seulement et pas de `micrometer-registry-prometheus` dans le POM → endpoint 404. |
| `skinbeauty-profil` | `profil-ms:8081/actuator/prometheus` | PARTIAL : idem. |
| `skinbeauty-eureka` | `eureka-server:8761/actuator/prometheus` | BROKEN : exposition limitée à `health,info`, registry Prometheus absent du POM. |
| `skinbeauty-config` | `config-server:8888/actuator/prometheus` | BROKEN : idem. |
| `routine-ms` | — | MISSING : aucun job dans `prometheus.yml`. |

`backend/monitoring/grafana/dashboards/dashboard.yml` est un **provider** de dashboards, pas un dashboard : 0 fichier `*.json` de dashboard dans l’arbre. **MISSING**.

### 9.2 Tests

| Module | Tests présents | Verdict |
|---|---|---|
| `config-server` | `ConfigServerApplicationTests.contextLoads()` | PARTIAL : test vide, vérifie seulement le démarrage du contexte. |
| `eureka-server` | `EurekaServerApplicationTests.contextLoads()` | PARTIAL : idem. |
| `gateway` | `GatewayApplicationTests.contextLoads()` | PARTIAL : idem, aucun test de matrice d’autorisation. |
| `profil-ms` | `ProfilMsApplicationTests.contextLoads()` | PARTIAL : idem, aucun test de service/repository/contrat Feign. |
| `routine-ms` | 0 fichier `*.spec.ts` | MISSING. |
| `frontend` | 0 test | MISSING. |

Total : **4 tests `contextLoads()` vides**, aucun test métier, aucun test RabbitMQ, aucun test d’intégration Gateway↔Keycloak, aucun test IDOR/401/403.

### 9.3 CI/CD

`.github/workflows/ci-cd.yml` :

- `actions/setup-node` avec `cache-dependency-path: backend/routine-ms/package-lock.json` alors que ce fichier n’existe pas dans le dépôt → échec ou cache ignoré selon la version de l’action.
- `npm ci` sur `backend/routine-ms` sans lockfile : commande invalide (`npm ci` exige `package-lock.json`). À remplacer par `npm install` ou à committer le lockfile.
- `continue-on-error: true` sur les étapes de build/test : les échecs ne bloquent pas le pipeline → **BROKEN** comme garde-fou.
- Aucune étape de test JUnit Spring, aucun test frontend, aucun scan de sécurité, aucun contrat OpenAPI.

## 10. Besoins mission — état factuel

Les identifiants M-xx reprennent `docs/audit/REQUIREMENTS_TRACEABILITY.md`.

| ID | Besoin | État | Preuve / écart |
|---|---|---|---|
| M-01 | Identité Keycloak via `sub` / `keycloakSubject` | MISSING | Aucun champ `keycloakSubject` dans `Utilisateur`, aucun mapping JWT→utilisateur dans `profil-ms`. Requiert migration + unicité. |
| M-02 | Endpoint `/api/v1/me/profile` | MISSING | Aucun contrôleur `/api/v1`, aucune extraction du `sub` depuis le `Jwt` dans Gateway. |
| M-03 | Typage d'utilisateur stable entre Java et règles NestJS | BROKEN | `.toLowerCase()` dans `UtilisateurService` vs comparaisons MAJUSCULES dans `rules-engine.ts`. |
| M-04 | Champ `analysisType` sur les analyses | PARTIAL | Ajouté dans `AnalyseCutanee.java` **non commité** ; absent de `HEAD`, de `AnalyseDTO` et du contrat Node. |
| M-05 | Champ `status` sur les analyses | MISSING | Aucun champ `status` dans l’entité ni le DTO. |
| M-06 | Marquage des alertes comme lues | MISSING | `Alerte` n’a ni `isRead` ni endpoint `PUT /alertes/{id}/read`. |
| M-07 | Historique des routines | MISSING | Un seul document Mongo par `userId` ; aucun endpoint `/routines/user/:userId/history`. |
| M-08 | Suivi journalier des étapes | MISSING | Aucun modèle `ExecutionJournaliere`, aucun endpoint de suivi. |
| M-09 | Pagination des listes | MISSING | `findAll()` sans `Pageable` sur les repositories Java ; pas de `limit/offset` dans les contrôleurs NestJS. |
| M-10 | DTO d’intégration alignés Java ↔ Node | PARTIAL | DTO présents des deux côtés mais noms de champs divergents (`analysisType` vs `skinType`, `product` vs `step`, …). |
| M-11 | Transactions JPA sur les opérations multi-entités | MISSING | Aucun `@Transactional` sur `UtilisateurService`/`AnalyseService`. |
| M-12 | Index base de données | PARTIAL | `userId` unique/indexé côté Mongo ; aucune annotation `@Index` sur les FK MySQL. |
| M-13 | Logs structurés corrélés | MISSING | Pas de MDC/correlation ID, `application.properties` sans `logging.pattern.*` structuré. |
| M-14 | Tests JUnit (backend Java) | PARTIAL | 4 `contextLoads()` vides seulement. |
| M-15 | Tests Jest (routine-ms/frontend) | MISSING | 0 test. |
| M-16 | Messaging RabbitMQ fiable de bout en bout | BROKEN | Exchange par défaut vs `skinbeauty.exchange`, converter listener manquant, binding non commité (§5). |
| M-17 | Matrice d’autorisation complète | BROKEN | `PUT/DELETE /routines/**` en `authenticated()` (§2.3, §8). |
| M-18 | Observabilité active | BROKEN | 2 cibles Prometheus sur 4 inopérantes, pas de job `routine-ms`, 0 dashboard (§9.1). |
| M-19 | CI bloquante | BROKEN | `continue-on-error: true`, `npm ci` sans lockfile (§9.3). |
| M-20 | Secrets hors dépôt | MISSING | Mots de passe en clair dans compose/properties/realm (§8). |

Légende : **DONE** = 0 besoin sur 20 entièrement vérifié de bout en bout ; **PARTIAL** = 5 ; **BROKEN** = 7 ; **MISSING** = 8. Ce comptage est une lecture factuelle de l’état de l’arbre au 2026-11-19, pas une validation de recette.

## 11. Anomalies priorisées

| Priorité | Anomalie | Impact | Correctif proposé |
|---|---|---|---|
| P0 | `PUT/DELETE /routines/**` accessibles à tout utilisateur authentifié (Gateway) | IDOR horizontal, suppression de la routine d’autrui | Remplacer par `.hasAnyRole("USER","ADMIN")` + vérification d’ownership dans `routine-ms` à partir du `sub`. |
| P0 | Gateway contournable : `profil-ms:8081` et `routine-ms:3001` exposés sans sécurité | Contrôle d’accès inexistant | Ajouter Spring Security/resource server dans `profil-ms`, guard JWT dans `routine-ms`, lier les ports à `127.0.0.1` dans Compose. |
| P0 | RabbitMQ : exchange par défaut vs `skinbeauty.exchange`, converter du listener absent, binding non commité | Analyse→routine et conflits→profil non livrés | Publier explicitement sur l’exchange avec routing key, committer le binding, configurer un conteneur JSON cohérent, ajouter un test d’intégration. |
| P0 | Typage utilisateur minuscule vs règles majuscules | Aucune règle de routine ne s’applique | Normaliser en enum MAJUSCULE partagée (ou adapter le moteur), ajouter un test de génération. |
| P1 | Config Server démarré mais inutilisé (`spring.application.name` / `spring.config.import` absents) | Configuration dupliquée et dérive | Ajouter les propriétés manquantes dans les 4 services Spring, versionner les profils. |
| P1 | Discovery locator du Gateway désactivé alors que des routes `lb://` existent | Routes `/profil-ms/**`, `/routine-ms/**` potentiellement mortes | Tester `curl localhost:9999/profil-ms/welcome` ; soit réactiver le locator, soit supprimer les routes `lb://` au profit de routes explicites. |
| P1 | Prometheus : 2 cibles mortes, pas de job `routine-ms`, 0 dashboard | Aucune visibilité en production | Ajouter `micrometer-registry-prometheus` + exposition `prometheus` aux POMs, ajouter le job `routine-ms`, versionner au moins un dashboard JSON. |
| P1 | CI non bloquante (`continue-on-error`) et `npm ci` sans lockfile | Régressions non détectées | Committer `package-lock.json`, retirer `continue-on-error`, exécuter JUnit + Jest en étapes obligatoires. |
| P1 | Champs mission absents (`keycloakSubject`, `/me/profile`, `analysisType`, `status`, alertes lues, historique, suivi journalier, pagination) | Fonctions demandées non livrées | Suivre `docs/implementation/IMPLEMENTATION_ROADMAP.md` phase 2 et `docs/architecture/TARGET_ARCHITECTURE.md`. |
| P2 | DTO Java/Node divergents, pas de test de contrat | Réponses Feign désérialisées incorrectement | Alignement des DTO + test de contrat (JSON schema/OpenAPI). |
| P2 | `ddl-auto=update`, dialecte déprécié, pas de cascade/index | Dérive de schéma, performances, orphelins | Flyway/Liquibase, dialecte MySQLDialect, index sur FK, cascade explicite. |
| P2 | Secrets en clair et ports exposés | Voir `SECURITY_AUDIT.md` | Vault/`.env` non versionné, liaison des ports sur localhost, rotation des mots de passe. |

## 12. Ce qui est réellement DONE

Pour éviter tout marquage optimiste :

- **DONE** : démarrage des 5 services applicatifs via `docker-compose.yml` (sous réserve du realm monté et des variables d’environnement présentes) ; endpoints CRUD simples de `profil-ms` accessibles en direct sur `8081` ; endpoints CRUD de `routine-ms` accessibles en direct sur `3001` ; enregistrement Eureka des services qui le déclarent ; présence d’un filtre JWT dans le Gateway pour les routes protégées ; health check `/health` de `routine-ms`.
- **N’est PAS DONE** : génération automatique de routine via RabbitMQ, remontée des conflits via RabbitMQ, actions du frontend vers le Gateway sans jeton, `/profil-ms/**` et `/routine-ms/**` via le discovery locator, métriques Prometheus, dashboards Grafana, tests métier, CI bloquante, identité Keycloak persistée, champs mission de la §10.

## 13. Recommandations d’ordre d’exécution

1. **P0 — Sécuriser et fiabiliser le socle** : ownership + matrice Gateway, direct-binding des ports, Spring Security/guard, RabbitMQ exchange/converter/binding, normalisation du type utilisateur. Porte de sortie : tests IDOR/401/403 + test de bout en bout `POST /analyses` → routine générée → conflit remonté.
2. **P1 — Rendre la plateforme observable et testable** : Config Server effectif, discovery ou routes explicites vérifiées, métriques actives, dashboard, CI bloquante avec lockfile et tests JUnit/Jest.
3. **P2 — Compléter le contrat mission** : `keycloakSubject`, `/me/profile`, `analysisType/status`, alertes lues, historique, suivi journalier, pagination, DTO alignés, transactions, index, logs structurés.
4. **P3 — Durcir la configuration** : secrets externalisés, schéma versionné, suppression des dualités de realm et du code mort, documentation des procédures de démarrage.

## 14. Documents de référence croisés

- `AGENT_HANDOFF.md` — état Git, anomalies P0/P1/P2, correctifs non commités.
- `GUIDE_PROJET.md` — cas d’usage, matrices documentées, limites connues.
- `docs/audit/REQUIREMENTS_TRACEABILITY.md` — légende des statuts et besoins M-01…M-20.
- `docs/architecture/TARGET_ARCHITECTURE.md` — cible `sub`/Keycloak, ownership, tool calling IA, observabilité.
- `docs/implementation/IMPLEMENTATION_ROADMAP.md` — phases 2/3 et tests de porte.
- `SECURITY_AUDIT.md` (ce dossier) — analyses de sécurité détaillées, matrice de risques et plan par phase.

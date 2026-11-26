# Durcissement sécurité — SkinBeauty

> Périmètre : environnement de **démonstration locale**. Ce document distingue ce qui est **en place** dans la configuration versionnée de ce qui reste **à faire valider par l'infra** avant toute manipulation de données de santé réelles. Aucun secret n'est reproduit ici : seuls les **noms** de variables sont indiqués. Voir aussi [`SETUP_AND_DEPLOYMENT.md`](SETUP_AND_DEPLOYMENT.md) et [`SECURITY_AUDIT.md`](SECURITY_AUDIT.md).

## 1. Secrets et configuration

**En place**

- `docker-compose.yml` ne contient plus aucun mot de passe en clair : toutes les valeurs sensibles sont des références `${VAR:?message}` lues depuis un `.env` racine non versionné.
- `.env.example` fournit uniquement des valeurs fictives `CHANGE_ME_*`, suffisantes pour `docker compose --env-file .env.example ... config --quiet`.
- `.gitignore` racine exclut `.env` et `.env.*` (sauf `.env.example`) ; la CI (`ci.yml`, `ci-cd.yml`) valide le compose avec `--env-file .env.example`, jamais avec des secrets réels.
- Variables requises (noms uniquement) : `MYSQL_DATABASE`, `MYSQL_ROOT_USERNAME`, `MYSQL_ROOT_PASSWORD`, `RABBITMQ_DEFAULT_USER`, `RABBITMQ_DEFAULT_PASS`, `KEYCLOAK_ADMIN_USERNAME`, `KEYCLOAK_ADMIN_PASSWORD`, `GRAFANA_ADMIN_USER`, `GRAFANA_ADMIN_PASSWORD`, `BILLING_WEBHOOK_SECRET`, `REDIS_PASSWORD`, `MINIO_ROOT_USER`, `MINIO_ROOT_PASSWORD`.
- `BILLING_WEBHOOK_SECRET` est injecté dans `profil-ms` : sans valeur, le webhook de facturation échoue fermé (`503`) au lieu d'accepter une signature non vérifiable.
- Variables optionnelles (noms uniquement) : `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_SUCCESS_URL`, `VITE_BFF_URL`, `VITE_BILLING_PROVIDER`, `VITE_GOOGLE_SSO_ENABLED`, `BFF_CORS_ORIGIN`, `AI_REDIS_URL`, `AI_REDIS_DB`, `AI_STORAGE_ENABLED`, `AI_STORAGE_ENDPOINT`, `AI_STORAGE_BUCKET`, `AI_STORAGE_ACCESS_KEY`, `AI_STORAGE_SECRET_KEY`. Leur absence conserve le comportement historique (sandbox, tokens mémoire, bouton Google désactivé, limiteur mémoire, pas de stockage d'image).

**Risques résiduels / à faire**

| Risque | État | Action requise |
|---|---|---|
| `backend/keycloak/SkinBeautyRealm-realm.json` contient encore des mots de passe de démonstration pour `alice`, `youssef` et `admin` | **OUVERT, fichier non modifié volontairement** | Remplacer les comptes de démonstration par des identités provisionnées (LDAP/fédération/import sécurisé) ; ne jamais importer ce realm tel quel en production. |
| `profil-ms` utilise le compte `root` MySQL | **OUVERT** | Créer un compte applicatif avec privilèges minimaux sur `profil_db` et injector son nom via `MYSQL_ROOT_USERNAME` renommé le cas échéant. |
| Keycloak démarre en `start-dev` (HTTP, pas de configuration de production) | **OUVERT** | Passer en `start` avec base externe, TLS et configuration de production. |
| Rotation des secrets | **À FAIRE** | Stocker les valeurs dans un gestionnaire (GitHub Secrets pour la CI, Vault/KMS en environnement), définir une fréquence de rotation et révoquer les anciennes valeurs. |
| Journaux | **À VÉRIFIER** | S'assurer qu'aucun secret ni jeton n'est journalisé (les logs AI n'émettent que méthode/chemin/statut/durée et `X-Request-Id`). |

## 2. TLS et HSTS

**État : non implémenté.** Tous les services sont exposés en HTTP clair sur `localhost` pour la démonstration ; le Gateway et Keycloak utilisent des URI internes `http://...` et aucun en-tête `Strict-Transport-Security` n'est émis par un proxy inverse.

**À faire valider par l'infra**

1. Terminer TLS (TLS 1.2 minimum, 1.3 recommandé) au niveau d'un reverse proxy unique ; rediriger HTTP → HTTPS.
2. Ajouter `Strict-Transport-Security: max-age=31536000; includeSubDomains` (ajouter `preload` seulement après validation du domaine) et une politique CSP adaptée à l'application.
3. Remplacer les URI `http://keycloak:8099/...` par des URI HTTPS publiques cohérentes avec l'émetteur des jetons ; aligner `SPRING_SECURITY_OAUTH2_RESOURCESERVER_JWT_ISSUER_URI`, `AI_JWT_ISSUER` et les origines autorisées.
4. Le réseau interne Docker peut rester en HTTP **uniquement** s'il est strictement privé ; toute traversée de réseau non fiable doit être chiffrée (mTLS si exigé).

## 3. Cookies et session navigateur

**En place**

- Authorization Code + PKCE (S256, `state`, vérificateur jetable) est le flux principal ; le flux ROPC reste désactivé par défaut (`VITE_ENABLE_ROPC_LOGIN=false`) et ne doit servir qu'à un test contrôlé.
- Sans `VITE_BFF_URL`, les jetons restent en mémoire : pas de `localStorage`, donc aucune persistance disque des jetons ; la session est perdue au rechargement (F5) et un XSS pourrait lire les jetons en mémoire.
- Avec `VITE_BFF_URL=/bff`, le service `backend/bff-service` reçoit les jetons après le callback PKCE puis les remplace par un identifiant de session opaque dans un cookie `HttpOnly; SameSite=Strict` (`Secure` quand `NODE_ENV=production`), TTL 1 h. Le refresh token ne revient jamais au navigateur ; un refresh silencieux est tenté auprès de Keycloak avant de renvoyer le JWT au frontend.

**À faire / risques résiduels**

- Le store BFF est une `Map` **en mémoire** : à migrer vers Redis avant toute exécution multi-instances (les sessions ne survivaient pas à un redémarrage du conteneur).
- Le PKCE reste réalisé dans le navigateur : le code d'autorisation et le jeton d'accès transitent donc encore par le JS. Un BFF « complet » déplacerait l'échange du code côté serveur et supprimerait le jeton d'accès du navigateur (utiliser le proxy `/bff/api/**` pour les appels).
- Ajouter une protection CSRF explicite (vérification d'origine en plus de `SameSite=Strict`) sur `POST /auth/session`, `POST /auth/logout` et le proxy.
- Valider le flux avec un realm Keycloak réel : le refresh silencieux et la révocation sont testés avec des mocks, pas avec une instance en ligne (`NEEDS_VALIDATION`).

## 4. Chiffrement au repos

**État : non implémenté.** Les volumes Docker (`mysql_data`, `mongo_data`, `redis_data`, `minio_data`, `prometheus_data`, `grafana_data`, `ollama_data`, `chroma_data`, `ai_data`) sont des répertoires hôte en clair. Les conversations IA persistantes (`/data/ai/conversations.sqlite3`), les objets MinIO et les fichiers de configuration ne sont pas chiffrés par l'application.

**À faire valider par l'infra (bloquant avant données réelles)**

| Mesure | État | Points à valider |
|---|---|---|
| Chiffrement des volumes au repos (LUKS/dm-crypt ou équivalent fourni par l'hébergeur) | **NON IMPLÉMENTÉ — validation infra requise** | gestion des clés (KMS/HSM), sauvegardes chiffrées, rotation, procédure de restauration, impact performance, responsabilités. |
| Chiffrement applicatif des champs sensibles (données de santé, pièces jointes, conversations) | **NON IMPLÉMENTÉ — validation infra + métier requise** | choix de l'algorithme, enveloppe encryption, clés par locataire, contexte AEAD, rotation et suppression effective. |
| Chiffrement des objets MinIO (SSE-S3/SSE-KMS) et des sauvegardes | **NON IMPLÉMENTÉ** | activer côté serveur après mise en place du KMS ; interdire les URL non signées. |
| Durée de rétention et droit à l'oubli | **À DÉFINIR** | purge des conversations, des images et des journaux ; documentation des flux de suppression. |

Tant que ces points ne sont pas validés, la plateforme doit rester sur des données fictives.

## 5. Exposition réseau

**En place (développement)** : BFF `8084`, MySQL `3308`, MongoDB `27017`, RabbitMQ `5672`/`15672`, Redis `6379`, MinIO `9000`/`9001`, Keycloak `8099`, Eureka `8761`, Config Server `8888`, profil-ms `8081`, routine-ms `3001`, Gateway `9999`, Prometheus `9090`, Grafana `3000`, frontend `8083`, Ollama `11434` et ai-service `8000` (profil `ai`). Les liaisons sont actuellement faites sur toutes les interfaces.

**À faire**

- En environnement partagé ou production, n'exposer publiquement que le reverse proxy/TLS et la gateway ; lier les ports restants à `127.0.0.1` ou les supprimer du compose et les laisser sur le réseau interne Docker.
- Ne jamais exposer MySQL, MongoDB, Redis, RabbitMQ, MinIO, Prometheus, Grafana, Eureka ou le Config Server sur Internet.
- Remplacer systématiquement les comptes par défaut (déjà externalisés dans `.env`) et vérifier les droits des consoles d'administration.
- Restreindre `management.endpoint.health.show-details=always` (gateway/profil-ms) aux réseaux d'administration ; `/health` de `routine-ms` est une réponse constante et ne prouve pas la disponibilité de MongoDB/RabbitMQ.
- Appliquer des règles de pare-feu et une segmentation réseau entre infrastructure, services métier et monitoring.

## 6. BFF et Gateway

**En place**

- `frontend/vite.config.ts` achemine désormais **tout** le trafic applicatif (`/api/**`, `/utilisateurs`, `/analyses`, `/alertes`, `/welcome`, `/routines`, `/health`) vers la gateway (`GATEWAY_TARGET`, par défaut `http://localhost:9999`). La route `/api/v1/ai` reste déclarée **avant** `/api` pour conserver la priorité de la route IA `order=0`.
- Seule exception : `/realms` vers Keycloak, nécessaire au flux PKCE navigateur ; `/bff` est prévu vers `http://localhost:8084`.
- La gateway valide le JWT et maintient une liste fermée d'issuers acceptés ; le CORS est limité à une liste d'origines explicite. Les services applicatifs revérifient le JWT en interne.

**Risques résiduels**

- Le BFF livré ne couvre que la restauration de session et le proxy `GET /api/**` ; les écritures passent encore par le JWT en mémoire (voir §3).
- La vérification de l'`audience`/`azp` n'est pas configurée explicitement sur la gateway : à ajouter avant production.
- Les ports directs des microservices restent exposés en développement : ils ne doivent pas être accessibles depuis le navigateur en production.
- Les appels inter-services circulent en HTTP interne : à protéger si le réseau n'est pas de confiance.

## 7. Limites de débit (限额)

**En place** : `ai-service` possède un limiteur à fenêtre glissante, **local au processus** par défaut ; le compose (profil `ai`) fournit `AI_REDIS_URL` vers le service `redis`, avec repli automatique en mémoire si le driver/Redis est indisponible. Les chemins concernés sont `/api/v1/ai/chat` et `/api/v1/ai/vision/analyze`, avec les variables `AI_RATE_LIMIT_*`. Les limites sont documentées dans [`ai-service/README.md`](../ai-service/README.md).

**À faire**

- Pas de limitation de débit à la gateway ni de quota par utilisateur global à ce jour : ajouter un filtre `RequestRateLimiter` de Spring Cloud Gateway adossé au service `redis` maintenant présent dans le compose (clé = `sub` ou IP, réponse `429`, en-têtes `Retry-After`).
- Ajouter des limites de taille de corps et de fréquence d'upload sur `/api/v1/ai/vision/analyze`, et des quotas MinIO par utilisateur.
- Activer la détection de force brute sur Keycloak et limiter les tentatives de `/token`.
- Monitorer les refus (`429`) et les pics de `ai_requests_total` une fois le scrape Prometheus mis en place.

## 8. Observabilité et alertes

- Les dashboards Grafana provisionnés (`services-runtime.json`, `rabbitmq.json`, `ai-service.json`) utilisent uniquement des métriques réellement exposées ou des panels texte indiquant leur source.
- Prometheus ne scrape ni RabbitMQ ni `ai-service` : aucun graphe n'est simulé. Voir les dashboards pour la marche à suivre.
- Aucune règle d'alerte n'est livrée. À prévoir après correction des sources : disponibilité des cibles, saturation JVM, croissance des files, taux d'erreurs 5xx et refus de limite.

## 9. Checklist go / no-go avant production

| Point | État |
|---|---|
| Secrets externalisés et `.env` ignoré | ✅ en place (démo) |
| Mots de passe du realm importé remplacés | ❌ à faire |
| TLS/HSTS en place | ❌ à faire valider par l'infra |
| BFF + cookies `HttpOnly; Secure; SameSite` | ⏳ livré et activable via `VITE_BFF_URL` ; store mémoire et validation Keycloak réelle à faire |
| Chiffrement au repos (LUKS + applicatif) validé par l'infra | ❌ à faire |
| Exposition réseau réduite à la gateway | ❌ à faire |
| Audience JWT vérifiée | ❌ à faire |
| Rate limiting distribué (Redis) | ⏳ partiel : IA branchée sur Redis avec repli mémoire ; gateway à faire |
| Scrape RabbitMQ/IA et alertes | ❌ à faire |
| Tests E2E Playwright en CI | ⏳ 5 specs et job CI ajoutés ; exécution navigateur non effectuée ici |

> Aucun élément de cette checklist ne doit être considéré comme validé par la simple présence d'un fichier de documentation : la validation finale incombe à l'infra et aux propriétaires des services.

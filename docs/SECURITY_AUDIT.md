# SECURITY_AUDIT — DeepSkyn / SkinBeauty

> État courant au 2026-11-26, fondé sur le code et les commandes réellement exécutées. Aucun secret n'est reproduit. Les statuts sont ceux de `docs/CDC_TRACEABILITY.md`.

## 1. Contrôles vérifiés (`IMPLEMENTED`)

| Domaine | Preuve exécutée |
|---|---|
| Authentification | PKCE S256 + `state` + expiration dans `frontend/src/lib/keycloak.ts` ; JWKS + `JwtTimestampValidator` + liste fermée d'issuers dans gateway et profil-ms ; AI fail-closed sans clé. |
| Identité stable | `sub` Keycloak → `keycloakSubject` ; plus aucun `userId` envoyé par le frontend ; `MeController`, `BillingController` et `AlerteV1Controller` résolvent l'identité depuis le JWT vérifié. |
| Isolation profil/routine | `CurrentUserService.assertOwnership` + guards NestJS ; `IdentitySecurityTests` (20) et `ownership.integration.spec.ts` (14). |
| Isolation conversations | filtre `owner_sub` sur toutes les requêtes SQLite ; 10 tests IDOR ; cascade + index. |
| Rôles | `KeycloakRoleConverter` ; CRUD `/utilisateurs/**` = admin dans la Gateway ; `/api/v1/admin/**` = `hasRole("admin")` ; `require_roles("admin")` pour ingestion RAG ; les rôles décodés côté frontend restent indicatifs. |
| Fichiers IA | `vision_service.py` : signature, dimensions, EXIF, 1–5 images, consentement. Les lectures sont désormais **bornées avant matérialisation** : nombre vérifié avant lecture, `size` déclaré contrôlé, puis lecture de `limite + 1` octet. `test_upload_limits.py` (4) prouve qu'aucun octet superflu n'est lu. |
| Prompt injection | `<untrusted_data>`, hiérarchie système, patterns FR/EN/AR, filtre de sortie, validation des citations ; 7 tests dédiés. |
| Contrat RabbitMQ | Les producteurs Java publient désormais sur `skinbeauty.exchange` avec `analyse_terminee_queue` / `profil_maj_queue` comme routing keys. `RabbitMQPublisherContractTests` (2) verrouille le contrat Java ↔ NestJS. Auparavant, la publication à 2 arguments utilisait l'exchange par défaut et perdait silencieusement les messages. |
| Facturation sandbox | Plans et montants côté serveur ; checkout crée uniquement `PENDING` ; activation seulement sur webhook `PAYMENT_SUCCEEDED` signé HMAC-SHA256 (`X-Webhook-Signature`, comparaison temps constant) ; `eventId` en clé primaire => rejeu sans effet ; montant/devise contrôlés ; annulation conserve l'accès jusqu'à `dateFin` ; secret vide = 503 (fail-closed). `BillingSecurityTests` (11) verts. |
| Entitlement | `GET /api/v1/billing/subscription` dérive `premium` d'un abonnement `ACTIVE` et non expiré. La page `/subscription` n'envoie que `planCode`, n'active rien localement et affiche un avertissement sandbox ; `subscription.test.tsx` (3). |
| Rate limiting IA | Limiteur par `sub` à fenêtre glissante sur `POST /chat` et `POST /vision/analyze` : 429 `RATE_LIMITED` avec `retry_after`, buckets indépendants, aucune clé `sub` dans les métriques, quotas ≥ 0 et interdiction de les désactiver en production. `test_rate_limit.py` (9). |
| Readiness IA | `/api/v1/ai/ready` renvoie 503 dès qu'Ollama est indisponible ; `/health` reste informatif. `test_readiness.py` (2). |
| Secrets / logs | aucun secret dans le dépôt ; `BILLING_WEBHOOK_SECRET` fourni par l'environnement ; Docker publish conditionné aux secrets GitHub ; middleware AI sans corps/PII ; audit log avec empreinte du `sub`. |
| Dépendances | `npm audit` ×2 et `pip-audit` bloquants dans `.github/workflows/ci.yml` ; aucun `continue-on-error` fonctionnel. |
| CI structurelle | `docker compose config --quiet` et `--profile ai config --quiet` validés localement et ajoutés au job Docker ; JDK 17 aligné sur les POM et images Temurin ; commentaire du job Docker corrigé (3 images applicatives buildées, pas « toutes »). |

## 2. Risques ouverts

| Risque | État | Localisation | Action restante |
|---|---|---|---|
| Identifiants de démonstration versionnés (MySQL/RabbitMQ/realm) | `MISSING` | `docker-compose.yml`, `application.properties`, realm Keycloak | injecter des secrets via environnement/vault, désactiver les comptes démo avant toute exposition |
| Ports hôte largement ouverts | `MISSING` | `docker-compose.yml` | limiter la liaison à `127.0.0.1` et n'exposer que la Gateway |
| Absence de TLS/HSTS | `MISSING` | Gateway + reverse-proxy | certificat + redirection HTTPS + en-têtes HSTS |
| Rate limiting non distribué | `PARTIALLY_IMPLEMENTED` | `ai-service/app/core/rate_limit.py` | état en mémoire par processus : passer à un store partagé (Redis) avant multi-instances |
| Quotas IA non différenciés par plan | `PARTIALLY_IMPLEMENTED` | `AI_RATE_LIMIT_*`, `BillingService` | lier les quotas à l'entitlement serveur (Standard vs Premium) |
| Détection injection regex seule | `PARTIALLY_IMPLEMENTED` | `safety_service.py` | modération/règles versionnées complémentaires |
| Tokens en mémoire (F5 = déconnexion) | `PARTIALLY_IMPLEMENTED` | `use-auth.ts`, `keycloak.ts` | session restore silencieuse ou BFF/cookies HttpOnly |
| ROPC legacy activable | `NEEDS_VALIDATION` | `VITE_ENABLE_ROPC_LOGIN` | désactiver en production, documenter |
| Proxy Vite contournant la Gateway | `NEEDS_VALIDATION` | `vite.config.ts` | réserver au développement, documenter |
| Health `DEGRADED` = 200 sur `/health` | `PARTIALLY_IMPLEMENTED` | `router.py::health(strict=false)` | utiliser `/ready` dans l'orchestrateur ; `strict=true` en production |
| Stockage images privé absent | `MISSING` | pas de bucket/URL signée | volume chiffré ou objet storage + URLs signées |
| Fournisseur de paiement réel | `NEEDS_VALIDATION` | sandbox HMAC uniquement | configurer un provider externe et valider ses événements réels |
| Google OAuth / reset / vérification email | `MISSING` | Keycloak IdP + SMTP non configurés | fournir configuration et valider les parcours |
| `<html lang="en">` et navigation mobile absents | `PARTIALLY_IMPLEMENTED` | `__root.tsx`, `Navbar.tsx` | i18n et menu mobile |
| Exécution GitHub Actions non vérifiée localement | `NEEDS_VALIDATION` | `.github/workflows/*.yml` | examiner un run live après le prochain push |

## 3. Scénarios de la mission — état

| Scénario | Statut |
|---|---|
| A ne lit pas le profil de B | `NEEDS_VALIDATION` (ownership présent, test cross-user explicite à ajouter) |
| A ne modifie pas la routine de B | `IMPLEMENTED` |
| A ne lit pas les conversations de B | `IMPLEMENTED` |
| A n'accède pas aux images de B | `NEEDS_VALIDATION` (pas de stockage d'image persistant) |
| Standard ne peut pas utiliser Premium | `PARTIALLY_IMPLEMENTED` (entitlement serveur sandbox prouvé ; quotas AI non appliqués) |
| Utilisateur devient admin via requête | `NEEDS_VALIDATION` (rôles issus du JWT signé, jamais du corps) |
| Paiement non confirmé n'active pas Premium | `IMPLEMENTED` dans le sandbox (`checkout` = `PENDING`, webhook obligatoire) ; `NEEDS_VALIDATION` avec un provider réel |
| Webhook invalide ne modifie pas l'abonnement | `IMPLEMENTED` (401, aucune écriture ; `BillingSecurityTests`) |
| Webhook rejoué sans effet | `IMPLEMENTED` (`eventId` idempotent) |
| Anonyme sur endpoint privé | `PARTIALLY_IMPLEMENTED` |
| Fichier dangereux téléversé | `IMPLEMENTED` côté IA, lecture bornée incluse |
| Instruction RAG contournant le chatbot | `IMPLEMENTED` (regex, limites documentées dans `docs/AI_AUDIT.md`) |

## 4. Correctifs P0 depuis le premier audit

| Correctif | Preuve |
|---|---|
| Exchange RabbitMQ explicite côté producteurs Java | `mvn -B test` profil-ms : 51 tests, 0 échec, dont 2 tests de contrat |
| Lecture upload bornée avant validation | `python -m pytest -q` : 179 tests, 0 échec, dont 4 tests de limites |
| Sandbox de facturation signé/idempotent | `BillingSecurityTests` : 11 tests, 0 échec |
| `/ready` IA | `test_readiness.py` : 2 tests, 0 échec |
| CI Compose AI + JDK 17 | `docker compose ... config --quiet` (profil par défaut et AI) exécutés avec succès |
| Traçabilité courante | `docs/CDC_TRACEABILITY.md` régénérée depuis le code et les tests exécutés |

# BACKEND_AUDIT — DeepSkyn / SkinBeauty

> Audit du code réel, Phase 1 le 2026-11-26 puis consolidé le 2026-11-26 après implémentation. Ce document complète `docs/audit/BACKEND_AUDIT.md` (statuts historiques `DONE/PARTIAL` convertis ici vers les statuts exigés par la mission).
> Preuves courantes : `mvn -B test` sur 4 services (**78 tests Java**), `npm test` sur routine-ms (**67 tests**) et le BFF (**10 tests**), `npm test` frontend (**76 tests**), `python -m pytest -q` (**203 tests**) : **434 tests, 0 échec**. Les chiffres de Phase 1 (48 Java, 164 Pytest) et les jalons 51/53/63/61/179 sont antérieurs aux ajouts décrits dans `docs/IMPLEMENTATION_PLAN.md`. Détail : `docs/TEST_AUDIT.md`.

## 1. Services et persistance

| Service | Socle | Données | Rôle vérifié |
|---|---|---|---|
| `eureka-server` | Spring Boot 17 | — | Registry (2 tests) |
| `config-server` | Spring Boot 17 | — | Config centralisée (2 tests) |
| `gateway` | Spring Cloud Gateway | — | JWT Keycloak, allowlist d'issuers, rôles `user`/`admin`, route AI `order=0` (6 tests) |
| `profil-ms` | Spring Boot 17 + JPA | MySQL `utilisateurs`, `analyses`, `alertes`, abonnements et paiements | Identité `sub`, profil, analyses, alertes, RabbitMQ, facturation sandbox et Stripe mocké, Flyway/fallback (68 tests) |
| `routine-ms` | NestJS + TypeORM | MongoDB | Génération/historique de routines, ownership, progression, ajout/suppression d'étapes (67 tests) |
| `bff` | NestJS | sessions en mémoire | cookie opaque, refresh silencieux, proxy `GET /api/**` (10 tests) |
| `ai-service` | FastAPI | SQLite conversations + store vectoriel mémoire | Chat/RAG/vision `QUALITY_ONLY`, `/ready`, limiteur Redis optionnel, URLs signées (203 tests) |

Aucun Prisma, PostgreSQL, Cloud Storage ni Konnect dans le code : **déviation documentée** par rapport au CDC, conservation délibérée de l'architecture existante.

## 2. Identité et autorisation — preuves

- `MeController.java` : `/api/v1/me/profile` en `GET/POST/PATCH`, identité **uniquement** depuis le claim `sub` du JWT vérifié ; aucun `userId` accepté ; liaison JIT non destructive par email.
- `CurrentUserService.java` : résolution du `sub`, vérification `isAdmin` depuis `realm_access.roles`.
- `SecurityConfig.java` (profil-ms et gateway) : `JwtTimestampValidator` + `AllowedIssuersValidator` (liste fermée), JWT signé vérifié via JWKS, CORS restreint.
- `SecurityConfig.java` (gateway) : GET générique `user`/`admin` ; CRUD `/utilisateurs/**` = `admin` ; `/api/v1/admin/**` = `hasRole("admin")` ; `/utilisateurs/*/type-peau` et `/routines/*/regenerer` = propriétaire vérifié côté service.
- routine-ms : `CurrentUserGuard` + `OwnershipGuard` globaux ; tests `guards.spec.ts` et `ownership.integration.spec.ts`.
- AI : `get_auth_context` vérifie signature/exp/audience/issuer ; toutes les requêtes SQL filtrent `owner_sub` ; tests IDOR (10).

**Verdict** : `IMPLEMENTED` pour l'isolation profil/routine/conversation. Les rôles sont appliqués côté serveur, pas seulement côté frontend. Le scénario « A ne lit pas le profil de B » reste `NEEDS_VALIDATION` faute de test cross-user explicite (`docs/TEST_AUDIT.md`).

## 3. Parcours métier vérifiés

| Parcours | Statut | Preuve |
|---|---|---|
| Inscription + liaison profil | `IMPLEMENTED` | PKCE navigateur, `POST /me/profile` 201, `keycloakSubject` réel |
| Analyse créée / supprimée | `PARTIALLY_IMPLEMENTED` | CRUD réel mais valeurs saisies manuellement, aucun modèle d'analyse |
| Suivi temporel des analyses | `IMPLEMENTED` | axe basé sur `dateAnalyse`, tri explicite, `analysis-chart.test.ts` (2) |
| Routine AM/PM + historique | `IMPLEMENTED` | moteur déterministe, snapshots `REGENERATED`/`MANUAL_EDIT`, RabbitMQ |
| Personnalisation (ordre + progression) | `IMPLEMENTED` | `PUT .../steps`, `POST/DELETE .../steps`, `POST/GET .../progress` relus depuis MongoDB |
| Conflits d'ingrédients / alertes | `PARTIALLY_IMPLEMENTED` | 8 règles, DLQ + envelope + idempotence, alertes paginées/filtrées, suivi de lecture persistant et câblé côté client |
| Contrat RabbitMQ Java → NestJS | `IMPLEMENTED` | `skinbeauty.exchange` + routing keys explicites ; `RabbitMQPublisherContractTests` (2) |
| Chat IA persistant | `PARTIALLY_IMPLEMENTED` | SQLite par `sub`, archives, citations ; Ollama non validé en réel |
| Vision | `PARTIALLY_IMPLEMENTED` | contrôles qualité réels et lectures bornées, **aucun score ni diagnostic** |
| Abonnement / paiement / webhook | `PARTIALLY_IMPLEMENTED` | sandbox serveur : catalogue, checkout `PENDING`, webhook HMAC signé/idempotent, entitlement dérivé du JWT, annulation conservant l'accès ; `BillingSecurityTests` (11) et `StripeBillingTests` (7). UI `/subscription` branchée ; provider réel absent |
| Administration (hors CRUD utilisateurs) | `PARTIALLY_IMPLEMENTED` | `/api/v1/admin/billing/**` protégé par rôle et testé ; dashboard `/admin` avec KPI et listings réels, `-admin.test.tsx` (5) ; pas de logs ni de paramètres |

## 4. Défauts et risques

1. **Facturation réelle** : sandbox HMAC vérifiée et adaptateur Stripe testé avec `HttpClient` mocké ; compte Stripe TEST et webhook live absents. `NEEDS_VALIDATION` / P0 pour la production.
2. **Fournisseur de paiement réel** : `VITE_BILLING_PROVIDER=stripe` sans clés répond `503 PROVIDER_NOT_CONFIGURED` ; fournir `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_SUCCESS_URL`. `NEEDS_VALIDATION`.
3. **Cloud Storage** : URLs signées 1 h testées avec secret factice, stockage désactivé par défaut et bucket MinIO non provisionné. `PARTIALLY_IMPLEMENTED`.
4. **Migration de production** : Flyway V1–V3 ajoutés et `keycloak_subject` nullable pour migration non destructive ; exécution sur MySQL réel `NEEDS_VALIDATION`.
5. **Proxy Vite** : en développement, tout le trafic applicatif est désormais dirigé vers la Gateway (`/realms` reste une exception Keycloak, `/bff` vers le BFF si déployé) ; la défense en profondeur reste assurée par les services.
6. **Schémas d'erreur Java** : `ResponseStatusException` sans corps uniforme sur les contrôleurs historiques ; pas de contract test automatisé global. `PARTIALLY_IMPLEMENTED`.
7. **Observabilité** : `/health`, `/ready` et `/metrics` AI sans PII ; `/ready` testé (2 tests). 3 dashboards Grafana provisionnés et validés comme JSON ; scrape live non prouvé. `PARTIALLY_IMPLEMENTED`.
8. **Identifiants de démonstration et ports hôte larges** : `PARTIALLY_IMPLEMENTED` (secrets externalisés vers `.env`, valeurs réelles à injecter et ports à restreindre à la Gateway).

## 5. Conclusion

Le backend existant est **réel et testé** sur l'identité, le profil, les analyses, les routines, le contrat RabbitMQ et la facturation sandbox ; le frontend consume ces routes, y compris `/subscription` et les listings admin. Les trous restants portent sur la validation avec un fournisseur de paiement réel, l'administration large, les quotas IA par plan et la sécurisation de l'exposition réseau. Ils sont suivis dans `docs/IMPLEMENTATION_PLAN.md` et `docs/CDC_TRACEABILITY.md`.

# BACKEND_AUDIT — DeepSkyn / SkinBeauty

> Audit du code réel, Phase 1 le 2026-11-26 puis consolidé le 2026-11-26 après implémentation. Ce document complète `docs/audit/BACKEND_AUDIT.md` (statuts historiques `DONE/PARTIAL` convertis ici vers les statuts exigés par la mission).
> Preuves courantes : `mvn -B test` sur 4 services (**61 tests Java**), `npm test` sur routine-ms (**53 tests**), `npm test` frontend (**63 tests**), `python -m pytest -q` (**179 tests**). Les chiffres de Phase 1 (48 Java, 164 Pytest) sont antérieurs aux ajouts décrits dans `docs/IMPLEMENTATION_PLAN.md`. Détail : `docs/TEST_AUDIT.md`.

## 1. Services et persistance

| Service | Socle | Données | Rôle vérifié |
|---|---|---|---|
| `eureka-server` | Spring Boot 17 | — | Registry (2 tests) |
| `config-server` | Spring Boot 17 | — | Config centralisée (2 tests) |
| `gateway` | Spring Cloud Gateway | — | JWT Keycloak, allowlist d'issuers, rôles `user`/`admin`, route AI `order=0` (6 tests) |
| `profil-ms` | Spring Boot 17 + JPA | MySQL `utilisateurs`, `analyses`, `alertes`, abonnements et paiements | Identité `sub`, profil, analyses, alertes, RabbitMQ, facturation sandbox (51 tests) |
| `routine-ms` | NestJS + TypeORM | MongoDB | Génération/historique de routines, ownership, progression (53 tests) |
| `ai-service` | FastAPI | SQLite conversations + store vectoriel mémoire | Chat/RAG/vision `QUALITY_ONLY`, `/ready`, limiteur local (179 tests) |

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
| Personnalisation (ordre + progression) | `IMPLEMENTED` | `PUT .../steps`, `POST/GET .../progress` relus depuis MongoDB |
| Conflits d'ingrédients / alertes | `PARTIALLY_IMPLEMENTED` | 8 règles, DLQ + envelope + idempotence, alertes paginées/filtrées, suivi de lecture persistant et câblé côté client |
| Contrat RabbitMQ Java → NestJS | `IMPLEMENTED` | `skinbeauty.exchange` + routing keys explicites ; `RabbitMQPublisherContractTests` (2) |
| Chat IA persistant | `PARTIALLY_IMPLEMENTED` | SQLite par `sub`, archives, citations ; Ollama non validé en réel |
| Vision | `PARTIALLY_IMPLEMENTED` | contrôles qualité réels et lectures bornées, **aucun score ni diagnostic** |
| Abonnement / paiement / webhook | `PARTIALLY_IMPLEMENTED` | sandbox serveur : catalogue, checkout `PENDING`, webhook HMAC signé/idempotent, entitlement dérivé du JWT, annulation conservant l'accès ; 11 tests `BillingSecurityTests`. UI `/subscription` branchée ; provider réel absent |
| Administration (hors CRUD utilisateurs) | `PARTIALLY_IMPLEMENTED` | `/api/v1/admin/billing/**` protégé par rôle et testé ; listings branchés dans `/settings` (test de rendu admin absent), pas de logs ni de paramètres |

## 4. Défauts et risques

1. **Facturation réelle** : sandbox HMAC vérifiée, aucun fournisseur externe configuré. `NEEDS_VALIDATION` / P0 pour la production.
2. **Fournisseur de paiement réel** : page `/subscription` branchée sur la sandbox signée, mais aucun provider externe configuré. `NEEDS_VALIDATION` / P0 pour la production.
3. **Cloud Storage** : pas de stockage privé d'images ni d'URLs signées. `MISSING`.
4. **Migration de production** : `keycloak_subject` nullable pour migration non destructive ; entités billing sans migration SQL versionnée (`ddl-auto=update`). `NEEDS_VALIDATION`.
5. **Proxy Vite** : en développement, `/utilisateurs`, `/analyses`, `/alertes`, `/routines` contournent la Gateway ; la défense en profondeur reste assurée par profil-ms/routine-ms. À documenter comme usage dev uniquement.
6. **Schémas d'erreur Java** : `ResponseStatusException` sans corps uniforme sur les contrôleurs historiques ; pas de contract test automatisé global. `PARTIALLY_IMPLEMENTED`.
7. **Observabilité** : `/health`, `/ready` et `/metrics` AI sans PII ; `/ready` testé (2 tests). Cibles Prometheus et dashboards historiques non validés. `PARTIALLY_IMPLEMENTED`.
8. **Identifiants de démonstration et ports hôte larges** : `MISSING` (à injecter par secret et restreindre à la Gateway).

## 5. Conclusion

Le backend existant est **réel et testé** sur l'identité, le profil, les analyses, les routines, le contrat RabbitMQ et la facturation sandbox ; le frontend consume ces routes, y compris `/subscription` et les listings admin. Les trous restants portent sur la validation avec un fournisseur de paiement réel, l'administration large, les quotas IA par plan et la sécurisation de l'exposition réseau. Ils sont suivis dans `docs/IMPLEMENTATION_PLAN.md` et `docs/CDC_TRACEABILITY.md`.

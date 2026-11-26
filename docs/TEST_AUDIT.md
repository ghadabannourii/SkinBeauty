# TEST_AUDIT — DeepSkyn / SkinBeauty

> Audit initial de Phase 1, mis à jour le **26 novembre 2026** après la vague de complétion. Toutes les commandes ci-dessous ont été **exécutées localement** sur la branche courante ; aucun test n'a été désactivé, ignoré ou supprimé, aucun `continue-on-error` n'a été ajouté. Les éléments non exécutés ici sont explicitement marqués `NEEDS_VALIDATION`.

## 1. Résultats d'exécution réels

| Composant | Commande exacte | Résultat |
|---|---|---|
| Frontend | `npm test` (`vitest run --config vitest.config.ts`) | **14 fichiers / 76 tests OK** |
| Frontend typage | `npx tsc --noEmit -p tsconfig.json` | **OK** |
| Frontend lint | `npm run lint` | **OK**, 6 avertissements `react-refresh/only-export-components` préexistants (0 erreur) |
| Frontend build | `npm run build` | **OK** (client + SSR, arbre de routes régénéré avec `/admin`) |
| Frontend couverture | `npm run test:coverage` | **63,82 % statements / 56,77 % branches / 55,85 % fonctions / 66,89 % lignes** sur les 4 fichiers instrumentés par `vitest.config.ts` |
| routine-ms | `npm test` | **7 suites / 67 tests OK** |
| BFF | `npm test` (`jest --config jest.config.js`) | **2 suites / 10 tests OK** |
| BFF build | `npm run build` | **OK** |
| eureka-server | `mvn -B test` | **2 tests OK** |
| config-server | `mvn -B test` | **2 tests OK** |
| profil-ms | `mvn -B test` | **68 tests OK** |
| gateway | `mvn -B test` | **6 tests OK** |
| ai-service | `python -m pytest -q` | **203 tests OK** |
| Docker | `docker compose --env-file .env.example -f docker-compose.yml config --quiet` | **OK** (15 services ; avertissement `version` obsolète) |
| Docker profil AI | `docker compose --env-file .env.example -f docker-compose.yml --profile ai config --quiet` | **OK** (17 services) |
| Workflows CI | `ConvertFrom-Json` (dashboards) + PyYAML (`ci.yml`, `ci-cd.yml`) | **OK** |
| E2E navigateur | `npm test:e2e` (Playwright Chromium) | **NON EXÉCUTÉ ici — `NEEDS_VALIDATION`** |

**Total exécuté : 76 + 67 + 10 + (2 + 2 + 68 + 6) + 203 = 434 tests, 0 échec.**

Comparaison : la base initiale était de 356 tests (63 + 53 + 61 + 179). L'augmentation porte sur des tests réellement ajoutés : routines (14), frontend (13), BFF (10), profil-ms (17), IA (24).

Les avertissements Vitest (`configLoader: 'native'`, `__dirname`), Jest (logs `[Nest]`), Vite (chunks > 500 ko, import dynamique de `keycloak.ts`) et Compose (`version` obsolète) n'affectent pas le résultat.

## 2. Couverture et nature des suites

### Frontend (Vitest 5 / jsdom)

14 fichiers de test, dont les 9 historiques (`AiMarkdown.test.tsx`, `ChatPanel.test.tsx`, `use-auth.test.tsx`, `api.test.ts`, `analysis-chart.test.ts`, `pkce.test.ts`, `routine-order.test.ts`, `routine-progress.test.ts`, `onboarding.test.ts`) et les nouveaux `-admin.test.tsx`, `-subscription.test.tsx`, `keycloak.test.ts` et les tests ciblés des deux lots. Ils couvrent :

- le rendu Markdown sécurisé et le panneau de chat ;
- PKCE/ROPC, la normalisation du nom d'utilisateur, la restauration BFF derrière `VITE_BFF_URL` ;
- le client API, y compris `routineApi.addStep` / `deleteStep`, les PATCH de lecture des alertes, `meApi.updateProfile` et les clients billing/admin ;
- `/subscription` en modes sandbox et Stripe (redirection vers l'URL renvoyée par le serveur, aucune activation locale) ;
- `/admin` : KPI dérivés des endpoints réels, états vides, erreur 401 et masquage non-admin ;
- l'axe temporel des analyses, le tri/progression des routines, le schéma d'onboarding.

La couverture mesurée ne concerne que `api.ts`, `keycloak.ts`, `use-auth.ts` et `RequireAuth.tsx` : **elle ne prouve pas un taux global de 60 % sur tout le frontend**. Le seuil global reste `NEEDS_VALIDATION`. Non couvert ou partiel : parcours navigateur complet, quotas Premium côté IA, navigation clavier, responsive, erreurs sur toutes les pages.

### routine-ms (Jest / Supertest)

7 suites (dont la nouvelle `steps-mutation.integration.spec.ts`) : isolation d'identité, ownership, guards, historique, idempotence RabbitMQ, configuration Eureka et mutation des étapes (`POST`/`DELETE /routines/user/:userId/steps`, réindexation, recalcul des conflits, 401/403/400).

### BFF (Jest / Supertest)

2 suites / 10 tests : attributs du cookie (`HttpOnly`, `SameSite=Strict`, `Secure` en production), restauration après F5, refresh Keycloak réussi et échoué (sans token inventé), logout avec révocation best-effort, proxy `GET /api/**` avec 401 sans session et 502 si la gateway est indisponible. Keycloak et la gateway sont mockés : **le flux avec un realm réel reste `NEEDS_VALIDATION`**.

### Java (JUnit 5 / Maven)

`profil-ms` (68) : `IdentitySecurityTests` (20), `BillingSecurityTests` (11), `StripeBillingTests` (7 : checkout serveur, clé absente → 503, webhook valide/rejeu, signature invalide, montant incohérent), `AlertReadAndPaginationTests` (5), `AllowedIssuersValidatorTests` (3), `RabbitMQPublisherContractTests` (2), `RabbitMQReliabilityTests` (5), `ProfilMsApplicationTests` (5), `RoutineMsFallbackFactoryTests` et `RoutineMsResilienceConfigTests` (10). Gateway (6), eureka-server (2), config-server (2).

### ai-service (pytest)

203 tests, dont : persistance conversationnelle (5), IDOR conversations (10), vision (16), limites de téléversement (4), readiness (2), sécurité (21), prompt injection (7), outils (17), limitation de requêtes (9 + nouveaux tests Redis avec client factice), stockage signé (URL HMAC 1 h, éléments invalides refusés), schémas/endpoints/health. Les tests mockent Ollama via `tests/conftest.py` (`OLLAMA_ENABLED=false`) : **aucun appel modèle réel n'est effectué**.

## 3. Tests de sécurité exigés par la mission — état observé

| Scénario | Preuve trouvée | Statut |
|---|---|---|
| A ne lit pas le profil de B | `profil-ms/IdentitySecurityTests`, allowlist d'issuers du gateway | `NEEDS_VALIDATION` (test cross-user explicite à ajouter) |
| A ne modifie pas la routine de B | `routine-ms/ownership.integration.spec.ts` + nouveaux tests de mutation | `IMPLEMENTED` |
| A ne lit pas les conversations de B | `ai-service/tests/test_conversations_idor.py` | `IMPLEMENTED` |
| A n'accède pas aux images de B | contrat `QUALITY_ONLY` maintenu ; URLs signées 1 h testées avec secrets factices | `PARTIALLY_IMPLEMENTED` (stockage désactivé par défaut, bucket MinIO non validé) |
| Standard ne peut pas utiliser Premium | `BillingSecurityTests`, `test_rate_limit.py` | `PARTIALLY_IMPLEMENTED` (sandbox ; quotas IA non différenciés par plan) |
| Un utilisateur ne devient pas admin en modifiant une requête | `AllowedIssuersValidatorTests`, rôles Keycloak, test de rendu admin | `NEEDS_VALIDATION` avec Keycloak en ligne |
| Un paiement non confirmé n'active pas Premium | `checkoutNeActivePasPremium`, `webhookValideActivePremium`, `StripeBillingTests` | `IMPLEMENTED` dans le sandbox et avec HTTP Stripe mocké ; `NEEDS_VALIDATION` provider réel |
| Un webhook invalide ne modifie pas un abonnement | `signatureInvalide` (401, aucune écriture), signature Stripe HMAC mockée | `IMPLEMENTED` |
| Un webhook rejoué sans effet | `rejeuWebhookIgnore`, idempotence par event id Stripe | `IMPLEMENTED` |
| Un utilisateur non authentifié ne peut pas appeler les endpoints privés | guards backend, sécurité FastAPI, proxy BFF 401 sans session | `PARTIALLY_IMPLEMENTED` |
| Un fichier dangereux ne peut pas être téléversé | `test_vision.py`, `test_upload_limits.py` | `IMPLEMENTED` côté IA ; `NEEDS_VALIDATION` côté upload frontend |
| Une instruction RAG ne contourne pas le chatbot | `test_prompt_injection.py` (7) | `IMPLEMENTED` (limites documentées dans `docs/AI_AUDIT.md`) |
| Session conservée après F5 | 10 tests BFF avec mocks | `PARTIALLY_IMPLEMENTED` (flag `VITE_BFF_URL`, store mémoire, non validé avec Keycloak réel) |

## 4. Tests absents ou insuffisants (P1–P3)

1. **Paiement réel** : sandbox et adaptateur Stripe mockés ; aucun compte Stripe test ni webhook live.
2. **Administration (UC-62..72)** : test de rendu ajouté ; suspension, paramètres et logs toujours absents.
3. **Google OAuth / récupération / vérification email** : bouton et lien ajoutés, IdP et SMTP non configurés.
4. **Vision de bout en bout UI → API → persistance** : stockage signé testé en mémoire, bucket MinIO non provisionné ni validé.
5. **Dashboard et évolution** : axe temporel testé, états vides/erreur encore incomplets sur certaines pages.
6. **RAG ≥ 50 cas** : jeu doré porté à 50 cas ; seuils P@5 ≥ 0,700 / Refus ≥ 0,500 **non mesurés** sans Ollama/Chroma réels (`NEEDS_VALIDATION`).
7. **Ollama/Chroma réels** : aucun test d'intégration réel.
8. **Observabilité** : dashboards provisionnés et validés comme JSON ; scrape et alertes non prouvés.
9. **Rate limiting distribué** : client Redis factice prouve la clé partagée et le TTL ; pas de test d'intégration avec le service Redis du compose.
10. **E2E navigateur** : 5 specs / ~20 tests écrits, non exécutés ici (navigateurs et services Docker non disponibles).
11. **Flyway / circuit breaker** : tests unitaires du fallback et de la configuration OK ; validation sur MySQL réel et pannes Feign réelles `NEEDS_VALIDATION`.

## 5. Stabilité et dépendances externes

- Aucune suite ne nécessite Ollama, Chroma, MySQL, MongoDB, RabbitMQ, Redis, Stripe ou Keycloak en ligne.
- Les tests AI mockent Ollama et utilisent un faux client Redis ; les tests BFF mockent Keycloak et la gateway ; les tests Stripe mockent `HttpClient`.
- Les tests Java utilisent des mocks pour RabbitMQ/Eureka et `src/test/resources/application.properties` désactive Flyway avec `ddl-auto=create-drop`.
- Deux défauts de test détectés pendant l'intégration ont été corrigés **sans affaiblir les assertions** : stub Mockito imbriqué dans `StripeBillingTests.checkoutStripe`, puis assertions sur les noms de paramètres encodés et l'identifiant d'idempotence.

## 6. Conclusion

La base de tests est **verte et reproductible (434 tests, 0 échec)**. Les zones nouvellement couvertes sont la mutation des étapes de routine, la session BFF, le checkout et le webhook Stripe mockés, ledashboard admin, le limiteur Redis factice, les URLs signées, les migrations/fallback Resilience4j et les 50 cas du jeu doré RAG (sans métrique inventée). Les parcours encore non prouvés sont listés en §4 ; aucun statut `IMPLEMENTED` n'est revendiqué pour eux.

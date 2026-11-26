# TEST_AUDIT — DeepSkyn / SkinBeauty

> Audit initial de Phase 1, mis à jour le 2026-11-26 après implémentation. Aucune commande ci-dessous n'est une extrapolation : toutes ont été exécutées sur la branche courante. Aucun test n'a été désactivé, ignoré ou supprimé.

## 1. Résultats d'exécution réels

| Composant | Commande exacte | Résultat |
|---|---|---|
| Frontend | `npm test` (`vitest run --config vitest.config.ts`) | **12 fichiers / 63 tests OK** |
| Frontend typage | `npx tsc --noEmit -p tsconfig.json` | **OK** |
| Frontend lint | `npm run lint` | **OK**, 6 avertissements `react-refresh/only-export-components` préexistants (0 erreur) |
| Frontend build | `npm run build` | **OK** (client + SSR) |
| routine-ms | `npm test` (`jest --runInBand --config jest.config.js`) | **6 suites / 53 tests OK** |
| routine-ms build | `npm run build` | **OK** |
| routine-ms lint | `npm run lint` | **OK** |
| eureka-server | `mvn -B test` | **2 tests OK** |
| config-server | `mvn -B test` | **2 tests OK** |
| profil-ms | `mvn -B test` | **51 tests OK** |
| gateway | `mvn -B test` | **6 tests OK** |
| ai-service | `python -m pytest -q` | **179 tests OK** |
| Docker | `docker compose -f docker-compose.yml config --quiet` | **OK** (avertissement `version` obsolète) |
| Docker profil AI | `docker compose -f docker-compose.yml --profile ai config --quiet` | **OK** |

**Total exécuté : 63 + 53 + (2 + 2 + 51 + 6) + 179 = 356 tests, 0 échec.**

Les avertissements Vitest (`configLoader: 'native'`, `__dirname`), Jest (logs `[Nest]`) et Compose (`version` obsolète) n'affectent pas le résultat.

## 2. Couverture et nature des suites

### Frontend (Vitest 5 / jsdom)

12 fichiers de test, dont `AiMarkdown.test.tsx`, `ChatPanel.test.tsx`, `use-auth.test.tsx`, `api.test.ts`, `analysis-chart.test.ts`, `pkce.test.ts`, `routine-order.test.ts`, `routine-progress.test.ts`, `onboarding.test.ts` et `-subscription.test.tsx` (préfixe `-` pour ne pas être enregistré comme route par TanStack). Ils couvrent :

- le rendu Markdown sécurisé et le panneau de chat ;
- PKCE/ROPC, la normalisation du nom d'utilisateur et les sessions ;
- le client API, y compris les PATCH de suivi de lecture des alertes, `meApi.updateProfile` et les clients billing/admin ;
- la page `/subscription` : plans serveur, checkout avec `planCode` seul, annulation sans activation locale, état vide et avertissement sandbox ;
- l'axe temporel des analyses (dates réelles, aucun `J1..J7`) ;
- le tri et la progression des routines, le schéma d'onboarding.

Non couvert ou partiellement couvert : le parcours visuel complet dans un navigateur, les quotas Premium côté IA, le rendu des listings admin, les états de chargement/erreur sur toutes les pages, la navigation clavier et le responsive.

### routine-ms (Jest / Supertest)

6 suites : `routine-history.service.spec.ts`, `ownership.integration.spec.ts`, `guards.spec.ts`, `identity.service.spec.ts`, `eureka.config.spec.ts`, `event-envelope.spec.ts`. Couverture forte de l'isolation d'identité, de l'historique des routines et de l'idempotence RabbitMQ.

### Java (JUnit 5 / Maven)

`profil-ms` : `IdentitySecurityTests` (20), `BillingSecurityTests` (11), `AlertReadAndPaginationTests` (5), `AllowedIssuersValidatorTests` (3), `RabbitMQPublisherContractTests` (2), `RabbitMQReliabilityTests` (5), `ProfilMsApplicationTests` (5). Gateway : `AllowedIssuersValidatorTests` (2), `GatewayApplicationTests` (4).

### ai-service (pytest)

179 tests, dont : persistance conversationnelle (5), IDOR conversations (10), vision (16), limites de téléversement (4), readiness (2), sécurité (21), prompt injection (7), outils (17), limitation de requêtes (9), schémas/endpoints/health. Les tests utilisent des mocks HTTP : **aucun téléchargement de modèle Ollama n'est nécessaire**.

## 3. Tests de sécurité exigés par la mission — état observé

| Scénario | Preuve trouvée | Statut |
|---|---|---|
| A ne lit pas le profil de B | `profil-ms/IdentitySecurityTests`, allowlist d'issuers du gateway | `NEEDS_VALIDATION` (test cross-user explicite à ajouter) |
| A ne modifie pas la routine de B | `routine-ms/ownership.integration.spec.ts` | `IMPLEMENTED` |
| A ne lit pas les conversations de B | `ai-service/tests/test_conversations_idor.py` | `IMPLEMENTED` |
| A n'accède pas aux images de B | contrat `QUALITY_ONLY`, pas de stockage d'image persistant | `NEEDS_VALIDATION` |
| Standard ne peut pas utiliser Premium | `BillingSecurityTests` (entitlement serveur), `test_rate_limit.py` | `PARTIALLY_IMPLEMENTED` (sandbox ; limitation présente mais quotas non différenciés par plan) |
| Un utilisateur ne devient pas admin en modifiant une requête | `AllowedIssuersValidatorTests`, rôles Keycloak, test admin billing | `NEEDS_VALIDATION` |
| Un paiement non confirmé n'active pas Premium | `checkoutNeActivePasPremium`, `webhookValideActivePremium` | `IMPLEMENTED` dans le sandbox ; `NEEDS_VALIDATION` provider réel |
| Un webhook invalide ne modifie pas un abonnement | `signatureInvalide` (401, aucune écriture) | `IMPLEMENTED` |
| Un webhook rejoué sans effet | `rejeuWebhookIgnore` | `IMPLEMENTED` |
| Un utilisateur non authentifié ne peut pas appeler les endpoints privés | guards backend + sécurité FastAPI, tests partiels | `PARTIALLY_IMPLEMENTED` |
| Un fichier dangereux ne peut pas être téléversé | `test_vision.py`, `test_upload_limits.py` | `IMPLEMENTED` côté IA ; `NEEDS_VALIDATION` côté upload frontend |
| Une instruction RAG ne contourne pas le chatbot | `test_prompt_injection.py` (7) | `IMPLEMENTED` (limites documentées dans `docs/AI_AUDIT.md`) |

## 4. Tests absents ou insuffisants (P1–P3)

1. **Paiement réel** : sandbox vérifié, aucun provider externe configuré.
2. **Administration (UC-62..72)** : aucun test d'UI admin, de suspension, de paramètres ou de logs.
3. **Google OAuth / récupération / vérification email** : aucun test fonctionnel.
4. **Vision de bout en bout UI → API → persistance** : garde-fous vérifiés, mais pas de stockage d'image de santé.
5. **Dashboard et évolution** : axe temporel testé, états vides/erreur encore incomplets.
6. **RAG ≥ 50 cas** : jeu doré insuffisant.
7. **Ollama/Chroma réels** : aucun test d'intégration réel.
8. **Observabilité** : `/ready` et `/metrics` testés, dashboards/alertes non prouvés.
9. **Rate limiting distribué** : limiteur local et 9 tests 429 exécutés ; aucun store partagé entre instances ni quota différencié Standard/Premium.

## 5. Stabilité et dépendances externes

- Aucune suite ne nécessite Ollama, Chroma, Groq, PostgreSQL, RabbitMQ ou un fournisseur de paiement.
- Les tests AI mockent Ollama via `tests/conftest.py` avec `OLLAMA_ENABLED=false`.
- Les tests Java utilisent des mocks pour RabbitMQ/Eureka.
- Le seul bruit observé provient de la configuration Vite/Vitest, des logs Nest attendus et de l'attribut Compose `version` obsolète.

## 6. Conclusion

La base de tests est **verte et reproductible (356 tests)**. Les zones nouvellement couvertes sont la page d'abonnement et les clients billing, le profil persisté via `/me/profile`, la limitation IA par `sub`, la facturation sandbox, le contrat d'exchange RabbitMQ, les limites de lecture des uploads, le readiness IA, le suivi de lecture des alertes et l'axe temporel des analyses. Les parcours encore non prouvés sont listés en §4 ; aucun statut `IMPLEMENTED` n'est revendiqué pour eux.

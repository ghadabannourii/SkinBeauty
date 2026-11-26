# FOLLOWUP_AUDIT — vérification après la vague d’implémentation

> Établi le **26 novembre 2026** sur la branche `feat/final-validation` (commit `f12bc2c0` + correction `node_modules`).
> Ce document vérifie les affirmations circulant après la dernière vague, corrige les compteurs inexacts, recense ce qui est réellement généré et ce qui reste, puis donne la checklist exacte des secrets à placer dans `.env`.
> Aucun secret n’est reproduit : seuls les **noms** de variables et leur **source** sont indiqués.

## 1. Corrections des compteurs annoncés

Les chiffres ci-dessous ont été revérifiés par collecte/compte réelle dans l’arbre courant. Les chiffres « annoncés » proviennent du résumé circulant et **ne doivent pas être repris**.

| Élément | Annoncé | Vérifié | Méthode |
|---|---:|---:|---|
| Total des tests | ~434 | **434, 0 échec** | 76 frontend + 67 routine-ms + 10 BFF + 78 Java + 203 IA |
| Frontend | ~80 | **76** / 14 fichiers | `npx vitest list --config vitest.config.ts` |
| profil-ms | ~100 | **68** | `mvn -B test` |
| routine-ms | ~90 | **67** / 7 suites | `npm test` |
| ai-service | ~230 | **203** | `python -m pytest -q` |
| `tests/test_storage_service.py` | 196 | **7** | `pytest --collect-only -q tests/test_storage_service.py` |
| `StripeBillingTests.java` | 244 | **7** | nombre de `@Test` |
| `steps-mutation.integration.spec.ts` | 337 | **14** | nombre de `it(...)` |
| `-admin.test.tsx` | 174 | **5** | nombre de `it(...)` |
| Tests Resilience4j | 103 + 150 | **5 + 5 = 10** | nombre de `@Test` dans les deux classes |
| Fichiers modifiés depuis `68da31fe` | 23 410 | **23 398** puis **~144** après correction | `git diff --shortstat 68da31fe..HEAD` ; 23 254 fichiers appartenaient à `backend/bff-service/node_modules` |

La différence de 23 254 fichiers n’était **pas** du code : `backend/bff-service/node_modules/` avait été ajouté à l’index. Correction apportée dans cette branche :

- `git rm -r --cached backend/bff-service/node_modules` (fichiers conservés sur disque, aucune suppression de contenu de travail) ;
- `.gitignore` complété avec `node_modules/`, `dist/`, `build/`, `coverage/`, `.venv/`, `__pycache__/`, `*.pyc`, `.pytest_cache/` ;
- `git check-ignore -v` confirme la règle `.gitignore:11:node_modules/` ;
- `npm test` dans `backend/bff-service` rejoué après correction : **10 tests, 0 échec**.

## 2. Ce qui est réellement généré (vérifié)

| Élément | État | Preuve |
|---|---|---|
| Service BFF (`/bff/auth/session|login|logout|refresh`, cookie opaque, refresh silencieux, proxy) | `PARTIALLY_IMPLEMENTED` | 10 tests Jest verts ; store en mémoire, PKCE encore dans le navigateur |
| Jeu doré RAG | `PARTIALLY_IMPLEMENTED` | `golden_dataset.json` → `{"cases": 50}` ; Ollama/Chroma réels absents |
| URLs signées d’images (1 h) | `PARTIALLY_IMPLEMENTED` | `storage_service.py`, 7 tests avec secret factice ; MinIO désactivé par défaut |
| Limiteur Redis optionnel | `PARTIALLY_IMPLEMENTED` | `test_rate_limit_redis.py` avec client factice ; Redis réel non validé |
| Adaptateur Stripe | `PARTIALLY_IMPLEMENTED` | `StripeBillingService.java`, 7 tests mockés ; `503 PROVIDER_NOT_CONFIGURED` sans clés |
| Secrets externalisés | `PARTIALLY_IMPLEMENTED` | 3 modèles `.env.example`, `.env` gitignoré, compose en `${VAR:?...}` ; valeurs `root/root` et `guest/guest` restent comme repli local dans `application.properties` (surchargées par le compose) |
| Routage frontend | `IMPLEMENTED` (hors exceptions documentées) | `frontend/vite.config.ts` : tout le trafic applicatif vers la Gateway ; seules exceptions `/realms` (PKCE) et `/bff` (optionnel) |
| Ajout/suppression d’étapes de routine | `IMPLEMENTED` | 14 tests d’intégration, réindexation et recalcul des conflits |
| Dashboard admin | `IMPLEMENTED` | `routes/admin.tsx`, 5 tests de rendu, KPI dérivés d’endpoints réels |
| Flyway V1–V3 + Resilience4j | `PARTIALLY_IMPLEMENTED` | migrations versionnées et 10 tests de fallback ; `ddl-auto=validate` **uniquement** sous le profil `prod`, validation MySQL réelle `NEEDS_VALIDATION` |
| Dashboards Grafana | `PARTIALLY_IMPLEMENTED` | 3 JSON provisionnés et parsés ; scrape/alertes live `NEEDS_VALIDATION` |
| Specs Playwright | `NEEDS_VALIDATION` | 5 fichiers écrits, **non exécutés** ici |
| Chiffrement au repos | `NEEDS_VALIDATION` | procédures dans `SECURITY_HARDENING.md`, aucune preuve d’application |

La matrice complète reste `docs/CDC_TRACEABILITY.md` : 104 lignes — `IMPLEMENTED` 31, `PARTIALLY_IMPLEMENTED` 47, `MISSING` 18, `UI_ONLY` 2, `NEEDS_VALIDATION` 6.

## 3. Ce qui reste réellement (à ne pas promouvoir)

| Domaine | État | Condition de promotion |
|---|---|---|
| Webhook Stripe live, session Stripe réelle | `NEEDS_VALIDATION` | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, endpoint webhook en mode TEST |
| Google OAuth | `PARTIALLY_IMPLEMENTED` | IdP Google configuré dans Keycloak puis `VITE_GOOGLE_SSO_ENABLED=true` |
| Reset password / vérification email | `PARTIALLY_IMPLEMENTED` / `MISSING` | SMTP Keycloak pour le reset ; action verify-email à activer |
| Ollama + Chroma + seuils RAG P@5 ≥ 0,700 / Refus ≥ 0,500 | `NEEDS_VALIDATION` | modèles téléchargés, `--live` exécuté |
| MinIO / Redis réels | `NEEDS_VALIDATION` | buckets et credentials provisionnés, URLs et TTL vérifiés |
| Store BFF distribué | `PARTIALLY_IMPLEMENTED` | migration de la `Map` vers Redis |
| Playwright en CI | `NEEDS_VALIDATION` | exécution de `npm run test:e2e` sur la pile complète |
| Couverture frontend globale ≥ 60 % | `NEEDS_VALIDATION` | instrumentation de toute l’application (63,82 % mesurés sur 4 fichiers) |
| Flyway sur MySQL existant, pannes Feign réelles | `NEEDS_VALIDATION` | instance MySQL réelle et `routine-ms` arrêté |
| TLS/HSTS, chiffrement volumes, run GitHub live, publication Docker Hub | `MISSING` / `NEEDS_VALIDATION` | certificat, volumes chiffrés, secrets CI fournis |

## 4. Checklist exacte des secrets à récupérer puis à placer dans `.env`

Copier `.env.example` vers `.env` (fichier **gitignoré**, ne jamais le committer), puis remplacer chaque `CHANGE_ME_*`.

### Obligatoires (la compose échoue fermé sans eux)

| Variable | Source à contacter |
|---|---|
| `MYSQL_DATABASE` | Valeur de déploiement (nom de base, non secret) |
| `MYSQL_ROOT_USERNAME` | Vault / gestionnaire de secrets infra |
| `MYSQL_ROOT_PASSWORD` | Vault / gestionnaire de secrets infra |
| `RABBITMQ_DEFAULT_USER` | Vault infra (encoder `%40`, `%3A`, … dans l’URI AMQP si besoin) |
| `RABBITMQ_DEFAULT_PASS` | Vault infra |
| `KEYCLOAK_ADMIN_USERNAME` | Vault infra (bootstrap admin) |
| `KEYCLOAK_ADMIN_PASSWORD` | Vault infra |
| `GRAFANA_ADMIN_USER` | Vault infra |
| `GRAFANA_ADMIN_PASSWORD` | Vault infra |
| `BILLING_WEBHOOK_SECRET` | Secret HMAC partagé du webhook sandbox (échec fermé si vide) |
| `REDIS_PASSWORD` | Vault infra |
| `MINIO_ROOT_USER` | Vault infra |
| `MINIO_ROOT_PASSWORD` | Vault infra (≥ 8 caractères) |

### Optionnels (le laisser vide conserve le comportement historique)

| Variable | Source / effet |
|---|---|
| `STRIPE_SECRET_KEY` | Dashboard Stripe, **mode TEST** → *Developers → API keys*. Vide = sandbox, aucun appel Stripe. |
| `STRIPE_WEBHOOK_SECRET` | Dashboard Stripe, **mode TEST** → *Developers → Webhooks*, endpoint `POST /api/v1/billing/webhook/stripe`. Sans signature valide, aucun Premium. |
| `STRIPE_SUCCESS_URL` | URL de retour navigateur (défaut `http://localhost:8083/subscription`). |
| `VITE_BFF_URL` | Valeur de déploiement : `/bff` active la session `HttpOnly` ; vide = tokens mémoire. |
| `VITE_BILLING_PROVIDER` | `stripe` ou `sandbox` (défaut). Non secret. |
| `VITE_GOOGLE_SSO_ENABLED` | `true` uniquement après IdP Google configuré. Non secret. |
| `BFF_CORS_ORIGIN` | Origines autorisées à envoyer le cookie, séparées par des virgules. |
| `AI_REDIS_URL`, `AI_REDIS_DB` | Redis partagé pour le limiteur ; voir `ai-service/.env.example`. |
| `AI_STORAGE_ENABLED`, `AI_STORAGE_ENDPOINT`, `AI_STORAGE_BUCKET`, `AI_STORAGE_ACCESS_KEY`, `AI_STORAGE_SECRET_KEY` | Stockage objet signé ; la compose dérive déjà ces valeurs de `REDIS_PASSWORD` / `MINIO_*`, voir `ai-service/README.md`. |

Le service IA possède aussi ses propres variables (JWKS/RS256, modèles Ollama, limites) dans `ai-service/.env.example` ; le jeton HS256 n’y sert qu’aux tests en mémoire, la production exige RS256/JWKS.

## 5. Après ajout de `.env`

```bash
docker compose --env-file .env -f docker-compose.yml config --quiet
docker compose --env-file .env -f docker-compose.yml up --build -d
# variante IA :
docker compose --env-file .env -f docker-compose.yml --profile ai up --build
```

Les variables `VITE_*` sont injectées au **build** Vite : un `up --build` est obligatoire après modification. Ensuite seulement, promouvoir les éléments `NEEDS_VALIDATION` au fur et à mesure des preuves d’exécution, sans changer les statuts avant.

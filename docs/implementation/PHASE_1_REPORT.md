# Rapport de phase 1 — Audit et stabilisation

> **Date** : 2026-11-19 · **Portée** : phase 1 de `docs/implementation/IMPLEMENTATION_ROADMAP.md`
> **Règle appliquée** : aucun statut `DONE` sans preuve (code + persistance + test + doc). Aucune commande destructive (`git reset --hard`, `git clean`, `git checkout .`). Aucun lockfile supprimé. `frontend/src/routeTree.gen.ts` intact.

---

## 1. Fichiers créés

| Fichier | Raison |
|---|---|
| `docs/audit/FRONTEND_AUDIT.md` | Audit stack/routes/auth/API/pages (34 476 o) |
| `docs/audit/BACKEND_AUDIT.md` | Inventaire 5 services, endpoints, anomalies (33 657 o) |
| `docs/audit/SECURITY_AUDIT.md` | Matrice de risques, IDOR, plan de remédiation (25 521 o) |
| `docs/audit/AI_AUDIT.md` | État réel (système expert seul) + cible FastAPI/RAG/Vision (35 394 o) |
| `docs/audit/CI_CD_AUDIT.md` | Analyse de `ci-cd.yml` + cible `ci.yml` 6 jobs (24 748 o) |
| `docs/audit/REQUIREMENTS_TRACEABILITY.md` | Matrice 46 exigences (`docs/audit/` existait déjà, mis à jour) |
| `docs/architecture/TARGET_ARCHITECTURE.md` | Architecture cible et choix justifiés (16 269 o) |
| `docs/architecture/API_CONTRACTS.md` | Contrats existants + `/api/v1` proposés + RabbitMQ (37 242 o) |
| `docs/implementation/IMPLEMENTATION_ROADMAP.md` | Feuille de route 8 phases + modèle de rapport (12 875 o) |
| `docs/implementation/PHASE_1_REPORT.md` | Le présent rapport |
| `backend/routine-ms/.npmrc` | `legacy-peer-deps=true` (conflit amont documenté) |
| `backend/routine-ms/package-lock.json` | Lockfile manquant qui cassait `npm ci` en CI |
| `backend/routine-ms/eslint.config.mjs` | Configuration ESLint 9 plate pour rendre `npm run lint` exécutable |
| `backend/routine-ms/.gitignore` | Empêche `node_modules/`, `dist/`, `coverage/` d'être versionnés |

**9 documents d'audit/architecture/roadmap présents et vérifiés** (en-tête `2026-11-19` sur les 9).

---

## 2. Fichiers modifiés

| Fichier | Modification | Raison |
|---|---|---|
| `.github/workflows/ci-cd.yml` | PR sur `main` **et `develop`** ; 3 × `continue-on-error` supprimés ; `docker-push` dépend de `build-frontend` | La CI masquait les échecs Java/lint/frontend ; le push Docker pouvait partir sans frontend |
| `backend/profil-ms/src/test/java/.../ProfilMsApplicationTests.java` | `contextLoads()` vide remplacé par **5 tests JUnit/Mockito** | Le test démarrait Spring et échouait sur `UnknownHostException: mysql` hors Docker, sans aucune assertion |
| `backend/routine-ms/package.json` | Ajout de `eslint@^9` + `typescript-eslint@^8` (dev) ; script `lint` sans `--fix` | `eslint` n'était pas installé ; `--fix` modifiait le code en CI |
| `frontend/src/lib/api.ts` | Gestion 204/corps vide `apiFetch` ; `apiFetchText` ; JWT sur `utilisateurApi.delete` et `configApi.getWelcome` | `res.json()` levait une `SyntaxError` sur 204 ; 2 appels contournaient le JWT |
| `frontend/src/routes/analysis.tsx` | `selectedUserId` : `number` → `number \| null`, garde sur création | Suppression du `userId = 1` implicite |
| `frontend/src/routes/dashboard.tsx` | Idem + garde sur les 2 requêtes | Idem |
| `frontend/src/routes/routine.tsx` | Idem + `requireUserId()` sur 4 mutations/requêtes | Idem |
| `frontend/src/routes/settings.tsx` | Idem + garde sur `updateTypePeau` (retrait du `|| 1`) | Idem |
| `docs/audit/REQUIREMENTS_TRACEABILITY.md` | `M-01` → DONE, `M-14` → PARTIAL, preuves ajoutées sur `R-13`/`R-25`/`M-12`, synthèse 5/13/6/22/0 | Promotion uniquement sur preuve |

**Correctifs préexistants préservés, non modifiés** (état Git initial) :
`backend/profil-ms/.../config/RabbitMQConfig.java` (binding `conflit_detecte_queue`), `backend/profil-ms/.../entity/AnalyseCutanee.java` (`FetchType.EAGER`), `backend/routine-ms/src/config/eureka.config.ts` (`SERVICE_HOST`/`SERVICE_IP`). Ils sont désormais couverts par les tests JUnit pour les deux premiers.

---

## 3. Tests exécutés

| # | Commande (répertoire) | Résultat |
|---|---|---|
| 1 | `npm install --package-lock-only --ignore-scripts --no-audit --no-fund` (`backend/routine-ms`) | ❌ puis ✅ : `ERESOLVE` corrigé par `.npmrc` |
| 2 | `npm ci --ignore-scripts --dry-run --no-audit --no-fund` (`backend/routine-ms`) | ✅ lockfile valide |
| 3 | `npm ci --ignore-scripts --no-audit --no-fund` (`backend/routine-ms`) | ✅ 458 paquets installés |
| 4 | `npm run build` (`backend/routine-ms`) | ✅ `nest build` sans erreur |
| 5 | `npm run lint` (`backend/routine-ms`) | ✅ 0 erreur ESLint |
| 6 | `npx tsc --noEmit -p tsconfig.json` (`frontend`) | ✅ 0 erreur de type |
| 7 | `npm run build` (`frontend`) | ✅ build SSR TanStack Start (`dist/client`, `dist/server`) |
| 8 | `mvn test -B -q` (`backend/profil-ms`) | ❌ puis ✅ : `Tests run: 5, Failures: 0, Errors: 0, Skipped: 0` |
| 9 | `mvn test -B -q` (`backend/gateway`) | ✅ contexte démarré, 0 erreur |
| 10 | `mvn test -B -q` (`backend/eureka-server`) | ✅ 0 erreur |
| 11 | `mvn test -B -q` (`backend/config-server`) | ✅ 0 erreur |
| 12 | `git diff --check` | ✅ aucun whitespace error |

Environnement : Windows 11, Node 24.13.1, npm 11.8.0, Maven 3.9.11, JDK Temurin 21.0.13, MySQL host `mysql` non résolu hors Docker (d'où le retrait du `@SpringBootTest`).

---

## 4. Résultats

- **5 tests JUnit/Mockito réels** passent dans `profil-ms` (exchange `skinbeauty.exchange`, queue durable, binding de conflit, convertisseur JSON, `FetchType.EAGER`). Aucun `contextLoads()` vide dans ce service.
- **4 services Java** passent leurs tests (`profil-ms`, `gateway`, `eureka-server`, `config-server`) → la suppression des `continue-on-error` est sûre.
- **Frontend** : typage et build SSR OK après suppression des `userId=1`.
- **routine-ms** : `npm ci` reproductible, build et lint OK.
- **Couverture** : non mesurée en phase 1 ( JaCoCo/coverage.py/vitest config prévus phases 2+). Aucun chiffre de couverture n'est avancé.
- **Documents** : 9 fichiers, cohérence de la matrice vérifiée (5 + 13 + 6 + 22 + 0 = 46).

---

## 5. Problèmes rencontrés

1. **Lockfile absent + conflit de peer dependencies** : `npm ci` échouait sur `backend/routine-ms/package-lock.json` inexistant ; sa génération échouait avec `ERESOLVE` car `@golevelup/nestjs-rabbitmq@4.1.0` déclare `peer reflect-metadata@^0.1.0` alors que NestJS 10 résout `0.2.2`. **Décision** : `.npmrc` local `legacy-peer-deps=true`, sans changer aucune version de `package.json` ; déviation documentée dans `CI_CD_AUDIT.md`.
2. **Test Java structurellement cassé** : `@SpringBootTest` nécessitait le host Docker `mysql` → `UnknownHostException`. **Décision** : tests unitaires sans contexte Spring, plus rapides et avec assertions réelles.
3. **Erreur de compilation de test** : `Binding.ExchangeType` n'existe pas dans la version Spring AMQP utilisée → assertion retirée (le type direct est déjà vérifié via `DirectExchange`).
4. **`eslint` non installé** : le script `lint` référençait un binaire absent. **Décision** : ESLint 9 + config plate, `--fix` retiré pour ne pas muter le code en CI.
5. **PowerShell** : l'opérateur `&&` n'est pas accepté → commandes exécutées séparément (sans impact sur le code).
6. **Artefacts de build non suivis** : `node_modules/` et `dist/` apparus après `npm ci` → `.gitignore` local ajouté (rien supprimé).

---

## 6. Risques résiduels

| Risque | État | JUSTIFICATION / phase de traitement |
|---|---|---|
| Identité toujours par préfixe d'email (`use-auth.ts`), pas de `sub` | NON TRAITÉ | Phase 2 (champ `keycloakSubject` + `/me`) |
| ROPC en navigateur, pas de PKCE/BFF | NON TRAITÉ | Phase 2/7 — nécessite décision BFF/cookies HttpOnly |
| Aucun guard de route, pas de logout exposé | NON TRAITÉ | Phase 7 |
| `profil-ms`/`routine-ms` sans validation JWT, CORS `*` | NON TRAITÉ | Phase 2 (resource server / guards) |
| `ai-service/` inexistant (LLM, RAG, Vision, mémoire, tool calling) | NON TRAITÉ | Phases 3–6 |
| Pas de `ci.yml` à 6 jobs, pas de job AI, pas de scan sécurité | NON TRAITÉ | Phase 8 (`ci-cd.yml` seulement durci) |
| 3 `contextLoads()` vides restent (gateway/eureka/config) | NON TRAITÉ | Phase 2 (tests métier) |
| 0 test frontend/NestJS, 0 couverture mesurée | NON TRAITÉ | Phases 2/7 |
| Producteurs RabbitMQ sur exchange par défaut, pas de DLQ | NON TRAITÉ | Phase 2 |
| Prometheus : 2 cibles mortes, pas de job routine-ms, 0 dashboard | NON TRAITÉ | Phase 8 |
| Secrets en clair dans la configuration | NON TRAITÉ | Phase 8 |
| **Aucun commit effectué** : toutes les modifications restent non commitées | EN ATTENTE | Décision utilisateur requise avant tout `git add/commit` (AGENTS.md : ne pas réécrire l'historique publié sur Lovable) |

---

## 7. Vérification des régressions

| Contrôle | Commande | Constat |
|---|---|---|
| Intégrité du diff | `git diff --check` | ✅ aucun erreur |
| Typage frontend | `npx tsc --noEmit -p tsconfig.json` | ✅ inchangé après éditions |
| Build frontend | `npm run build` | ✅ SSR produit |
| Build + lint NestJS | `npm run build` / `npm run lint` (`routine-ms`) | ✅ OK |
| Tests Java | `mvn test -B -q` × 4 services | ✅ tous verts |
| Correctifs protégés | `git diff -- <3 fichiers>` | ✅ présents et non écrasés |
| Documents | `Get-ChildItem docs -Recurse -Filter *.md` | ✅ 9 fichiers, en-têtes conformes |
| Matrice | comptage des statuts | ✅ 46 exigences, somme cohérente |

**Conclusion** : la porte de sortie de la phase 1 est **ouverte**. Les erreurs critiques de compilation et de CI sont levées ; les risques résiduels listés ci-dessus sont explicites et non masqués. La phase 2 (backend métier : `keycloakSubject`, `/me`, ownership, tests) peut démarrer.

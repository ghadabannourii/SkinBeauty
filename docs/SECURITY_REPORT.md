# Rapport de sécurité — SkinBeauty / DeepSkyn

> **Date** : 2026-11-19
> **Périmètre** : authentification, autorisation, protection des données de santé, messagerie, surface d'attaque frontend et IA.
> **Règle appliquée** : une mesure n'est considérée comme effective que si le code est présent **et** couvert par un test exécuté. Aucun contrôle « décoratif » n'est compté comme une protection.
> **Références** : `docs/audit/SECURITY_AUDIT.md`, `docs/audit/REQUIREMENTS_TRACEABILITY.md`, `docs/implementation/PHASE_2_REPORT.md`.

---

## 1. Synthèse exécutive

| Domaine | État | Verdict |
|---|---|---|
| Identité dérivée du `sub` Keycloak | Implémenté + testé | ✅ **DONE** |
| Validation JWT côté backend | profil-ms (locale) + gateway ; routine-ms par propagation Feign | ✅ **DONE** (avec réserve de routage, §6) |
| Contrôle d'appartenance (IDOR horizontal) | Backend + garde UI | ✅ **DONE** |
| Séparation des privilèges (vertical) | Admin ne lit pas les données privées d'autrui | ✅ **DONE** (audit des exceptions manquant) |
| Stockage des tokens | Mémoire JS uniquement, **jamais `localStorage`** | ✅ conforme |
| CORS | Origines explicitement autorisées (plus `*`) | ✅ **DONE** |
| Fiabilité / traçabilité RabbitMQ | Envelope versionnée, `eventId`, DLQ, idempotence | ✅ **DONE** |
| OIDC Authorization Code + PKCE / BFF | Toujours ROPC | ❌ **RISQUE MAJEUR OUVERT** |
| Secrets de configuration | Valeurs en clair dans la configuration | ⚠️ **RISQUE OUVERT** |
| Chiffrement au repos / audit d'accès | Non implémenté | ⚠️ **RISQUE OUVERT** |

**Conclusion** : les violations critiques d'identité et d'appartenance identifiées lors de l'audit initial sont levées et couvertes par 13 tests JUnit + 22 tests Jest/Supertest. Le risque résiduel dominant est le **flux d'authentification ROPC** (M-11), qui doit migrer vers Authorization Code + PKCE avec un BFF avant toute mise en production réelle.

---

## 2. Authentification

### 2.1 Ce qui est en place

- Realm Keycloak `SkinBeautyRealm`, client public `skinbeauty-frontend`.
- `frontend/src/lib/keycloak.ts` : tokens conservés dans des variables module (mémoire), **aucune écriture dans `localStorage`/`sessionStorage`**.
- Refresh automatique avant expiration ; révocation du refresh token à la déconnexion.
- `Navbar.tsx` expose un bouton **LOGOUT** : `keycloakLogout()` puis `window.location.assign("/auth")`. Le rechargement complet garantit que toutes les instances de `useAuth()` et le garde de route repartent d'un état propre.
- La gateway (`SecurityConfig.java`) valide les JWT via le JWK Set URI et convertit `realm_access.roles` en `ROLE_*` (`KeycloakRoleConverter`, 4 tests).
- `profil-ms` est un **resource server OAuth2** : `SecurityConfig.java` valide localement le token (issuer + JWK), pas de décodage naïf. CORS restreint aux origines autorisées.

### 2.2 Identité : une seule source de vérité

`CurrentUserService.java` est le **seul** endroit où l'identité est résolue :

1. le `sub` du JWT vérifié est extrait ;
2. `UtilisateurRepository.findByKeycloakSubject(sub)` est appelé ;
3. si aucun profil n'est lié, une liaison JIT **non destructive** tente un matching par email, puis exige un choix explicite du phototype (`POST /api/v1/me/profile/link`) ;
4. **aucun `userId` fourni par le client n'est accepté comme preuve d'identité** ; le `userId=1` implicite a été supprimé de `dashboard.tsx`, `routine.tsx`, `analysis.tsx`, `settings.tsx`.

`routine-ms` ne duplique pas la validation JWT : `IdentityService` transmet le `Bearer` à `GET /api/v1/me/profile` via OpenFeign (`FeignAuthInterceptor`). Cela évite un secret partagé et garantit que les deux services voient la même identité.

### 2.3 Risque majeur restant : ROPC

Le flux actuel (`auth.tsx` → `login(username, password)`) est **Resource Owner Password Credentials** : le frontend collecte directement le mot de passe. Ce flux est déconseillé par OAuth 2.0 Security BCP et rend le client public capable de recevoir le secret de l'utilisateur.

**État** : M-11 reste `BROKEN`. Aucun PKCE, aucun BFF, aucun cookie HttpOnly. Les tokens en mémoire limitent l'exposition (pas de persistance disque) mais restent lisibles par tout script exécuté dans la page (XSS).

**Action requise avant production** : Authorization Code + PKCE avec BFF côté serveur détenant les tokens et exposant une session `HttpOnly; Secure; SameSite=Strict` au navigateur. Test E2E de login/logout/refresh à ajouter.

---

## 3. Autorisation

### 3.1 Horizontal (IDOR)

- `OwnershipGuard` (routine-ms) compare le `userId` du chemin **ou du corps** au `profileId` issu du `sub`. Si l'admin n'est pas propriétaire, il reçoit 403 : le rôle n'est pas un passe-partout.
- `findById` (Mongo `_id`) effectue une vérification d'appartenance **après** lecture, car l'ObjectId n'est pas un `userId`.
- profil-ms applique `CurrentUserService.requireOwned(...)` sur les contrôles legacy `UtilisateurController`, `AnalyseController`, `AlerteController`.
- Les nouveaux endpoints `/api/v1/alertes` et `/api/v1/me/profile` ne prennent **aucun** `userId` en entrée.
- Frontend : les sélecteurs d'utilisateurs des pages dashboard, routine, analysis et notifications ont été retirés ; notifications ne garde que la vue agrégée admin.

**Preuves** : 13 `IdentitySecurityTests`, 8 `guards.spec.ts`, 14 `ownership.integration.spec.ts` (401 sans jeton, 403 sur autrui, 200 sur soi, 403 sur `POST /routines/generate` avec `userId` étranger).

### 3.2 Vertical

- `GET /routines` est réservé aux admins (`@CurrentUserParam().admin`), testé 403/200.
- `getAll()` des alertes est explicitement autorisé pour le rôle admin dans le backend ; la vue agrégée frontend correspondante est donc légitime et documentée (M-20 `PARTIAL` uniquement pour l'absence d'audit des accès).
- `/routines/generate` peut être appelé par un admin **uniquement pour son propre profil** (pas pour un autre `userId`).

### 3.3 Suivi journalier & historique

Les 4 nouveaux endpoints (`/routines/user/:userId/history`, `/progress`, `/progress/summary`) portent le `userId` dans le chemin : ils sont donc couverts automatiquement par le garde global. Les tests HTTP vérifient 401/403/200, la validation de date (400) et le filtrage serveur par `userId`.

---

## 4. Protection des données

- **Journaux** : aucun token, mot de passe ni donnée de peau identifiable n'est journalisé par les services. Les logs de décision d'outils IA utilisent des identifiants techniques, pas de PII (17 tests `test_tools.py` vérifient l'absence de `sub` brut et de prompt dans l'audit ; 8 tests `test_health_metrics.py` vérifient l'absence de PII dans les métriques).
- **Requêtes bornées** : la pagination des alertes est plafonnée à 100 éléments et l'historique de routine à 100, ce qui limite l'extraction massive de données de santé.
- **Non destructif** : la liaison de profil, le marquage « lu » et l'archivage d'historique ne suppriment aucune donnée existante.
- **CORS** : remplacé par une liste d'origines explicites dans `profil-ms/config/SecurityConfig.java`.
- **Réserve** : les secrets (mots de passe MySQL, secret Keycloak, clés API éventuelles) restent en clair dans la configuration de démonstration. Aucun coffre ni variable d'environnement secrète n'est imposé en CI. À corriger avant déploiement.

---

## 5. Messagerie

- Exchange explicite `skinbeauty.exchange`, binding de `conflit_detecte_queue` (correctif préexistant préservé et testé).
- Enveloppe d'événement : `eventId` (UUID v4), `eventType`, `version`, `occurredAt`, `correlationId`.
- Idempotence : `AlerteConflitListener` vérifie `existsByEventId` avant insertion — une redelivery ne duplique pas l'alerte.
- Fiabilité : DLQ `conflit_detecte_dlq` via `skinbeauty.dlx`, politique de retry et `AcknowledgeMode` explicite.
- **Risque restant** : aucun outil de rejeu manuel des messages en DLQ ; une panne prolongée peut laisser des alertes non traitées sans alerte opérationnelle dédiée.

---

## 6. Surface frontend et contournements

- `RequireAuth.tsx` empêche le rendu de toute donnée privée tant que l'identité n'est pas résolue (états loading / login requis / onboarding).
- **Contournement de la gateway** : `frontend/vite.config.ts` proxifie `/api` directement vers `PROFIL_TARGET` et conserve d'anciens proxies directs vers les services. En développement, la gateway n'est donc pas sur le chemin : les contrôles qu'elle applique (rate limiting, filtrage global) ne sont pas exercés. Les backends appliquent leurs propres contrôles, donc l'accès non autorisé reste bloqué, mais la défense en profondeur est incomplète. **Phase 8**.
- Aucun test E2E Playwright : les 401/403 sont vérifiés en HTTP (Supertest) et en composant (RTL), pas dans un navigateur réel avec sessions Keycloak. **Phase 7/8**.

---

## 7. Surface IA

Le service `ai-service/` est **vérifié** : `python -m pytest -q` → **151 passed** historiquement, **160 passed** après la phase 10, 0 échec, 0 skip ; image Docker construite avec succès. Les contrôles suivants sont couverts par des tests exécutés (détail dans `docs/AI_EVALUATION_REPORT.md` et `docs/implementation/PHASE_10_REPORT.md`) :

- JWT vérifié (signature, `exp`, issuer, JWKS ou PEM), **échec fermé** sans clé, `AI_AUTH_ENABLED=false` interdit en `production` (10 tests `test_auth.py`, 12 `test_config.py`) ;
- identité = claim `sub` uniquement, `userId` rejeté même imbriqué dans un argument d'outil, IDOR conversationnel 403 sans fuite de contenu (10 tests `test_conversations_idor.py`) ;
- refus de diagnostic/prescription FR·EN·AR avant appel LLM, signaux d'alerte, disclaimer serveur idempotent, filtre de sortie (21 tests `test_safety.py`) ;
- prompt injection FR/EN/AR + RAG + sorties d'outils neutralisées, fuite de prompt système rejetée (7 tests `test_prompt_injection.py`) ;
- 7 outils read-only, JSON Schema, allowlist par rôle, audit sans PII, décision backend (17 tests `test_tools.py`) ;
- citations uniquement issues de chunks récupérés ; sans source, le service refuse sans appeler le LLM (28 tests `test_rag.py`) ;
- vision `QUALITY_ONLY`, consentement obligatoire, `detectedFeatures=[]`, `confidence=null` (12 tests `test_vision.py`).

**Risques IA résiduels** : aucun appel réel à Ollama/ChromaDB, vector store RAG en mémoire, conversations désormais persistées en SQLite mais **mono-instance** (sans rétention ni audit d'accès), embeddings de repli lexiques, RAG évalué sur seulement 8 cas (P@5 0,500 ; refus hors corpus 0,000 au seuil smoke-test). Le trafic IA traverse la Gateway avec double vérification JWT (Gateway puis `ai-service`), l'identity étant le `sub` du token. Le job `security` de la CI couvre `npm audit`/`pip-audit`, mais aucun scan de secrets ni test d'intrusion dynamique n'a été exécuté. Aucun statut `DONE` n'est revendiqué pour l'IA au-delà du socle FastAPI (M-03) et de la mémoire conversationnelle (M-07).

### 7.1 Remédiation des dépendances (2026-11-20, commit `5578e6d`)

Le job `Security` était initialement rouge sur 29 vulnérabilités npm (8 critiques). Il est désormais **vert** sur le run GitHub [`44638826563`](https://github.com/ghadabannourii/mini_projet/actions/runs/44638826563), sans assouplissement du job :

- **Frontend** : TanStack mis à jour, `zod@4.6.7`, `vitest@5.1.1`, `@vitest/coverage-v8@5.1.1` → `npm audit --audit-level=high` : **0 vulnérabilité** ; 11 tests toujours verts. `frontend/src/routeTree.gen.ts` (fichier généré, hors périmètre de modification) a été restauré à sa version git après régénération par le plugin.
- **routine-ms** : suppression de `eureka-js-client` (chaîne `request`/`form-data`/`qs` sans correctif) au profit d'un client Eureka natif `fetch` (5 tests, heartbeat et ré-enregistrement sur 404) ; migration vers **NestJS 11** (CommonJS conservé, contrairement à NestJS 12 ESM) + `@golevelup/nestjs-rabbitmq@7` ; override ciblé `glob@14` pour l'outillage CLI. Résultat : **0 vulnérabilité**, 49 tests verts, build/lint verts.
- **ai-service** : `pytest@9.0.3` + `pytest-asyncio@1.5.0` (la version 8.3.3 était affectée par `PYSEC-2026-1845`) → `pip-audit --strict` : **0 vulnérabilité**, 151 tests verts à l'époque, 160 après phase 10.

Le client Eureka natif conserve `SERVICE_HOST`/`SERVICE_IP`, applique un timeout de 5 s et un heartbeat de 30 s, et ne bloque pas le démarrage si Eureka est indisponible.

---

## 8. Registre des risques résiduels

| ID | Risque | Criticité | Recommandation |
|---|---|---|---|
| SEC-01 | ROPC sans PKCE/BFF | **Haute** | Authorization Code + PKCE, BFF avec cookies HttpOnly, E2E login/logout |
| SEC-02 | Secrets en clair dans la config | **Haute** | Variables d'environnement + coffre (Vault/SOPS), rotation des secrets de démo |
| SEC-03 | Pas de chiffrement au repos des images/données de peau | Moyenne | Volume chiffré ou stockage objet avec SSE, URLs signées courtes |
| SEC-04 | Contournement gateway en dev | Moyenne | Supprimer les proxies directs, tout passer par `:9999` |
| SEC-05 | Pas d'audit horodaté des accès admin exceptionnels | Moyenne | Table d'audit immuable + alerte sur consultation d'autrui |
| SEC-06 | DLQ sans rejeu ni alerte | Moyenne | Script de rejeu + métrique `dlq_depth` et alerte Prometheus |
| SEC-07 | Pas de E2E navigateur | Moyenne | Playwright : login, 401/403, onboarding, logout |
| SEC-08 | Dépendances non auditées en continu | **Faible (mitigé)** | Job `security` de `.github/workflows/ci.yml` (`npm audit`, `pip-audit`, dependency review) — **vert** sur `44638826563`, 0 vulnérabilité ; aucun scan de secrets/DAST |
| SEC-09 | Correctifs non fusionnés dans `main` | Information | Commités/poussés sur `backend+fastAPI` (`5578e6d`) ; fusion sur décision utilisateur, sans réécriture d'historique |

---

## 9. Preuves d'exécution

| Commande | Résultat |
|---|---|
| `mvn test -B -q` (`profil-ms`) | 28 tests, 0 échec |
| `mvn test -B -q` (`gateway`, `eureka-server`, `config-server`) | 4 + 2 + 2 tests, 0 échec |
| `npm test` (`routine-ms`, NestJS 11) | 49 tests, 0 échec |
| `npm run test:coverage` (`frontend`, Vitest 5) | 11 tests, 0 échec |
| `python -m pytest -q` (`ai-service`, pytest 9) | 151 tests historiquement, **160 après phase 10**, 0 échec |
| `npm run lint` (frontend + routine-ms) | 0 erreur |
| `npm audit --audit-level=high` (frontend + routine-ms) | 0 vulnérabilité |
| `pip-audit -r ai-service/requirements.txt --strict` | 0 vulnérabilité |
| GitHub Actions `44638826563` — 9 jobs | ✅ `success` (1 erreur Maven transitoire rejouée, documentée) |
| `git diff --check` | 0 erreur |

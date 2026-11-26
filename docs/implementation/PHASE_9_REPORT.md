# Rapport phase 9 — Durcissement E2E full-stack (inscription, PKCE, issuer, persistance)

> **Date** : 2026-11-26
> **Branche** : `fix/e2e-fullstack-hardening` (depuis `backend+fastAPI`, sans réécriture d'historique)
> **Règle appliquée** : aucun `DONE` sans code + persistance réelle + test automatisé + documentation. Aucune fonctionnalité simulée n'est présentée comme opérationnelle.

---

## 1. Périmètre

Reprendre les éléments générés mais non vérifiés de bout en bout, puis combler les écarts réels révélés par les tests en conditions réelles (navigateur + conteneurs + bases de données), sans remplacer l'architecture microservices existante.

---

## 2. Fichiers modifiés / créés

### Authentification et identité

| Fichier | Changement |
|---|---|
| `frontend/src/lib/keycloak.ts` | Authorization Code + PKCE (S256, `state`, verifier en `sessionStorage`, tokens en mémoire). ROPC conservé uniquement derrière `VITE_ENABLE_ROPC_LOGIN=true`. |
| `frontend/src/routes/auth.tsx` | Boutons « Se connecter / Créer un compte » branchés sur le flux PKCE réel. |
| `frontend/src/routes/auth-callback.tsx` | **Nouveau** : échange du code, validation `state`, redirection. |
| `frontend/src/lib/pkce.test.ts` | **Nouveau** : 6 tests du challenge/état PKCE. |
| `backend/keycloak/SkinBeautyRealm-realm.json` | `registrationAllowed`, `registrationEmailAsUsername`, redirect URIs/origins `5173` et `8083`, `defaultRoles: ["user"]`. |
| `frontend/src/hooks/use-auth.ts` | Événement `skinbeauty:profile-linked` : toutes les instances de `useAuth` rechargent le profil après une liaison JIT (le dashboard ne reste plus vide). |
| `frontend/src/hooks/use-auth.test.tsx` | **Nouveau test** : deux instances, liaison JIT, rechargement de la seconde instance. |

### Validation JWT multi-issuer (blocage réel)

| Fichier | Changement |
|---|---|
| `backend/profil-ms/.../security/AllowedIssuersValidator.java` | **Nouveau** : OU explicite sur une liste **fermée** d'issuers ; lit le claim `iss` brut (un `iss` absent doit donner 401, pas 500). |
| `backend/profil-ms/.../config/SecurityConfig.java` | `JwtDecoder` explicite : timestamp + liste d'issuers (signature JWKS inchangée). |
| `backend/profil-ms/src/main/resources/application.properties` | `skinbeauty.jwt.allowed-issuers` (interne `keycloak:8099` + navigateur `localhost:8099`) ; origines CORS `5173`/`5174` ajoutées. |
| `backend/gateway/.../AllowedIssuersValidator.java` | **Nouveau** : même liste fermée que profil-ms. |
| `backend/gateway/.../SecurityConfig.java` | `ReactiveJwtDecoder` explicite avec la même validation. |
| `backend/gateway/src/main/resources/application.properties` | `skinbeauty.jwt.allowed-issuers`. |
| `backend/{profil-ms,gateway}/src/test/.../AllowedIssuersValidatorTests.java` | **Nouveaux** : 3 + 2 tests (deux issuers acceptés, realm étranger et `iss` absent refusés, configuration vide refusée). |
| `ai-service/app/core/security.py` | `AI_JWT_ISSUER` accepte une liste séparée par virgules ; vérification OU explicite après décodage. |
| `ai-service/tests/test_auth.py` | **Nouveaux tests** : les deux issuers acceptés, un issuer inconnu refusé même avec allowlist. |

### Routine et onboarding

| Fichier | Changement |
|---|---|
| `frontend/src/routes/routine.tsx` | Drag-and-drop branché sur `PUT /routines/user/:id/steps` et progression serveur `POST/GET /routines/user/:id/progress`. |
| `frontend/src/lib/routine-order.ts` + `.test.ts` | **Nouveaux** : normalisation/validation de l'ordre (doublons et trous rejetés). |
| `frontend/src/lib/routine-progress.ts` + `.test.ts` | **Nouveaux** : mapping persistant `completedStepOrders` ↔ UI. |
| `backend/routine-ms/src/routines/routines.service.ts` + spec | Refus des `order` dupliqués/non consécutifs. |
| `frontend/src/routes/onboarding.tsx`, `frontend/src/schemas/` | **Nouveaux** : liaison JIT du profil via `/api/v1/me/profile`, champs réellement supportés uniquement. |
| `frontend/src/lib/api.ts` + `.test.ts` | `meApi.getProfile/createOrLink/updateProfile`, aucun `userId` deviné. |
| `frontend/src/lib/preferences.ts` | Préférences locales explicitement distinctes des données médicales persistantes. |
| `docker-compose.test-override.yml` | **Recréé** (fichier d'origine disparu) : MongoDB sans port hôte `27017` (conflit avec `backend-mongo-1`), Grafana en `3005`. |

---

## 3. Blocages réels trouvés et corrigés

1. **Issuer JWT incompatible** : un token obtenu par le navigateur porte `iss=http://localhost:8099/...` alors que les backends n'acceptaient que `http://keycloak:8099/...`. Avant correction : `profil-ms 401`, `routine-ms 401`. Forcer le `Host: keycloak:8099` côté proxy casserait les URLs de connexion Keycloak (vérifié : `action` absolue vers `keycloak:8099`, injoignable depuis le navigateur). Correction retenue : liste fermée d'issuers côté backend.
2. **Inscription Keycloak inactive / rôle par défaut** : `registrationAllowed` et le `defaultRoles` de l'import n'étaient pas effectifs sur l'instance en cours. Appliqués via Admin API de façon **non destructive** (aucun compte ni `keycloakSubject` supprimé) ; le rôle `user` a été ajouté au composite `default-roles-skinbeautyrealm`.
3. **CORS profil-ms** : la création de profil depuis Vite (`:5174`) renvoyait `403 Invalid CORS request`. Ajout des origines de dev à `skinbeauty.cors.allowed-origins`, image reconstruite ; la même requête renvoie ensuite `201`.
4. **Tableau de bord vide après liaison JIT** : chaque `useAuth()` ayant son propre état, le dashboard ne rechargeait pas le profil créé par `RequireAuth`. Corrigé par l'événement `skinbeauty:profile-linked` (test automatisé).
5. **Conflit de port MongoDB au rebuild** : le fichier d'override E2E avait disparu ; recréé pour rendre la restauration reproductible sans toucher aux volumes.

---

## 4. Preuves d'exécution

### Persistance réelle (script `sb_verify_phase2.py`, excuté contre la pile live)

```
PROFILE 200  id=5 camille.moreau@skinbeauty.tn typePeau=IV
PUT_STEPS 200
ORDER_PERSISTED [1, 2, 3, 4]
POST_PROGRESS 201
GET_PROGRESS 200
PROGRESS_PERSISTED [1] completed=False
RESTORE_OK [1, 2, 3, 4]
RESULT OK
```

### Issuer : avant / après

```
AVANT  Host localhost:8099 → iss=http://localhost:8099/realms/SkinBeautyRealm
       profil-ms 401 · routine-ms 401
APRÈS  Host localhost:8099 → profil-ms 200 · routine-ms 200 · Gateway 200
       Host keycloak:8099  → profil-ms 200 · routine-ms 200
```

### Parcours navigateur réel (Vite `http://localhost:5174`)

```
/auth → Keycloak /protocol/openid-connect/registrations
        (code_challenge_method=S256, state, redirect_uri=/auth-callback)
→ /auth-callback → /dashboard
POST /api/v1/me/profile  (avant correctif CORS) → 403
POST /api/v1/me/profile  (après rebuild)        → 201
  corps : {"id":15,"nom":"Test","prenom":"PKCE","email":"pkce.test@skinbeauty.tn",
           "typePeau":"III","keycloakSubject":"69c4400f-3b04-4dce-8aaf-24b6c80ab1e8"}
MySQL  profil_db.utilisateurs :
  15  Test  PKCE  pkce.test@skinbeauty.tn  III  69c4400f-3b04-4dce-8aaf-24b6c80ab1e8
```

### Régression complète (après tous les changements)

| Commande | Résultat |
|---|---|
| `npm test -- --run` (frontend) | **36/36** tests, 8 fichiers |
| `npx tsc --noEmit` (frontend) | `TSC_EXIT=0` |
| `npm run lint` (frontend) | **0 erreur**, 10 avertissements préexistants |
| `npm run build` (frontend) | `BUILD_EXIT=0` |
| `npm test` + `npm run build` (routine-ms) | **53/53** tests, 6 suites, build OK |
| `mvn -q test` (profil-ms) | `MAVEN_EXIT=0`, 38 tests, 0 échec |
| `mvn -q test` (gateway) | `MAVEN_EXIT=0` |
| `python -m pytest -q` (ai-service) | **155 passed** |
| `git diff --check` | `DIFFCHECK_EXIT=0` |

---

## 5. Résultats

- `R-01` (inscription email/mot de passe) : **BROKEN → DONE** — compte Keycloak réel créé dans le navigateur, profil lié en MySQL, tests PKCE.
- `R-12` (drag-and-drop) : **BROKEN → DONE** — ordre et progression relus depuis MongoDB après écriture, tests frontend/backend.
- `R-04` (onboarding) : **MISSING → PARTIAL** — liaison JIT réelle du seul sous-ensemble persistant (`nom`, `prenom`, `typePeau`) ; questionnaire 9 étapes, allergies/objectifs/consent non persistés.
- `R-03` / `M-11` : **PARTIAL** (PKCE réel en navigateur, E2E vérifié ; BFF/cookies HttpOnly et session après rechargement toujours absents).
- `M-14` : PARTIAL, total porté à **288 tests** (36 Vitest + 53 Jest + 38 JUnit profil-ms + 6 JUnit gateway + 155 Pytest).

---

## 6. Problèmes et risques résiduels

| ID | Risque | État |
|---|---|---|
| SEC-06 | Les tokens PKCE restent **en mémoire** : un rechargement de page force une nouvelle connexion (observé en direct). Correctif de fond : BFF avec cookies `HttpOnly; Secure; SameSite=Strict` ou réauthentification silencieuse `prompt=none`. | Ouvert |
| SEC-01 | BFF/cookies HttpOnly non implémenté ; le proxy Vite en dev envoie encore l'origine au backend (CORS désormais allowlisté). | Ouvert (réduit) |
| QA-03 | Le rafraîchissement du dashboard après liaison JIT est couvert par un test Vitest ; la revalidation navigateur complète n'a pas pu être rejouée avec un second compte (session SSO Keycloak persistante). Le `201` et la ligne MySQL restent vérifiés. | Ouvert (faible) |
| CFG-01 | Les réglages live du realm ont été appliqués via Admin API. Le JSON d'import est à jour, mais Keycloak ne réimporte pas un realm déjà présent : prévoir une procédure d'apply/idempotente pour un environnement vierge. | Ouvert |
| AI-01/AI-02 | Aucun appel Ollama/Chroma réel, jeu doré RAG de 8 cas. | Inchangé |
| AI-03 | Conversations IA en mémoire à l'issue de la phase 9. | **Partiellement levé en phase 10** : SQLite persisté par `sub`, archivage et cascade ; mono-instance/rétention/audit restants (`PHASE_10_REPORT.md`) |
| OPS-01/OPS-02 | Pas de rejeu DLQ, 2 cibles Prometheus mortes, 0 dashboard. | Inchangé |
| QA-01/QA-02 | Pas de Playwright ni Testcontainers. | Inchangé |

---

## 7. Contrôle de non-régression

Aucune commande destructive, aucun lockfile supprimé, aucune réécriture d'historique. `frontend/src/routeTree.gen.ts` n'a pas été édité manuellement (il est régénéré par le générateur TanStack lors de l'ajout des routes `auth-callback`/`onboarding`). La pile Docker reste sous le projet `skinbeauty-e2e` avec `docker compose -p skinbeauty-e2e -f docker-compose.yml -f docker-compose.test-override.yml`.

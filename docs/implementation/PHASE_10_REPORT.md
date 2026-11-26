# Rapport phase 10 — Chatbot persistant, route Gateway AI et durcissement du profil `--profile ai`

> **Date** : 2026-11-26
> **Branche** : `fix/e2e-fullstack-hardening` (commits additionnels, aucune réécriture d'historique)
> **Règle appliquée** : aucun `DONE` sans code + persistance réelle + test automatisé + documentation. Aucune réponse IA simulée n'est présentée comme opérationnelle.

---

## 1. Périmètre

Brancher le chatbot sur le backend IA existant avec une mémoire conversationnelle **réellement persistée**, faire traverser le trafic par la Gateway, puis vérifier le tout avec un JWT Keycloak réel (API et navigateur), y compris après redémarrage du service IA.

---

## 2. Fichiers modifiés / créés

### Persistance conversationnelle (ai-service)

| Fichier | Changement |
|---|---|
| `ai-service/app/repositories/conversation_store.py` | **Réécrit** : `SqliteConversationStore` (stdlib `sqlite3`, schéma `conversations` + `messages`, index `owner_sub`, `ON DELETE CASCADE`, WAL), mêmes exceptions et même interface que le store mémoire ; filtrage par `sub` sur **chaque** lecture/écriture. `InMemoryConversationStore` conservé. |
| `ai-service/app/core/config.py` | `AI_CONVERSATIONS_DB` (défaut `./data/conversations.sqlite3`) et `DEFAULT_CONVERSATIONS_DB` partagé. |
| `ai-service/app/api/v1/router.py` | Nouveau `PATCH /conversations/{id}/archive` ; `messageCount` lu depuis le store persistant sans casser le repli historique. |
| `ai-service/app/schemas/conversation.py` | `ArchiveConversationRequest {archived: boolean}`. |
| `ai-service/app/api/v1/deps.py`, `services/chat_service.py` | Type d'injection `ConversationStore` (union des deux implémentations). |
| `ai-service/app/main.py` | Ouverture du store dans le `lifespan` : un chemin non inscriptible fait **échouer le démarrage** au lieu de produire un 500 sur la première requête. |
| `ai-service/tests/conftest.py` | Isolation : `reset_conversation_store(":memory:")` avant chaque test. |
| `ai-service/tests/test_conversation_persistence.py` | **Nouveau, 5 tests** : survie au redémarrage du store, ownership + archivage après redémarrage, cascade `DELETE`, endpoint `PATCH` avec 403 sur un autre `sub`, respect de `AI_CONVERSATIONS_DB`. |
| `ai-service/Dockerfile` | `/data/ai` et `/data/chroma` créés et appartiennent à `aiuser` (le conteneur non-root ne pouvait pas ouvrir la base). |
| `ai-service/.env.example` | Documente `AI_CONVERSATIONS_DB`. |

### Route IA et configuration

| Fichier | Changement |
|---|---|
| `backend/gateway/src/main/resources/application.properties` | Route `ai-service` vers `http://ai-service:8000`, préfixe `/api/v1/ai/**`, **`order=0`** pour battre le `/api/v1/**` générique de profil-ms (`order=1`). |
| `backend/gateway/.../GatewayApplicationTests.java` | Asserts sur l'URI, le préfixe et la priorité de la route IA. |
| `docker-compose.yml` | Route IA exposée au frontend (`AI_API_TARGET=http://gateway:9999`) ; volume `ai_data` monté sur `/data/ai` ; liste fermée d'issuers ; **`CHROMA_ENABLED=false`** commenté (voir §3) ; commentaires corrigés sur le vector store. |
| `frontend/vite.config.ts` | Proxy `/api/v1/ai` **déclaré avant** `/api`, cible `AI_API_TARGET` (défaut `http://localhost:9999`). |
| `frontend/.env.example` | **Nouveau** : documente `VITE_AI_API_URL` (vide = proxy Vite). |
| `frontend/.env.local` | Ajout de `VITE_AI_API_URL=` (aucun secret). |

### Interface chatbot

| Fichier | Changement |
|---|---|
| `frontend/src/lib/api.ts` | `aiApi` (`chat`, `listConversations`, `createConversation`, `getConversation`, `setArchived`, `deleteConversation`) et DTO miroirs. Aucun `userId` n'est jamais envoyé. |
| `frontend/src/lib/api.test.ts` | 2 tests : URL Gateway, JWT injecté, absence de `userId`, échappement de l'identifiant, `PATCH`/`DELETE`. |
| `frontend/src/components/skin-beauty/ChatPanel.tsx` | **Nouveau** : liste/progression/archivage/suppression réels, envoi au backend, affichage des citations et du statut (`REFUSAL`, `REFERRAL`, `INSUFFICIENT_EVIDENCE`), disclaimer serveur. Aucune réponse fabriquée côté navigateur. |
| `frontend/src/components/skin-beauty/ChatPanel.test.tsx` | **Nouveau, 3 tests** : réponse backend et citations, erreur 503 sans invention, rechargement d'une conversation persistée puis envoi avec `conversationId`. |
| `frontend/src/routes/chat.tsx` | **Nouveau** : route `/chat` protégée par `AppShell`/`RequireAuth`, meta title/description. |
| `frontend/src/components/skin-beauty/Navbar.tsx` | Lien « Chat ». |
| `frontend/src/routeTree.gen.ts` | Régénéré par le générateur TanStack (`npm run build`), **jamais édité à la main**. |

---

## 3. Blocages réels trouvés et corrigés

1. **Route Gateway absente** : sans route dédiée, `/api/v1/ai/**` était capturé par le préfixe générique `/api/v1/**` de profil-ms. Corrigé par une route statique `order=0` (test JUnit dédié).
2. **`--profile ai` ne démarrait pas** : `docker-compose.yml` imposait `CHROMA_ENABLED=true` alors que `chromadb` est une dépendance **optionnelle** absente de `requirements.txt` → `VectorStoreUnavailableError`, `Application startup failed`. Corrigé en passant à `false` (repli mémoire explicite, cohérent avec `.env.example`) ; le passage à `true` est désormais conditionné à l'ajout réel de la dépendance et au recalibrage RAG.
3. **Volume `/data/ai` non inscriptible** : l'utilisateur `aiuser` (UID 10001) ne pouvait pas créer `conversations.sqlite3` → `sqlite3.OperationalError: unable to open database file` sur la première requête. Corrigé dans le `Dockerfile` (`chown /data`) **et** par une ouverture fail-fast du store au démarrage.
4. **Lint frontend** : 12 erreurs Prettier sur les nouveaux fichiers, corrigées par `npm run lint -- --fix` (0 erreur, 6 avertissements préexistants dans des composants shadcn non modifiés).

---

## 4. Preuves d'exécution

### 4.1 Probe live via Gateway — `sb_phase10_probe.py` (hors dépôt)

JWT réel obtenu sur Keycloak (`camille.moreau@skinbeauty.tn`) ; Ollama désactivé localement (`OLLAMA_ENABLED=false`) et message « Pose-moi un diagnostic » : le refus est une **décision de sécurité backend**, pas une réponse de modèle inventée.

```
TOKEN_OK len=1374
OK   sans token: 401 (attendu 401)
OK   liste avec token via Gateway: 200 (attendu 200)
PAGE_AVANT items=0 total=0
OK   création conversation: 201 (attendu 201)
OK   messageCount initial: 0 (attendu 0)
OK   aucun owner/userId exposé: False (attendu False)
CONVERSATION_ID 6b3362d5-c256-4e22-bdaf-b36a1fe70ee2
OK   chat refus diagnostic (sans LLM): 200 (attendu 200)
OK   statut REFUSAL: 'REFUSAL' (attendu 'REFUSAL')
REFUSAL_ANSWER Je ne peux pas poser de diagnostic ni interpréter un symptôme...
OK   messages persistés user+assistant: ['user', 'assistant']
OK   archivage: 200 · archivedAt renseigné: True
OK   absente de la liste active: False
OK   présente dans la liste archivée: True
PHASE1 OK
```

Après `docker compose restart ai-service` (nouveau processus, même volume) :

```
OK   conversation après redémarrage: 200
OK   messages après redémarrage: ['user', 'assistant']
OK   archivedAt après redémarrage: True
OK   contenu assistant relu: True
OK   archive après redémarrage: True
OK   suppression: 204
OK   lecture après suppression: 404
PHASE2 OK — RESULT OK
```

### 4.2 Proxy Vite → Gateway

```
GET http://localhost:5174/api/v1/ai/conversations  (Bearer JWT)
→ 200 {"items":[],"page":1,"pageSize":20,"totalItems":0,...}
```

### 4.3 Parcours navigateur réel (Vite `http://localhost:5174`)

```
/auth → Keycloak (code_challenge_method=S256, state, redirect_uri=/auth-callback)
→ PKCE terminé → /dashboard (lien « Chat » visible)
→ /chat → « Aucune conversation pour le moment. » (lu depuis le backend)
→ message « Pose-moi un diagnostic » → « REFUS DE SÉCURITÉ »
   « Je ne peux pas poser de diagnostic… Ce contenu ne constitue pas un diagnostic… »
→ conversation listée avec 2 messages
→ suppression via l'UI → « Aucune conversation pour le moment. »
```

### 4.4 Régression complète

| Commande | Résultat |
|---|---|
| `python -m pytest -q` (ai-service) | **160 passed** (155 → +5) |
| `npm test -- --run` (frontend) | **41/41** tests, 9 fichiers (36 → +5) |
| `npx tsc --noEmit` (frontend) | `TSC_EXIT=0` |
| `npm run lint` (frontend) | **0 erreur**, 6 avertissements préexistants |
| `npm run build` (frontend) | `BUILD_EXIT=0`, `routeTree.gen.ts` régénéré |
| `npm test -- --runInBand` + `npm run build` (routine-ms) | **53/53**, build OK |
| `mvn -q test` (profil-ms) | `PROFIL_MAVEN_EXIT=0`, 38 tests |
| `mvn -q test` (gateway) | `GATEWAY_MAVEN_EXIT=0`, 6 tests |
| `git diff --check` | `DIFFCHECK_EXIT=0` |

**Total : 298 tests automatisés, 0 échec** (160 Pytest + 41 Vitest + 53 Jest + 38 + 6 JUnit).

---

## 5. Résultats

- `M-07` (mémoire conversationnelle) : **PARTIAL → DONE** — SQLite persisté par `sub`, archivage, cascade, isolation vérifiée par tests et par redémarrage réel du conteneur.
- `R-14` (chatbot) : **PARTIAL** — route UI branchée sur le backend réel et vérifiée en navigateur ; restent l'appel Ollama réel et le jeu doré RAG ≥ 50 cas.
- `M-14` : total porté à **298 tests**.
- Le profil `--profile ai` **démarre effectivement** (conteneur `healthy`) : c'était faux avant cette phase.

---

## 6. Problèmes et risques résiduels

| ID | Risque | État |
|---|---|---|
| AI-01/AI-02 | Aucun appel Ollama/Chroma validé ; le probe utilise `OLLAMA_ENABLED=false` et le vector store mémoire ; jeu doré RAG de 8 cas. Aucune réponse « ANSWER » réelle n'est revendiquée ici. | Inchangé |
| AI-03 | Conversations persistées en SQLite mais **mono-instance** (pas de base partagée entre réplicas) ; aucune politique de rétention/nettoyage ni audit d'accès aux conversations. | Partiellement levé |
| SEC-06 | Les tokens PKCE restent en mémoire : un rechargement de page force une nouvelle connexion (observé à nouveau en navigateur). | Ouvert |
| SEC-01 | BFF / cookies HttpOnly toujours absents. | Ouvert |
| QA-01/QA-02 | Vérification navigateur manuelle rejouée ; aucun Playwright ni Testcontainers automatisé. | Ouvert |
| OPS-01/OPS-02 | 2 cibles Prometheus mortes, 0 dashboard, pas de rejeu DLQ. | Inchangé |
| CFG-01 | Réglages live du realm appliqués via Admin API ; le JSON d'import est à jour mais l'instance existante n'est pas réimportée. | Ouvert |
| ENV-01 | Une instance uvicorn locale parasite écoutait sur `127.0.0.1:8000` pendant la vérification ; tous les probes ont utilisé la Gateway (`:9999`) ou le proxy Vite (`:5174`), jamais cette instance. | Local, hors dépôt |

---

## 7. Contrôle de non-régression

Aucune commande destructive Git, aucun lockfile supprimé, aucune réécriture d'historique, aucun `force push`. `frontend/src/routeTree.gen.ts` n'a pas été édité manuellement. Les override Docker de vérification (`sb_ai_override.yml`) et les scripts de probe restent **hors du dépôt**, dans `C:\Users\ghada\AppData\Local\Temp\opencode\`. La pile E2E reste sous le projet `skinbeauty-e2e`.

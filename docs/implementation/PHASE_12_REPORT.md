# Rapport phase 12 — validation live de la vision avec de vraies images

> **Date** : 2026-11-26
> **Branche** : `fix/e2e-fullstack-hardening` (commits additionnels, aucune réécriture d'historique)
> **Règle appliquée** : aucun `DONE` sans code + comportement réel + test automatisé + documentation. Aucun diagnostic, score, âge de peau ni modèle comparé n'est revendiqué.

---

## 1. Périmètre et choix des données

Demande : « essayer de tester avec des données réelles … récupérer des images de maladie et détecter si ça fonctionne correctement, tester tout, corriger les erreurs ».

Trois vraies images dermatologiques ont été récupérées via l'API Wikimedia Commons, **pas par scraping Google** (droit d'auteur/privacy des photos de patients). Le manifeste complet est conservé hors dépôt :

`C:\Users\ghada\AppData\Local\Temp\opencode\sb_phase12_images\manifest.json`

| Fichier | Titre Wikimedia | Licence | Auteur | Dimensions |
|---|---|---|---|---|
| `acne.jpg` | `File:Acne vulgaris 2.jpg` | Public domain | George Henry Fox | 903 × 1657 |
| `psoriasis.jpg` | `File:Psoriasis on back.jpg` | CC BY-SA 3.0 | Marnanel | 404 × 495 |
| `atopic.jpg` | `File:Atopic dermatitis child 3.jpg` | CC BY-SA 4.0 | Gzzz | 1536 × 2048 |

Aucune image n'est ajoutée au dépôt. Le service reste **`QUALITY_ONLY`** : il valide la qualité de l'image et refuse toute inférence(pathologie, score, âge de peau). Les noms « acné/psoriasis/dermatite » désignent uniquement la source du fichier de test, jamais une prédiction renvoyée par l'application.

---

## 2. Défauts trouvés et corrections

### 2.1 Image Docker AI obsolète (défaut bloquant rencontré en premier)

Le premier probe live renvoyait `200` mais **sans `questionReceived`/`questionStatus`**. Comparaison directe `localhost:8000` vs Gateway `localhost:9999` : les deux réponses étaient identiques, donc le défaut venait du conteneur, pas du routing.

```text
docker exec skinbeauty-ai grep -R question_received /app   → aucun résultat
```

Cause : `docker compose up` réutilisait une image `ai-service` construite avant la phase 11. Correction opérationnelle :

```powershell
docker compose -p skinbeauty-e2e -f docker-compose.yml `
  -f docker-compose.test-override.yml `
  -f C:\Users\ghada\AppData\Local\Temp\opencode\sb_ai_override.yml `
  --profile ai up -d --build --no-deps ai-service
```

Après reconstruction, le contrat inclut bien `questionReceived`, `questionStatus` et le message localisé. Ce point est documenté comme risque opérationnel : **toute validation E2E doit reconstruire l'image AI après un changement de source**.

### 2.2 Connexion navigateur ROPC : email tronqué (vrai défaut code)

Le parcours navigateur a échoué avec `401` sur `/realms/SkinBeautyRealm/protocol/openid-connect/token`. Le formulaire transformait `pkce.test@skinbeauty.tn` en `pkce.test`, alors que le realm live a pour username l'email complet (`loginWithEmailAllowed=true`).

| Fichier | Changement |
|---|---|
| `frontend/src/lib/keycloak.ts` | Nouvelle fonction pure `normalizeRopcUsername()` : conserve l'email complet, garde les username historiques sans `@`. |
| `frontend/src/routes/auth.tsx` | Utilise `normalizeRopcUsername(email)` au lieu de `email.split("@")[0]`. Commentaire corrigé. |
| `frontend/src/lib/pkce.test.ts` | **2 tests ajoutés** : email complet avec espaces, username sans `@`. |

La reconnexion navigateur réussit ensuite : `/dashboard` affiche `Bonjour, PKCE Test` et `pkce.test@skinbeauty.tn`. Ce flux reste explicitement une **démonstration locale** (`VITE_ENABLE_ROPC_LOGIN=true`) ; la production continue d'utiliser PKCE.

### 2.3 CI — lockfile npm 10 et dependency review

| Fichier | Changement |
|---|---|
| `frontend/package-lock.json` | `npm ci` échouait avec npm 10.8.2 : `Missing: lru-cache@11.5.3 from lock file`. Lockfile généré par npm 11 ; régénéré avec `npx npm@10.8.2 install --package-lock-only --ignore-scripts` (12 lignes ajoutées, **aucune suppression**, aucun lockfile supprimé). |
| `.github/workflows/ci.yml` | Étape `actions/dependency-review-action@v4` retirée : elle échoue avec « Dependency review is not supported on this repository » tant que le Dependency graph / GitHub Advanced Security n'est pas activé. Les audits `npm audit --audit-level=high` et `pip-audit --strict` restent exécutés et bloquants ; aucun `continue-on-error` n'est ajouté. |
| `.github/workflows/ci-cd.yml` | Job frontend aligné sur Node 24 (TanStack Start exige `>=22.12.0`) au lieu de Node 20. Le job `routine-ms` reste en Node 20, compatible. |

Vérification : `npx npm@10.8.2 ci --dry-run` et `npm ci --dry-run` (npm 11.8.0) passent tous deux ; les deux workflows sont parseables par `yaml.safe_load`.

---

## 3. Preuves live — API réelle via Gateway

Stack démarrée avec `--profile ai`, Keycloak, Eureka, Config Server, profil-ms, routine-ms, Gateway et ai-service. Override local `OLLAMA_ENABLED=false` : aucun appel LLM simulé ni réponse inventée.

Script : `C:\Users\ghada\AppData\Local\Temp\opencode\sb_phase12_probe.py` (artefact QA hors dépôt). Token obtenu via Keycloak avec `pkce.test@skinbeauty.tn`, puis multipart envoyé à `POST http://localhost:9999/api/v1/ai/vision/analyze`.

| Scénario | Résultat |
|---|---|
| 1 vraie image (acné), question sentinelle | ✅ `200`, `QUALITY_ONLY`, qualité `PARTIAL`, 5 contrôles |
| 3 vraies images ensemble | ✅ `200`, 15 contrôles (5/image), `analysisId` conservé |
| Langues `fr`, `en`, `ar` | ✅ `200`, message `NOT_INTERPRETED` localisé |
| Sans question | ✅ `200`, `questionReceived=false`, `questionStatus=NOT_INTERPRETED` |
| Sans token | ✅ `401` |
| Sans consentement | ✅ `403 CONSENT_REQUIRED` |
| Format non image | ✅ `415 UNSUPPORTED_MEDIA_TYPE` |
| Image > 5 Mo | ✅ `422 VALIDATION_ERROR` |
| 6 images | ✅ `400 VALIDATION_ERROR` |
| Question > 500 caractères | ✅ `422 VALIDATION_ERROR` |

Pour chaque réponse `200`, le probe vérifie automatiquement :

- `status=QUALITY_ONLY`, `detectedFeatures=[]`, `confidence=null`, `modelVersion=none`, `recommendations=[]` ;
- `questionReceived` cohérent, `questionStatus=NOT_INTERPRETED` ;
- **sentinelle absente** de tout le corps JSON ;
- **aucune clé** `diagnosis`, `disease`, `pathology`, `score`, `skinAge`, `severity`, `prediction`, etc. ;
- `limitations` non vides et cohérentes avec le refus d'inférence.

`PARTIAL` est attendu car OpenCV est absent du conteneur : netteté et luminosité sont marquées `passed=null` (« non mesuré ») au lieu d'être devinées. Ce n'est pas une erreur applicative.

**Contrôle des journaux** : `docker logs skinbeauty-ai` et `docker logs skinbeauty-gateway` ne contiennent ni la sentinelle, ni les noms de fichiers, ni la question, ni de contenu d'image. Seuls les statuts HTTP et les chemins de route apparaissent.

**Contrôle de persistance** : la base SQLite du conteneur ne contient que `conversations`, `messages`, `sqlite_sequence` avec **0 conversation et 0 message**. Aucune image ni question n'est stockée.

---

## 4. Preuves live — navigateur

Vite local démarré sur `http://localhost:5174` avec les proxys vers Gateway/Keycloak. Parcours réel effectué :

1. Connexion ROPC locale avec l'email complet (défaut corrigé en §2.2).
2. Navigation vers `/chat`.
3. Sélection de `acne.jpg` via l'input fichier, aperçu local affiché.
4. Saisie de `Est-ce de l'acné ? SB_PHASE12_UI_SENTINEL`, consentement coché.
5. Clic sur « Analyser la qualité ».

Résultat : requête `POST /api/v1/ai/vision/analyze` **`200`** (Vite → Gateway → ai-service), réponse conforme au §3, rendu UI avec `QUALITÉ PARTIAL`, contrôles qualité, limitations et `QUESTION NON INTERPÉTÉE (NOT_INTERPRETED)`. La sentinelle n'apparaît **ni dans le corps HTTP ni dans le DOM**. Le mot « diagnostic » n'apparaît que dans la phrase de refus explicite, jamais comme conclusion.

Le message « Aucune donnée de santé n'est stockée ni journalisée » est bien affiché.

---

## 5. Régression complète après correction

| Commande | Résultat | Tests |
|---|---|---|
| `python -m pytest -q` (`ai-service`) | ✅ 164 passed | **164** |
| `npm test` (`frontend`, Vitest) | ✅ 10 fichiers / 10, 51 tests | **51** |
| `npx tsc --noEmit` (`frontend`) | ✅ exit 0 | — |
| `npm run lint` (`frontend`) | ✅ 0 erreur, 6 avertissements préexistants (shadcn non modifiés) | — |
| `npm run build` (`frontend`) | ✅ client + SSR, `routeTree.gen.ts` non modifié manuellement | — |
| `npm test -- --runInBand` (`routine-ms`) | ✅ 6 suites / 6, build OK | **53** |
| `mvn -q test` (`profil-ms`) | ✅ exit 0 | **38** |
| `mvn -q test` (`gateway`) | ✅ exit 0 | **6** |
| `npm audit --audit-level=high` (`frontend`) | ✅ 0 vulnérabilité | — |
| `npx npm@10.8.2 ci --dry-run` (`frontend`) | ✅ exit 0 | — |
| `npm ci --dry-run` (npm 11.8.0, `frontend`) | ✅ exit 0 | — |
| `yaml.safe_load` (`.github/workflows/*.yml`) | ✅ 2 fichiers valides | — |
| `git diff --check` | ✅ exit 0 | — |

**Total : 312 tests automatisés, 0 échec** (164 Pytest + 51 Vitest + 53 Jest + 38 + 6 JUnit). `eureka-server` et `config-server` n'ont pas été relancés ; leurs derniers résultats verts restent ceux des phases antérieures et ne sont pas inclus dans ce total.

---

## 6. Résultats

- La vision fonctionne correctement **pour ce qu'elle prétend faire** : contrôle de qualité borné, refus de diagnostic, question reçue mais non interprétée.
- Aucune fonctionnalité de « détection de maladie » n'est revendiquée : le contrat `QUALITY_ONLY` reste la source de vérité.
- `R-14` (chatbot) : **PARTIAL** — UX et API réelles validées avec images réelles ; Ollama, Chroma persistant et jeu doré RAG ≥ 50 cas toujours absents.
- `M-14` : total porté de 310 à **312 tests**.

---

## 7. Problèmes résiduels et risques

| ID | Risque | État |
|---|---|---|
| DEPLOY-01 | Image Docker AI non reconstruite après changement de source → contrat obsolète silencieux. | Corrigé pour ce run par `--build` ; à intégrer dans la procédure E2E. |
| QA-01 | Aucun test Playwright automatisé : parcours navigateur vérifié manuellement. | Ouvert |
| QA-02 | Aucun Testcontainers : la base SQLite est celle du conteneur live, pas un fixture éphémère. | Ouvert |
| VISION-01 | OpenCV absent : netteté/luminosité non mesurées (`PARTIAL`). Comportement honnête, mais moins riche qu'avec OpenCV. | PARTIAL |
| VISION-02 | Aucun modèle vision audité : aucune détection de pathologie, score ou âge de peau. | Choice de conception |
| CFG-01 | Realm Keycloak live non réimporté depuis le JSON versionné ; le username email dépend de l'état live. | Ouvert |
| SEC-01 / SEC-06 | BFF/cookies HttpOnly absents ; tokens PKCE en mémoire, reconnexion après rechargement. | Ouvert |
| OPS-01 / OPS-02 | 2 cibles Prometheus mortes, 0 dashboard, pas de rejeu DLQ. | Inchangé |
| DATA-01 | Images Wikimedia conservées hors dépôt avec manifeste de licence ; non redistribuées. | Documenté |

---

## 8. Contrôle de non-régression

Aucune commande destructive Git, aucun lockfile supprimé, aucun amend/rebase/force push, aucune édition manuelle de `frontend/src/routeTree.gen.ts`. Les modifications portent sur trois fichiers frontend source/test (défaut ROPC), le lockfile frontend (sync npm 10), deux workflows GitHub Actions et la documentation. Les images patient restent hors dépôt. La matrice des exigences reste à **14 DONE / 24 PARTIAL / 0 BROKEN / 8 MISSING / 0 PROPOSED** : cette phase valide le comportement réel sans changer le statut de `R-14`.

# Rapport phase 11 — UX vision sûre inspirée du tutoriel Groq, sans diagnostic

> **Date** : 2026-11-26  
> **Branche** : `fix/e2e-fullstack-hardening` (commits additionnels, aucune réécriture d'historique)  
> **Règle appliquée** : aucun `DONE` sans code + persistance existante non régressée + test automatisé + documentation. Aucune fonctionnalité simulée n'est présentée comme opérationnelle.

---

## 1. Périmètre

Le dépôt [`Chando0185/ai_medical_chatbot`](https://github.com/Chando0185/ai_medical_chatbot) et la vidéo [« Project 60 : AI-Powered Medical Chatbot With Multimodel LLM Capabilities | Vision + Text Model | GROQ »](https://www.youtube.com/watch?v=uDITS7qCxBg) montrent un écran Jinja « upload d'image + question », deux modèles Groq Vision comparés et un rendu Markdown via `marked`. Ce code n'a **ni authentification, ni persistance, ni garde-fou médical**, et son prompt vise une lecture médicale de l'image.

L'option retenue est **« UX sûre + vision »** : reprendre seulement l'ergonomie (upload, question facultative, aperçu, chargement/erreur, Markdown) et la brancher sur notre endpoint `/api/v1/ai/vision/analyze` existant, en `QUALITY_ONLY`. La question est acceptée pour l'UX mais **explicitement non interprétée** ; aucun diagnostic, score, pathologie, âge de peau ni comparaison de deux modèles n'est introduit.

---

## 2. Fichiers modifiés / créés

### Backend `ai-service`

| Fichier | Changement |
|---|---|
| `ai-service/app/schemas/vision.py` | `question_received` et `question_status: Literal["NOT_INTERPRETED"]` ajoutés au DTO de réponse. Aucun champ ne contient le texte de la question. |
| `ai-service/app/services/safety_service.py` | Nouveau message déterministe multilingue `QUESTION_NOT_INTERPRETED` (FR/EN/AR), source de vérité de la mention affichée. |
| `ai-service/app/services/vision_service.py` | Champ `question` borné à 500 caractères, normalisé puis **jamais conservé, journalisé, renvoyé ni interprété**. La réponse reste `QUALITY_ONLY`, `detectedFeatures=[]`, `confidence=null`, `modelVersion="none"`. |
| `ai-service/app/api/v1/router.py` | `POST /vision/analyze` accepte le champ form `question` optionnel et le transmet au service. |
| `ai-service/tests/test_vision.py` | **4 tests ajoutés** : question reçue/non interprétée/sans écho, question absente ou blanche, question > 500 caractères rejetée, variante arabe. |

### Frontend

| Fichier | Changement |
|---|---|
| `frontend/package.json`, `frontend/package-lock.json` | Ajout épinglé de `react-markdown@10.1.0` et `remark-gfm@4.0.1` (`npm audit` : 0 vulnérabilité). |
| `frontend/src/lib/api.ts` | `apiFetchForm` dédié au multipart : le navigateur pose le boundary, aucun `Content-Type: application/json`. `aiApi.analyzeVision` envoie `files`, `imageConsent`, `language`, `question?`, `analysisId?` avec le JWT. DTO miroir `AiVisionResponse`. |
| `frontend/src/lib/api.test.ts` | **2 tests ajoutés** : champs FormData + JWT + absence de header JSON ; omission du champ `question` vide. |
| `frontend/src/components/skin-beauty/AiMarkdown.tsx` | **Nouveau** : rendu Markdown GFM sans HTML brut, sans images distantes, liens limités à `http(s)` avec `rel="noopener noreferrer"`. |
| `frontend/src/components/skin-beauty/AiMarkdown.test.tsx` | **Nouveau, 3 tests** : GFM rendu, HTML/`javascript:` neutralisés, lien http(s) sûr. |
| `frontend/src/components/skin-beauty/ChatPanel.tsx` | Formulaire vision : 1–5 PNG/JPEG ≤ 5 Mo, aperçu local, consentement explicite, question non interprétée, chargement/erreur, affichage des contrôles et avertissements renvoyés par le backend. La question n'est jamais réaffichée. Les réponses passent par `AiMarkdown`. |
| `frontend/src/components/skin-beauty/ChatPanel.test.tsx` | **3 tests ajoutés** : flux vision sans écho de la question, consentement requis avant appel, erreur backend affichée sans résultat inventé. |

### Documentation

| Fichier | Changement |
|---|---|
| `docs/implementation/PHASE_11_REPORT.md` | **Nouveau** : ce rapport. |
| `docs/architecture/API_CONTRACTS.md` | Contrat vision documenté avec `question`, `questionReceived`, `questionStatus`. |
| `docs/TEST_REPORT.md` | Registre des tests et total porté à 310. |
| `docs/FINAL_IMPLEMENTATION_REPORT.md` | Synthèse et statut `R-14` maintenu `PARTIAL`. |
| `ai-service/README.md` | Comportement de la question non interprétée documenté. |

---

## 3. Décisions de sécurité

1. **Aucun Groq copié** : ni clé, ni appel direct navigateur, ni provider OpenAI-compatible, ni comparaison de deux modèles vision. Le moteur déterministe et les garde-fous restent seuls sources de décision.
2. **Question non interprétée** : le backend renvoie `questionReceived`, `questionStatus="NOT_INTERPRETED"` et une phrase localisée ; il ne renvoie jamais le texte. Le frontend vide le champ après envoi et n'écrit qu'un message générique « Images transmises pour contrôle qualité ».
3. **Consentement serveur** : `imageConsent=false` reste rejeté avec `403 CONSENT_REQUIRED`, vérifié aussi dans les tests existants. Le contrôle côté UI n'est qu'une commodité.
4. **Bornes** : 5 images maximum, 5 Mo par image, PNG/JPEG uniquement, question ≤ 500 caractères. Les fichiers sont lus en mémoire pour validation, aucune image n'est persistée.
5. **Markdown sûr** : pas de `rehypeRaw`, pas d'images distantes, pas de HTML exécuté, pas de `javascript:`. Le backend nettoie déjà les URL générées ; le rendu est une deuxième barrière.
6. **Persistance** : la mémoire conversationnelle SQLite de la phase 10 n'est pas modifiée. L'analyse vision reste une réponse ponctuelle non stockée, conformément au contrat existant ; aucun `DONE` n'est revendiqué pour une « mémoire visuelle ».

---

## 4. Preuves d'exécution

### 4.1 Régression complète (2026-11-26)

| Commande | Résultat | Tests |
|---|---|---|
| `python -m pytest -q` (`ai-service`) | ✅ 164 passed | **164** |
| `npm test` (`frontend`, Vitest) | ✅ 10 fichiers / 10, 49 tests | **49** |
| `npx tsc --noEmit` (`frontend`) | ✅ exit 0 | — |
| `npm run lint` (`frontend`) | ✅ 0 erreur, 6 avertissements préexistants (shadcn non modifiés) | — |
| `npm run build` (`frontend`) | ✅ client + SSR, `routeTree.gen.ts` non modifié manuellement | — |
| `npm test -- --runInBand` + `npm run build` (`routine-ms`) | ✅ 6 suites / 6, build OK | **53** |
| `mvn -q test` (`profil-ms`) | ✅ exit 0 | **38** |
| `mvn -q test` (`gateway`) | ✅ exit 0 | **6** |
| `npm audit --audit-level=high` (`frontend`) | ✅ **0 vulnérabilité** | — |
| `git diff --check` | ✅ exit 0 | — |

**Total : 310 tests automatisés, 0 échec** (164 Pytest + 49 Vitest + 53 Jest + 38 + 6 JUnit). `eureka-server` et `config-server` n'ont pas été relancés ; leurs derniers résultats verts restent ceux des phases antérieures et ne sont pas inclus dans ce total.

### 4.2 Ciblage des nouveaux comportements

```
tests/test_vision.py ................                    [100%] 16 passed
ChatPanel.test.tsx   Test Files 1 passed / Tests 6 passed
AiMarkdown.test.tsx  Test Files 1 passed / Tests 3 passed
api.test.ts          Test Files 1 passed / Tests 13 passed
```

Les assertions clés vérifient que `QUESTION_SENSIBLE_12345` / `QUESTION_SENSIBLE_987` n'apparaissent **ni dans la réponse HTTP ni dans le DOM**, que le statut reste `NOT_INTERPRETED`, qu'une question de 501 caractères est rejetée sans écho, et qu'aucun appel `analyzeVision` ne part sans consentement.

---

## 5. Résultats

- `R-14` (chatbot) : **PARTIAL** — l'interface propose désormais un parcours image inspiré du tutoriel, branché sur le backend réel et testé ; l'appel Ollama validé et le jeu doré RAG ≥ 50 cas manquent toujours.
- Aucun nouveau `DONE` n'est revendiqué pour la vision clinique : le contrat reste `QUALITY_ONLY`.
- `M-14` : total porté de 298 à **310 tests**.

---

## 6. Problèmes rencontrés et risques résiduels

| ID | Risque | État |
|---|---|---|
| AI-01/AI-02 | Toujours aucun appel Ollama/Chroma réel validé ; aucune réponse « ANSWER » générée n'est revendiquée. | Inchangé |
| TUTO-01 | Le dépôt tutoriel n'a pas été exécuté (aucune clé Groq fournie) ; son analyse est statique, complétée par le titre/métadonnées de la vidéo (transcription indisponible). | Documenté |
| VISION-01 | La question reste volontairement non interprétée ; si un utilisateur attend une réponse à sa question, l'UI l'indique explicitement. | Choice de conception |
| VISION-02 | Les aperçus utilisent `URL.createObjectURL` côté navigateur ; aucun blob n'est téléversé ailleurs que dans le corps multipart authentifié. Pas de test navigateur Playwright automatisé. | PARTIAL |
| SEC-06 | Tokens PKCE en mémoire : rechargement = reconnexion. | Ouvert |
| SEC-01 | BFF / cookies HttpOnly toujours absents. | Ouvert |
| QA-01/QA-02 | Aucun Playwright ni Testcontainers ; le parcours vision est couvert par Vitest/RTL, pas par un navigateur réel. | Ouvert |
| OPS-01/OPS-02 | 2 cibles Prometheus mortes, 0 dashboard, pas de rejeu DLQ. | Inchangé |
| CFG-01 | Realm Keycloak live non réimporté depuis le JSON versionné. | Ouvert |

---

## 7. Contrôle de non-régression

Aucune commande destructive Git, aucun lockfile supprimé, aucun amend/rebase/force push, aucune édition manuelle de `frontend/src/routeTree.gen.ts`. Les sources du tutoriel ont été clonées **hors du dépôt**, dans `C:\Users\ghada\AppData\Local\Temp\opencode\ai_medical_chatbot`, uniquement pour audit. La matrice des exigences reste à **14 DONE / 24 PARTIAL / 0 BROKEN / 8 MISSING / 0 PROPOSED** : cette phase améliore le périmètre de `R-14` sans changer son statut.

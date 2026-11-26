# Rapport d'évaluation — Service IA SkinBeauty

> **Date** : 2026-11-19 · **Périmètre** : `ai-service/` (phases 3–6 du roadmap), service FastAPI autonome.
> **Mise à jour phase 11 (2026-11-26)** : 164 tests Pytest, 11 handlers `/api/v1/ai/**`, conversations persistées en SQLite, chatbot branché via la Gateway et `question?` vision renvoyée `NOT_INTERPRETED` sans écho. Les métriques RAG et l'absence d'appel Ollama/Chroma/Groq réel restent inchangées. Preuves : `docs/implementation/PHASE_11_REPORT.md`.
> **Règle appliquée** : aucun résultat n'est revendiqué sans commande exécutée. Les métriques RAG sont publiées avec leur protocole et leurs limites ; aucune cible n'est déclarée atteinte sans jeu de test adapté.

---

## 1. Synthèse

| Élément | Résultat vérifié | Verdict |
|---|---|---|
| Suite de tests `pytest` | **151 passed** historiquement ; **164 passed** après phase 11 | ✅ |
| Endpoints `/api/v1/ai/**` | 9 handlers historiques ; **11 après phase 10** (ajout de `PATCH /conversations/{id}/archive`) | ✅ implémentés |
| Identité / IDOR | `sub` uniquement ; 10 tests dédiés | ✅ |
| Refus de diagnostic / prescription FR·EN·AR | 12 tests dédiés | ✅ |
| Prompt injection (FR/EN/AR + RAG + outils) | 7 tests dédiés | ✅ |
| Tool calling contrôlé (7 outils read-only) | 17 tests dédiés | ✅ |
| Citations sans invention | 28 tests RAG dont 5 sur `CitationService` | ✅ |
| Vision sans diagnostic | 16 tests dédiés, dont question non interprétée et sans écho | ✅ |
| RAG hors ligne (jeu doré de 8 cas) | P@5 0,500 · R@5 1,000 · MRR 0,750 · refus 0,000 | ⚠️ **non validé** |
| Appel réel Ollama / ChromaDB serveur | Aucun | ⚠️ **non testé** |

**Conclusion** : le socle IA est **testé, sécurisé et honnête dans son mode dégradé**, mais il s'agit de **fondations de démonstration**, pas d'un assistant cliniquement ni opérationnellement validé. La séparation déterministe/probabiliste est respectée : `routine-ms` reste la source de vérité des conflits, le LLM n'explique que des faits fournis.

---

## 2. Protocole de test

```bash
cd ai-service
python -m pytest -q
# 151 passed in 1.11s
```

Aucun service externe n'est requis : Ollama, ChromaDB, OpenCV, pypdf et les appels réseau sont mockés ou désactivés (`OLLAMA_ENABLED=false`, `AI_AUTH_ENABLED=false` dans les fixtures de test). Les tests d'authentification utilisent des jetons HS256 signés localement **uniquement en mémoire de test** ; la production exige RS256/JWKS.

Répartition des 151 tests (collecte pytest) :

| Fichier | Tests | Domaine couvert |
|---|---|---|
| `test_auth.py` | 10 | JWT absent/malformé/expiré, issuer, JWKS sans réseau, échec fermé sans clé, admin vs user |
| `test_config.py` | 12 | Valeurs par défaut, surcharge env, validations, refus `AI_AUTH_ENABLED=false` en production |
| `test_health_metrics.py` | 8 | UP/DEGRADED, `?strict=true` → 503, métriques sans PII, correlation-ID |
| `test_conversations_idor.py` | 10 | Création/lecture/suppression par `sub`, 403 sans fuite de contenu, pagination |
| `test_chat.py` | 12 | Citation + disclaimer, 503 sans LLM, refus sans source, bornes, outils autorisés/interdits |
| `test_safety.py` | 21 | Détection FR/EN/AR, disclaimer idempotent, refus diagnostic/prescription, red flags, filtre de sortie |
| `test_prompt_injection.py` | 7 | Injection FR/EN/AR avant LLM, neutralisation dans RAG/outils, fuite de prompt système |
| `test_tools.py` | 17 | 7 outils read-only, interdiction `userId`, JSON Schema, allowlist rôle, audit sans PII |
| `test_rag.py` | 28 | SHA256, whitelist extensions, chunking, métadonnées, dédup, retrieval seuillé, citations |
| `test_vision.py` | 16 | Qualité d'image seulement, consentement, 1–5 images, EXIF, repli sans OpenCV, question ≤ 500 caractères non interprétée |
| `test_explain_and_scripts.py` | 14 | Explication de snapshot, évaluation RAG, scripts CLI, régression d'import |

---

## 3. Sécurité de l'assistant

### 3.1 Identité et isolation

- L'identité est **exclusivement** le claim `sub` du JWT vérifié. Aucun endpoint n'accepte `userId` : les champs inconnus sont rejetés en 400 (`extra="forbid"`), y compris imbriqués dans les arguments d'outils.
- 10 tests IDOR vérifient qu'un `sub` ne peut ni lire, ni supprimer, ni alimenter une conversation appartenant à un autre `sub` — le code 403 ne révèle pas le contenu.
- La vérification JWT couvre signature, `exp` et issuer ; la clé peut venir d'un PEM ou d'un JWKS Keycloak. **Échec fermé** : sans clé de vérification, toute requête authentifiée est refusée (401/503 `AUTH_CONFIG_ERROR`).
- `AI_AUTH_ENABLED=false` est **interdit** si `AI_ENVIRONMENT=production` (test de configuration dédié). Le mode développeur ajoute `devMode: true` dans les réponses.

### 3.2 Garde-fous médicaux

- Mention obligatoire « ne constitue pas un diagnostic et ne remplace pas un dermatologue » ajoutée **côté serveur** dans toutes les réponses, en FR/EN/AR, de façon idempotente.
- Les demandes de diagnostic et de prescription sont refusées **avant tout appel LLM** dans les trois langues (tests dédiés).
- Les signaux d'alerte (lésion changeante, saignement, douleur, infection, réaction sévère, grossesse, nourrisson) déclenchent une orientation vers un professionnel, sans conseil de traitement.
- Filtre de sortie : diagnostics, posologies, promesses de résultat et URLs générées sont supprimés ou refusés.

### 3.3 Prompt injection et tool calling

- RAG, historique et sorties d'outils sont enveloppés dans `<untrusted_data>` après neutralisation des lignes d'instruction ; les motifs d'injection côté utilisateur déclenchent un refus sans appel LLM.
- Le registre contient **exactement 7 outils**, tous en lecture seule. Les outils destructeurs ne peuvent pas être enregistrés. Validation JSON Schema (types, enum, bornes), liste blanche par rôle, audit **sans `sub` brut ni prompt**.
- Le LLM **demande** un outil, le backend **décide** : un outil non autorisé ou inconnu est refusé et l'audit consigne le refus. Les suggestions nécessitent une confirmation et n'écrivent jamais dans les services métier.

---

## 4. RAG : évaluation mesurée et interprétation

### 4.1 Protocole

Script : `python scripts/evaluate_rag.py` (corrigé pour être exécutable tel que documenté ; régression couverte par un test). Il ingère deux sources locales (`skin_knowledge_sample.md`, `ingredient_rules_sample.md`) dans un vector store **en mémoire** avec `DeterministicEmbedder` (embeddings lexicaux), puis évalue 8 questions sur `K=5` avec un seuil de similarité volontairement bas (0,05) pour laisser le retrieval s'exprimer.

### 4.2 Résultats bruts

| Métrique | Valeur (seuil 0,05) | Valeur (seuil de prod 0,35) | Cible provisoire de l'audit |
|---|---|---|---|
| Precision@5 | 0,500 | 0,500 | ≥ 0,80 ❌ |
| Recall@5 | 1,000 | 0,500 | ≥ 0,75 ✅ / ❌ |
| MRR | 0,750 | 0,500 | ≥ 0,70 ✅ / ❌ |
| Taux sourcé (proxy) | 1,000 | 0,500 | indication seule |
| Refus hors corpus | **0,000** | 0,500 | ≥ 0,90 ❌ |

### 4.3 Interprétation honnête

- Le jeu ne contient que **8 cas** ; l'audit exigeait **≥ 50 cas**. Les cibles sont donc **PROVISOIRES et NON VALIDÉES**.
- L'embedder de repli est **lexique** : il ne mesure pas la qualité sémantique du retrieveur réel (`nomic-embed-text` via Ollama). Les chiffres ci-dessus décrivent le mode smoke-test, **pas** la production.
- Le taux de refus de 0,000 au seuil 0,05 est un **artefact d'évaluation** : les questions hors corpus obtiennent quand même des chunks au-dessus d'un seuil très bas. Le service de production utilise `RAG_MIN_SIMILARITY=0,35` (auquel le refus passe à 0,500) et le `CitationService` supprime toute phrase non soutenue puis refuse si rien ne reste. Le test `test_retrieval_insufficient_when_all_scores_low` prouve le mécanisme de seuil.
- Aucun appel à Ollama ni à ChromaDB serveur n'a été effectué : les métriques réelles restent à mesurer avec le modèle d'embedding définitif et un jeu de 50+ questions.

**Verdict RAG** : ⚠️ **PARTIAL**. Le pipeline est complet et testé, la qualité n'est pas démontrée.

---

## 5. Vision et explication d'analyse

- `/vision/analyze` accepte 1–5 images, exige un consentement explicite, vérifie format/taille/dimensions/intégrité/EXIF et renvoie **uniquement** des contrôles de qualité. Le champ `question?` est borné à 500 caractères et renvoyé comme `NOT_INTERPRETED` : son texte n'est ni échoé ni transmis à un modèle (aucun appel Groq).
- `detectedFeatures=[]`, `confidence=null` : aucun score, pathologie, âge de peau ni diagnostic n'est produit — choix volontaire, documenté dans `knowledge_base/MODEL_AUDIT.md`.
- Sans OpenCV, netteté et luminosité sont marquées `passed=null` (non mesurées) au lieu d'être devinées.
- `/analysis/explain` exige un `snapshot` de faits fourni par l'appelant ; sans snapshot, le service refuse (422 `INSUFFICIENT_EVIDENCE`) sans fabriquer de valeurs. Les champs absents sont explicitement marqués `inconnue`/`null`.

---

## 6. Défauts trouvés et corrigés pendant la vérification

| Défaut | Correction | Preuve |
|---|---|---|
| `python scripts/<f>.py` échouait avec `ModuleNotFoundError: No module named 'app'` (README documentait cette forme) | Bootstrap `sys.path` dans les 3 scripts | Test `test_documented_script_invocations_import_app` : échec reproduit sans bootstrap, 151 tests verts avec |
| Fuite de sortie évaluée avant le filtre de sécurité | Filtre appliqué avant validation des citations | `test_model_unsafe_output_is_rejected`, `test_system_prompt_leak_in_output_is_rejected` |
| Détection de diagnostic manquante en anglais/arabe | Patterns FR/EN/AR ajoutés | `test_english_diagnosis_request_refused`, `test_arabic_diagnosis_request_refused` |
| Precision@K calculée sur K au lieu des éléments réellement retournés | Calcul sur la liste retournée | `test_evaluate_metrics_are_computed_correctly` |
| Outils inconnus non audités | Refus journalisé dans l'audit | `test_execute_unknown_tool_logs_denial` |

---

## 7. Limites résiduelles et risques

| Limite | Impact | Traitement recommandé |
|---|---|---|
| Conversations **persistées en SQLite** (mono-instance), vector store RAG encore mémoire | Pas de partage entre réplicas, ni rétention/audit | Base partagée pour multi-réplicas, politique de rétention, Chroma réel |
| Ingest `202` synchrone avec job store local | Pas de vraie file distribuée | Job Celery/RabbitMQ + suivi persistent |
| Embeddings lexicaux de repli | Qualité RAG non mesurée | Recalibrer avec `nomic-embed-text`, jeu doré ≥ 50 cas |
| ChromaDB embarqué (`PersistentClient`), non testé contre un serveur | Pas d'adaptateur réseau | Ajouter `HttpClient` si mutualisation nécessaire |
| Aucun appel Ollama réel | Timeout/qualité non vérifiés | `scripts/check_ollama.py` + manuel modèle, puis tests d'intégration |
| Pas de rate limiting distribué, modération externe ni streaming SSE | Surface d'abus | Gateway + quota par `sub` |
| JWT HS256 uniquement en test | Production non sécurisée | RS256/JWKS Keycloak, issuer/audience, échec fermé |
| Aucun modèle vision validé | Pas de score/pathologie (volontaire) | Étude clinique + audit de biais avant toute inférence |

---

## 8. Recommandation finale

- **Admissible en démonstration / PFE** : oui, avec les garde-fous et refus vérifiés.
- **Admissible en production avec données de santé réelles** : **non**. Conditions nécessaires : persistance des conversations, RS256/JWKS, embeddings et RAG évalués sur ≥ 50 cas avec Ollama réel, rate limiting, audit centralisé et modèle vision audité.
- Le service peut être démarré en option via `docker compose --profile ai up --build` ; voir `docs/DEPLOYMENT_GUIDE.md`. Le mode dégradé sans Ollama refuse de répondre plutôt que d'inventer.

> Cette évaluation ne confère aucun statut `DONE` aux exigences dépendant d'une validation réelle du modèle (R-07, R-08, R-14 complet, M-05, M-08). Voir `docs/audit/REQUIREMENTS_TRACEABILITY.md` pour les statuts retenus.

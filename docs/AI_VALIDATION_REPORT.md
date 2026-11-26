# Rapport de validation RAG — SkinBeauty AI

> **État actuel : `NEEDS_VALIDATION`.** Aucun appel Ollama réel, aucun serveur
> Chroma réel et aucune mesure de qualité n'ont été exécutés dans cet arbre de
> travail. Les seuils ci-dessous sont des **cibles à vérifier**, pas des
> résultats. Ce rapport remplace toute lecture des anciennes métriques de
> `docs/AI_EVALUATION_REPORT.md` comme preuve de validation du RAG.

## 1. Périmètre de la validation

- Jeu doré : `ai-service/knowledge_base/golden_dataset.json`, **50 cas** répartis
  en 20 conflits, 15 routines, 10 Fitzpatrick et 5 refus hors corpus.
- Corpus ingéré par le script : `skin_knowledge_sample.md`,
  `ingredient_rules_sample.md`, `fitzpatrick_sample.md`.
- Script : `ai-service/scripts/evaluate_rag.py`.
  - Sans option : smoke-test hors ligne (`DeterministicEmbedder` lexical,
    vector store mémoire). Il affiche le nombre de cas et **refuse** de
    déclarer les cibles atteintes (`NEEDS_VALIDATION`).
  - Avec `--live` : préflight Ollama (`/api/tags` avec `llama3.1:8b` et
    `nomic-embed-text` effectivement présents), embeddings via Ollama,
    `ChromaVectorStore` réel, puis seul mode autorisé à comparer les métriques
    aux cibles.
- Aucune métrique de résultat n'est reportée ici tant que la séquence du
  paragraphe 3 n'a pas été exécutée et archivée.

## 2. Seuils attendus (cibles, non mesurées ici)

| Critère | Cible | Mode autorisé |
|---|---:|---|
| `Precision@5` | ≥ **0,700** | `--live` uniquement |
| `Taux de refus hors corpus` | ≥ **0,500** | `--live` uniquement |

Le script imprime aussi `Recall@5`, `MRR` et un `taux sourcé (proxy)`, à titre
diagnostique. Le taux sourcé n'est pas une validation des citations : celles-ci
sont vérifiées séparément par `CitationService`.

## 3. Protocole d'exécution

1. **Fournir les modèles Ollama** (téléchargement manuel, jamais au moment d'une
   requête ; le service n'appelle pas `/api/pull`) :

   ```bash
   # Sur l'hôte/le conteneur Ollama desservi par OLLAMA_BASE_URL
   ollama pull llama3.1:8b
   ollama pull nomic-embed-text
   ollama list          # vérifier que les deux noms apparaissent exactement
   ```

   Si Ollama tourne dans Compose : `docker compose exec ollama ollama pull llama3.1:8b`
   puis `docker compose exec ollama ollama pull nomic-embed-text` (adapter le nom
   de service au compose déployé). Ne pas modifier le compose depuis ce chantier.

2. **Activer Chroma et les embeddings réels** dans l'environnement du script :

   ```bash
   cd ai-service
   pip install chromadb
   export OLLAMA_ENABLED=true
   export CHROMA_ENABLED=true
   export OLLAMA_CHAT_MODEL=llama3.1:8b
   export OLLAMA_EMBEDDING_MODEL=nomic-embed-text
   export CHROMA_PERSIST_DIR=./.chroma-validation   # collection dédiée, sans mélange avec les tests
   python scripts/check_ollama.py                   # doit confirmer les deux modèles
   ```

   Sous Windows PowerShell, remplacer `export X=y` par `$env:X = "y"`.
   Le script échoue explicitement si ChromaDB n'est pas installé, si un modèle
   manque ou si la collection reste vide : aucune métrique n'est alors produite.

3. **Exécuter l'évaluation** :

   ```bash
   cd ai-service
   python scripts/evaluate_rag.py --live --k 5
   ```

   La sortie doit indiquer `mode=LIVE Ollama+Chroma`, `cas=50` puis les quatre
   métriques. Le verdict `ATTEINTE` / `NON ATTEINTE` n'est imprimé que dans ce
   mode. Une exécution sans `--live` imprime obligatoirement
   `NEEDS_VALIDATION` et ne peut pas servir de preuve.

4. **Archiver la preuve** : console complète, versions `ollama --version`,
   noms/digests des deux modèles, version de `chromadb`, valeur de `k`, et
   empreinte du jeu doré. Mettre à jour le présent document avec les valeurs
   brutes observées **et seulement celles-ci**, puis changer l'état si et
   seulement si les deux cibles sont atteintes.

## 4. Interprétation et garde-fous

- Les réponses du chat restent soumises au seuil `RAG_MIN_SIMILARITY` et au
  `CitationService` : un score de retrieval seul ne valide pas une citation.
- Le jeu couvre FR/EN/AR et les cinq cas de refus sont hors corpus ; aucun
  résultat de ce script n'autorise un diagnostic, un score de peau, un âge de
  peau ou une prédiction dermatologique.
- Le jeu est une copie pédagogique de règles déterministes : `routine-ms`
  demeure la source de vérité des conflits ; le LLM n'en crée aucun.
- `AI_REDIS_URL` et `AI_STORAGE_*` n'influencent pas cette évaluation ; ils
  concernent respectivement la limitation distribuée et le stockage privé
  optionnel décrits dans `docs/AI_ARCHITECTURE.md`.

# Base de connaissances (fondation)

Sources actuellement fournies **uniquement pour démonstration** :

- `skin_knowledge_sample.md` — fiche cosmétique pédagogique, non validée médicalement ;
- `ingredient_rules_sample.md` — copie en lecture seule des 8 règles déterministes de `routine-ms` ;
- `fitzpatrick_sample.md` — copie pédagogique des règles cosmétiques par phototype (aucun diagnostic ni score) ;
- `golden_dataset.json` — 50 cas (20 conflits, 15 routines, 10 Fitzpatrick, 5 refus). Les cibles P@5 ≥ 0,700 et Refus ≥ 0,500 restent **non validées** tant que l'évaluation n'a pas tourné avec Ollama et Chroma réels ;
- `MODEL_AUDIT.md` — fiche d'audit vision (aucun modèle déployé).

Whitelist d'ingestion : `.pdf`, `.txt`, `.md` ; taille maximale configurable
(`RAG_MAX_SOURCE_BYTES`) ; empreinte SHA-256 pour dédup ; métadonnées
obligatoires dont `license` et `validated_by`. Aucune source non audité n'est
acceptée. En production, ces exemples doivent être remplacés par des documents
réellement validés et versionnés.

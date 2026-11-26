# Base de connaissances (fondation)

Sources actuellement fournies **uniquement pour démonstration** :

- `skin_knowledge_sample.md` — fiche cosmétique pédagogique, non validée médicalement ;
- `ingredient_rules_sample.md` — copie en lecture seule des 8 règles déterministes de `routine-ms` ;
- `golden_dataset.json` — 8 cas de smoke-test RAG (les cibles de l'audit restent provisoires) ;
- `MODEL_AUDIT.md` — fiche d'audit vision (aucun modèle déployé).

Whitelist d'ingestion : `.pdf`, `.txt`, `.md` ; taille maximale configurable
(`RAG_MAX_SOURCE_BYTES`) ; empreinte SHA-256 pour dédup ; métadonnées
obligatoires dont `license` et `validated_by`. Aucune source non audité n'est
acceptée. En production, ces exemples doivent être remplacés par des documents
réellement validés et versionnés.

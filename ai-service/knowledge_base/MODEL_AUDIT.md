# Fiche d'audit modèle / vision — état réel

**Statut : AUCUN MODÈLE DE VISION DÉPLOYÉ.** Le endpoint `/api/v1/ai/vision/analyze`
renvoie uniquement `status=QUALITY_ONLY`, `detectedFeatures=[]` et
`confidence=null`. Aucun score de peau, aucune pathologie et aucun âge de peau
ne sont produits.

Champs requis avant toute adoption future d'un modèle (non renseignés à ce jour) :

| Champ | État |
|---|---|
| Nom / version / checksum du modèle | MISSING |
| Source et licence du modèle | MISSING |
| Licence et provenance du jeu de données | MISSING |
| Consentement et anonymisation des images | MISSING (consentement déclaratif seul aujourd'hui) |
| Taille et distribution démographique (Fitzpatrick I–VI, genre, âge) | MISSING |
| Métriques par sous-groupe et biais identifiés | MISSING |
| Limites d'usage, date de validation, responsable | MISSING |
| Inférence sur mineur | INTERDITE tant que la fiche n'est pas validée |

Les contrôles de qualité disponibles sont : format (PNG/JPEG), taille,
dimensions, intégrité, orientation EXIF et — si OpenCV est installé — netteté
(variance du Laplacian) et luminosité. Sans OpenCV, ces deux derniers sont
marqués `passed=null` (non mesurés), jamais estimés.

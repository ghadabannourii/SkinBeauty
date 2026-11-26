"""Copie en lecture seule des 8 règles déterministes de routine-ms.

ATTENTION : routine-ms reste la source de vérité pour la détection des
conflits et les alertes. Ce snapshot sert uniquement à fournir des faits à
l'explication ; il ne déclenche aucune écriture, aucune alerte et aucune décision.
"""

from __future__ import annotations

INGREDIENT_RULES: tuple[dict[str, str], ...] = (
    {"ingredient_a": "Retinol", "ingredient_b": "Vitamin C", "severity": "medium", "recommendation": "Utiliser à des moments différents (matin/soir)."},
    {"ingredient_a": "Retinol", "ingredient_b": "AHA/BHA", "severity": "high", "recommendation": "Alterner les soirs pour éviter l'irritation."},
    {"ingredient_a": "Retinol", "ingredient_b": "Benzoyl Peroxide", "severity": "high", "recommendation": "Ne jamais combiner."},
    {"ingredient_a": "Vitamin C", "ingredient_b": "AHA/BHA", "severity": "medium", "recommendation": "Espacer de quelques heures."},
    {"ingredient_a": "Niacinamide", "ingredient_b": "Vitamin C", "severity": "low", "recommendation": "Compatible à dose modérée."},
    {"ingredient_a": "Retinol", "ingredient_b": "Hyaluronic Acid", "severity": "low", "recommendation": "Appliquer l'acide hyaluronique après le rétinol."},
    {"ingredient_a": "AHA/BHA", "ingredient_b": "Benzoyl Peroxide", "severity": "medium", "recommendation": "Utiliser en alternance."},
    {"ingredient_a": "SPF", "ingredient_b": "AHA/BHA", "severity": "low", "recommendation": "Appliquer le SPF après les acides."},
)

INGREDIENT_INFORMATION: dict[str, dict[str, str]] = {
    "retinol": {
        "name": "Retinol",
        "role": "Actif cosmétique courant, utilisé dans les routines du soir.",
        "source": "routine_ms_ingredient_rules_snapshot",
    },
    "vitamin c": {
        "name": "Vitamin C",
        "role": "Actif cosmétique courant, utilisé dans les routines du matin.",
        "source": "routine_ms_ingredient_rules_snapshot",
    },
    "niacinamide": {
        "name": "Niacinamide",
        "role": "Actif cosmétique courant (routine du soir dans le moteur de règles).",
        "source": "routine_ms_ingredient_rules_snapshot",
    },
    "aha/bha": {
        "name": "AHA/BHA",
        "role": "Famille d'acides exfoliants présents dans la base de règles.",
        "source": "routine_ms_ingredient_rules_snapshot",
    },
    "glycerin": {
        "name": "Glycerin",
        "role": "Humectant présent dans le nettoyant du matin.",
        "source": "routine_ms_ingredient_rules_snapshot",
    },
    "hyaluronic acid": {
        "name": "Hyaluronic Acid",
        "role": "Humectant présent dans les crèmes hydratantes du moteur de règles.",
        "source": "routine_ms_ingredient_rules_snapshot",
    },
    "spf": {
        "name": "SPF",
        "role": "Protection solaire présente dans la routine du matin.",
        "source": "routine_ms_ingredient_rules_snapshot",
    },
    "benzoyl peroxide": {
        "name": "Benzoyl Peroxide",
        "role": "Actif figurant dans la base de conflits du moteur de règles.",
        "source": "routine_ms_ingredient_rules_snapshot",
    },
}

RULE_VERSION = "routine-ms-snapshot-v1"

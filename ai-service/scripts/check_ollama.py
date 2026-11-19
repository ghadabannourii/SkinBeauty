"""Diagnostic Ollama : modèles configurés présents ou non, SANS téléchargement.

Usage : python scripts/check_ollama.py
Code de sortie 0 si Ollama accessible avec les deux modèles, 1 sinon.
"""

from __future__ import annotations

import asyncio
import sys
from pathlib import Path

# `python scripts/check_ollama.py` place scripts/ sur sys.path, pas la racine.
# Ce bootstrap rend les commandes du README exécutables telles quelles, sans
# changer le comportement de `python -m scripts.check_ollama` ni des tests.
_ROOT = str(Path(__file__).resolve().parent.parent)
if _ROOT not in sys.path:
    sys.path.insert(0, _ROOT)

from app.core.config import get_settings
from app.services.ollama_client import OllamaClient


async def main() -> int:
    settings = get_settings()
    client = OllamaClient(settings)
    report = await client.health()
    print(f"OLLAMA_BASE_URL={settings.OLLAMA_BASE_URL}")
    print(f"OLLAMA_ENABLED={settings.OLLAMA_ENABLED}")
    print(f"available={report['available']}")
    print(f"chat_model={settings.OLLAMA_CHAT_MODEL} present={settings.OLLAMA_CHAT_MODEL in report['models']}")
    print(f"embedding_model={settings.OLLAMA_EMBEDDING_MODEL} present={settings.OLLAMA_EMBEDDING_MODEL in report['models']}")
    if not report["available"]:
        print("Ollama indisponible : le service fonctionne en mode dégradé (aucune réponse inventée).")
        return 1
    missing = [
        model
        for model in (settings.OLLAMA_CHAT_MODEL, settings.OLLAMA_EMBEDDING_MODEL)
        if model not in report["models"]
    ]
    if missing:
        print(f"Modèles absents : {', '.join(missing)}. Téléchargez-les manuellement (aucun pull automatique).")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))

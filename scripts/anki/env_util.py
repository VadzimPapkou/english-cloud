"""Load project .env and resolve common Anki paths."""

from __future__ import annotations

import os
from pathlib import Path


PROJECT_ROOT = Path(__file__).resolve().parents[2]


def load_dotenv(path: Path | None = None) -> None:
    env_path = path or (PROJECT_ROOT / ".env")
    if not env_path.exists():
        example = PROJECT_ROOT / ".env.example"
        env_path = example if example.exists() else env_path
    if not env_path.exists():
        return
    for line in env_path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        os.environ.setdefault(key, value)


def get_config() -> dict:
    load_dotenv()
    return {
        "anki_deck": os.environ.get("ANKI_DECK", "English::Apothecary"),
        "anki_connect_url": os.environ.get(
            "ANKI_CONNECT_URL", "http://127.0.0.1:8765"
        ),
        "anki_model_name": os.environ.get("ANKI_MODEL_NAME", "English Vocab Enrich"),
        "groq_api_key": os.environ.get("GROQ_API_KEY", ""),
        "groq_model": os.environ.get("GROQ_MODEL", "llama-3.3-70b-versatile"),
        "project_root": PROJECT_ROOT,
    }

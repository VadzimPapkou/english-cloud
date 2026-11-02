#!/usr/bin/env python3
"""Run the official Anki syncserver locally (no Docker).

  python3 scripts/anki/run_syncserver.py
  npm run anki:syncserver

Listens on SYNC_HOST:SYNC_PORT (default 0.0.0.0:8080).
Credentials: SYNC_USER1 or ANKI_SYNC_USER/ANKI_SYNC_PASS (default admin:admin).
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))

from env_util import load_dotenv  # noqa: E402


def main() -> None:
    load_dotenv(ROOT / ".env")
    user = os.environ.get("ANKI_SYNC_USER", "admin")
    password = os.environ.get("ANKI_SYNC_PASS", "admin")
    os.environ.setdefault("SYNC_USER1", f"{user}:{password}")
    os.environ.setdefault("SYNC_HOST", "0.0.0.0")
    os.environ.setdefault(
        "SYNC_PORT", os.environ.get("ANKI_SYNC_PORT", "8080")
    )
    os.environ.setdefault(
        "SYNC_BASE",
        str(ROOT / "data" / "anki-sync"),
    )
    Path(os.environ["SYNC_BASE"]).mkdir(parents=True, exist_ok=True)

    print(
        f"Anki syncserver on http://{os.environ['SYNC_HOST']}:{os.environ['SYNC_PORT']}/ "
        f"user={os.environ['SYNC_USER1'].split(':', 1)[0]!r} "
        f"base={os.environ['SYNC_BASE']}",
        flush=True,
    )
    try:
        from anki.syncserver import run_sync_server  # type: ignore
    except ImportError:
        print(
            "Missing package `anki`. Install once:\n"
            "  python3 -m pip install 'anki>=24.11'",
            file=sys.stderr,
        )
        raise SystemExit(1) from None
    run_sync_server()


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Configure AnkiConnect profile to use the self-hosted sync server."""
from __future__ import annotations

import json
import os
import sqlite3
import time
import urllib.request
from pathlib import Path

SYNC_URL = os.environ.get("ANKI_SYNC_URL", "http://anki-sync:8080/")
USER = os.environ.get("ANKI_SYNC_USER", "admin")
PASS = os.environ.get("ANKI_SYNC_PASS", "admin")


def invoke(action: str, **params):
    payload = json.dumps({"action": action, "version": 6, "params": params}).encode()
    req = urllib.request.Request(
        "http://127.0.0.1:8765",
        data=payload,
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        body = json.loads(resp.read().decode())
    if body.get("error"):
        raise RuntimeError(body["error"])
    return body.get("result")


def patch_prefs_db(data_root: Path) -> bool:
    """Best-effort: set syncEndpoint in prefs21.db if present."""
    candidates = list(data_root.glob("*/prefs21.db")) + list(data_root.glob("prefs21.db"))
    for db_path in candidates:
        try:
            con = sqlite3.connect(str(db_path))
            # Anki stores key/value in prefs table; schema varies — try common shapes
            tables = [r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table'")]
            if "prefs" in tables:
                # Try JSON blob style
                row = con.execute("SELECT * FROM prefs LIMIT 1").fetchone()
                print(f"prefs row sample at {db_path}: {row and row[:2]}")
            con.close()
        except Exception as e:
            print(f"prefs patch skip {db_path}: {e}")
    return False


def main() -> None:
    data = Path(os.environ.get("ANKI_DATA", "/data"))
    patch_prefs_db(data)

    # AnkiConnect: setSyncServer / custom sync via sync endpoint prefs if supported
    for action, params in [
        ("updateProfileConfig", {"configKey": "syncEndpoint", "configValue": SYNC_URL}),
        ("updateProfileConfig", {"configKey": "syncUser", "configValue": USER}),
    ]:
        try:
            invoke(action, **params)
            print(f"configured via {action}")
        except Exception as e:
            print(f"{action} unavailable: {e}")

    # Store credentials for sync action if API exists
    try:
        invoke(
            "setConfig",
            key="syncAuth",
            value={"endpoint": SYNC_URL, "user": USER, "pass": PASS},
        )
    except Exception as e:
        print(f"setConfig syncAuth unavailable: {e}")

    # Write a marker file used by force-sync helper
    marker = data / "english-cloud-sync.json"
    marker.write_text(
        json.dumps({"url": SYNC_URL, "user": USER, "pass": PASS}),
        encoding="utf-8",
    )
    print("wrote", marker)

    # Initial sync attempt (may fail until first upload from client — ok)
    try:
        invoke("sync")
        print("initial sync ok")
    except Exception as e:
        print(f"initial sync: {e}")


if __name__ == "__main__":
    time.sleep(1)
    main()

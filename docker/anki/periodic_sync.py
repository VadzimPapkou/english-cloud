#!/usr/bin/env python3
from __future__ import annotations

import json
import os
import time
import urllib.request

PERIOD = int(os.environ.get("SYNC_PERIOD_SECONDS", "300"))
PORT = os.environ.get("ANKICONNECT_PORT", "8765")


def sync_once():
    payload = json.dumps({"action": "sync", "version": 6}).encode()
    req = urllib.request.Request(
        f"http://127.0.0.1:{PORT}",
        data=payload,
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=180) as resp:
        return resp.read().decode()


def main():
    while True:
        time.sleep(PERIOD)
        try:
            print(f"[periodic_sync] {sync_once()}", flush=True)
        except Exception as e:
            print(f"[periodic_sync] {e}", flush=True)


if __name__ == "__main__":
    main()

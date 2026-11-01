#!/bin/bash
set -euo pipefail

mkdir -p "$(dirname "$ANKI_COLLECTION_PATH")" /data/media

python3 - <<'PY'
import os
from pathlib import Path
path = Path(os.environ.get("ANKI_COLLECTION_PATH", "/data/collection.anki2"))
if not path.exists():
    from anki.collection import Collection
    col = Collection(str(path))
    col.close()
    print(f"created empty collection at {path}")
else:
    print(f"collection exists at {path}")
PY

# Prefer anki-connect-server CLI if installed
if python3 -c "import anki_connect_server" 2>/dev/null; then
  python3 -m anki_connect_server &
elif command -v anki-connect-server >/dev/null 2>&1; then
  anki-connect-server &
else
  python3 /app/server.py &
fi

SERVER_PID=$!

# Wait for API
for i in $(seq 1 60); do
  if curl -sf -X POST http://127.0.0.1:${ANKICONNECT_PORT:-8765} \
    -H 'Content-Type: application/json' \
    -d '{"action":"version","version":6}' >/dev/null 2>&1; then
    echo "AnkiConnect ready"
    break
  fi
  sleep 1
done

# Initial sync (may no-op until first notes)
python3 - <<'PY' || true
import json, os, urllib.request
url = f"http://127.0.0.1:{os.environ.get('ANKICONNECT_PORT','8765')}"
payload = json.dumps({"action":"sync","version":6}).encode()
req = urllib.request.Request(url, data=payload, headers={"Content-Type":"application/json"})
try:
    with urllib.request.urlopen(req, timeout=120) as r:
        print("initial sync:", r.read().decode())
except Exception as e:
    print("initial sync skipped:", e)
PY

python3 /app/periodic_sync.py &
wait $SERVER_PID

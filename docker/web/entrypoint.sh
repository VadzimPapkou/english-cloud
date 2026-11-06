#!/bin/bash
set -euo pipefail
cd /app
if [ -f apps/web/server.js ]; then SERVER=apps/web/server.js
elif [ -f server.js ]; then SERVER=server.js
else echo "Next standalone server.js not found"; ls -la /app; exit 1; fi

if [ -n "${DATABASE_URL:-}" ] && [ -f /app/scripts/db/bootstrap.mjs ]; then
  echo "bootstrap: starting"
  # Do not abort container start, but surface failure clearly in logs.
  node /app/scripts/db/bootstrap.mjs || echo "BOOTSTRAP_FAILED (app will start anyway)"
elif [ -n "${DATABASE_URL:-}" ]; then
  echo "bootstrap: scripts/db/bootstrap.mjs missing"
fi

exec node "$SERVER"

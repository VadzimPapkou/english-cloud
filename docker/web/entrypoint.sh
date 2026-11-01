#!/bin/bash
set -euo pipefail
cd /app
if [ -f apps/web/server.js ]; then SERVER=apps/web/server.js
elif [ -f server.js ]; then SERVER=server.js
else echo "Next standalone server.js not found"; ls -la /app; exit 1; fi

if [ -n "${DATABASE_URL:-}" ] && [ -f /app/scripts/sql/001_init.sql ]; then
  node <<'NODE' || true
const fs=require('fs');
const {Client}=require('pg');
(async()=>{
  const c=new Client({connectionString:process.env.DATABASE_URL});
  await c.connect();
  await c.query(fs.readFileSync('/app/scripts/sql/001_init.sql','utf8'));
  await c.end();
  console.log('schema migrated');
})().catch(e=>{console.error('migrate',e);});
NODE
fi
exec node "$SERVER"

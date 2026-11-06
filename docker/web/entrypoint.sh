#!/bin/bash
set -euo pipefail
cd /app
if [ -f apps/web/server.js ]; then SERVER=apps/web/server.js
elif [ -f server.js ]; then SERVER=server.js
else echo "Next standalone server.js not found"; ls -la /app; exit 1; fi

if [ -n "${DATABASE_URL:-}" ] && [ -f /app/scripts/sql/001_init.sql ]; then
  # Schema bootstrap (idempotent CREATE IF NOT EXISTS in 001_init + later files via node).
  node <<'NODE' || true
const fs=require('fs');
const path=require('path');
const {createRequire}=require('module');
function loadPg(){
  for (const entry of ['/app/apps/web/server.js','/app/apps/web/package.json','/app/package.json']) {
    if (!fs.existsSync(entry)) continue;
    try { return createRequire(entry)('pg'); } catch {}
  }
  return require('pg');
}
(async()=>{
  const {Client}=loadPg();
  const c=new Client({connectionString:process.env.DATABASE_URL});
  await c.connect();
  const sqlDir='/app/scripts/sql';
  await c.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    filename TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
  const files=fs.readdirSync(sqlDir).filter(f=>f.endsWith('.sql')).sort();
  for (const file of files) {
    const already=await c.query('SELECT 1 FROM schema_migrations WHERE filename=$1',[file]);
    if (already.rowCount) { console.log('skip', file); continue; }
    await c.query('BEGIN');
    try {
      await c.query(fs.readFileSync(path.join(sqlDir,file),'utf8'));
      await c.query('INSERT INTO schema_migrations (filename) VALUES ($1)',[file]);
      await c.query('COMMIT');
      console.log('migrated', file);
    } catch (e) {
      await c.query('ROLLBACK');
      throw e;
    }
  }
  await c.end();
  console.log('schema migrated');
})().catch(e=>{console.error('migrate',e);});
NODE

  # Seed CEFR words only when table is empty (SEED_WORDS=1 to force).
  if [ -f /app/scripts/db/seed-words-if-empty.mjs ]; then
    node /app/scripts/db/seed-words-if-empty.mjs || echo "words seed failed (continuing)"
  fi
fi
exec node "$SERVER"

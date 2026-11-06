#!/usr/bin/env node
/**
 * Docker/web bootstrap: SQL migrations + CEFR words seed.
 * Retries DB connect; exits 0 after logging failures so the app still starts,
 * but prints a clear BOOTSTRAP_FAILED line for logs.
 */
import { createHash } from "crypto";
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = process.env.PROJECT_ROOT
  ? path.resolve(process.env.PROJECT_ROOT)
  : path.resolve(__dirname, "../..");

const BATCH = 500;
const SEED_NAME = "words";
const CEFR = new Set(["A1", "A2", "B1", "B2", "C1", "C2"]);
const MAX_DB_ATTEMPTS = 30;

function loadPg() {
  const candidates = [
    path.join(root, "apps/web/server.js"),
    path.join(root, "apps/web/package.json"),
    path.join(root, "node_modules/pg/package.json"),
    path.join(root, "package.json"),
  ];
  const errors = [];
  for (const entry of candidates) {
    if (!fs.existsSync(entry)) continue;
    try {
      return createRequire(entry)("pg");
    } catch (e) {
      errors.push(`${entry}: ${e.message}`);
    }
  }
  try {
    return createRequire(import.meta.url)("pg");
  } catch (e) {
    errors.push(`import.meta: ${e.message}`);
    throw new Error(`cannot load pg:\n${errors.join("\n")}`);
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function parseCsv(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.length > 0);
  if (lines.length < 2) return [];
  const header = lines[0].split(",").map((h) => h.trim());
  const idx = Object.fromEntries(header.map((h, i) => [h, i]));
  const out = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(",");
    const lemma = (cols[idx.lemma] || "").trim().toLowerCase();
    const cefr = (cols[idx.cefr] || "").trim().toUpperCase();
    if (!lemma || !CEFR.has(cefr)) continue;
    const rank = cols[idx.freq_rank];
    const count = cols[idx.freq_count];
    out.push({
      lemma,
      cefr,
      freq_rank: rank && String(rank).trim() ? Number(rank) : null,
      freq_count: count && String(count).trim() ? Number(count) : null,
      source: (cols[idx.source] || "import").trim() || "import",
      pos: (cols[idx.pos] || "").trim() || null,
    });
  }
  return out;
}

async function connectWithRetry(Client, databaseUrl) {
  let last;
  for (let i = 1; i <= MAX_DB_ATTEMPTS; i++) {
    const client = new Client({ connectionString: databaseUrl });
    try {
      await client.connect();
      console.log("bootstrap: db connected (attempt", i + ")");
      return client;
    } catch (e) {
      last = e;
      console.warn(`bootstrap: db wait ${i}/${MAX_DB_ATTEMPTS}: ${e.message}`);
      try {
        await client.end();
      } catch {
        /* ignore */
      }
      await sleep(2000);
    }
  }
  throw last;
}

async function migrate(client) {
  const sqlDir = path.join(root, "scripts/sql");
  if (!fs.existsSync(sqlDir)) {
    console.log("bootstrap: no scripts/sql, skip migrate");
    return;
  }
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  const files = fs.readdirSync(sqlDir).filter((f) => f.endsWith(".sql")).sort();
  for (const file of files) {
    const already = await client.query(
      "SELECT 1 FROM schema_migrations WHERE filename=$1",
      [file],
    );
    if (already.rowCount) {
      console.log("bootstrap: skip", file);
      continue;
    }
    await client.query("BEGIN");
    try {
      await client.query(fs.readFileSync(path.join(sqlDir, file), "utf8"));
      await client.query("INSERT INTO schema_migrations (filename) VALUES ($1)", [
        file,
      ]);
      await client.query("COMMIT");
      console.log("bootstrap: migrated", file);
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    }
  }
}

async function seedWords(client) {
  const csvPath = path.join(root, "data/words/cefr-lemmas.csv");
  const force =
    process.env.SEED_WORDS === "1" || process.env.SEED_WORDS === "true";
  if (!fs.existsSync(csvPath)) {
    throw new Error(`words csv missing at ${csvPath}`);
  }

  await client.query(`
    CREATE TABLE IF NOT EXISTS data_seeds (
      name TEXT PRIMARY KEY,
      version TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  const csvBytes = fs.readFileSync(csvPath);
  const version = createHash("sha256").update(csvBytes).digest("hex").slice(0, 16);
  const parsed = parseCsv(csvBytes.toString("utf8"));
  if (parsed.length === 0) throw new Error("words csv parsed 0 rows");

  const { rows } = await client.query("SELECT COUNT(*)::int AS n FROM words");
  const n = rows[0].n;
  const prev = await client.query(
    `SELECT version FROM data_seeds WHERE name = $1`,
    [SEED_NAME],
  );
  const applied = prev.rows[0]?.version ?? null;

  if (!force && n > 0 && applied === version) {
    console.log("bootstrap: words skip version match", version, "rows", n);
    return;
  }

  // Empty table, version missing/mismatch, or force → full replace.
  console.log("bootstrap: words seed", {
    force,
    version,
    applied,
    before: n,
    rows: parsed.length,
  });

  await client.query("BEGIN");
  try {
    await client.query("TRUNCATE words");
    for (let i = 0; i < parsed.length; i += BATCH) {
      const chunk = parsed.slice(i, i + BATCH);
      await client.query(
        `INSERT INTO words (lemma, cefr, freq_rank, freq_count, source, pos)
         SELECT * FROM UNNEST($1::text[], $2::text[], $3::int[], $4::int[], $5::text[], $6::text[])
         ON CONFLICT (lemma) DO UPDATE SET
           cefr = EXCLUDED.cefr,
           freq_rank = EXCLUDED.freq_rank,
           freq_count = EXCLUDED.freq_count,
           source = EXCLUDED.source,
           pos = EXCLUDED.pos`,
        [
          chunk.map((r) => r.lemma),
          chunk.map((r) => r.cefr),
          chunk.map((r) => r.freq_rank),
          chunk.map((r) => r.freq_count),
          chunk.map((r) => r.source),
          chunk.map((r) => r.pos),
        ],
      );
    }
    await client.query(
      `INSERT INTO data_seeds (name, version, applied_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (name) DO UPDATE SET
         version = EXCLUDED.version,
         applied_at = NOW()`,
      [SEED_NAME, version],
    );
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  }

  const after = await client.query("SELECT COUNT(*)::int AS n FROM words");
  console.log("bootstrap: words seeded", after.rows[0].n, "version", version);
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.log("bootstrap: no DATABASE_URL, skip");
    return;
  }

  const { Client } = loadPg();
  const client = await connectWithRetry(Client, databaseUrl);
  try {
    await migrate(client);
    await seedWords(client);
    console.log("bootstrap: ok");
  } finally {
    await client.end();
  }
}

main().catch((e) => {
  console.error("BOOTSTRAP_FAILED", e);
  process.exitCode = 1;
});

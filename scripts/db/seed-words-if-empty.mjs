#!/usr/bin/env node
/**
 * Plain-node seed used by docker entrypoint (no tsx).
 * Seeds data/words/cefr-lemmas.csv when words is empty, or when SEED_WORDS=1.
 */
import fs from "fs";
import path from "path";
import { createRequire } from "module";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = process.env.PROJECT_ROOT
  ? path.resolve(process.env.PROJECT_ROOT)
  : path.resolve(__dirname, "../..");

const BATCH = 500;
const CEFR = new Set(["A1", "A2", "B1", "B2", "C1", "C2"]);

function loadPg() {
  const candidates = [
    path.join(root, "apps/web/server.js"),
    path.join(root, "apps/web/package.json"),
    path.join(root, "package.json"),
  ];
  for (const entry of candidates) {
    if (!fs.existsSync(entry)) continue;
    try {
      return createRequire(entry)("pg");
    } catch {
      /* try next */
    }
  }
  return createRequire(import.meta.url)("pg");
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

async function main() {
  const { Client } = loadPg();
  const csvPath = path.join(root, "data/words/cefr-lemmas.csv");
  const force = process.env.SEED_WORDS === "1" || process.env.SEED_WORDS === "true";
  if (!fs.existsSync(csvPath)) {
    console.log("words seed skipped: csv missing");
    return;
  }

  const databaseUrl =
    process.env.DATABASE_URL || "postgres://english:english@127.0.0.1:5432/english";
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();

  const { rows } = await client.query("SELECT COUNT(*)::int AS n FROM words");
  const n = rows[0].n;
  if (n > 0 && !force) {
    console.log("words seed skipped: already", n);
    await client.end();
    return;
  }

  const parsed = parseCsv(fs.readFileSync(csvPath, "utf8"));
  if (parsed.length === 0) {
    console.log("words seed skipped: empty csv");
    await client.end();
    return;
  }

  await client.query("BEGIN");
  try {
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
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  }

  const after = await client.query("SELECT COUNT(*)::int AS n FROM words");
  console.log("words seeded", after.rows[0].n);
  await client.end();
}

main().catch((e) => {
  console.error("words seed failed", e);
  process.exitCode = 1;
});

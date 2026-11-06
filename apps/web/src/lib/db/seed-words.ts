/**
 * Idempotent seed of `words` from data/words/cefr-lemmas.csv.
 *
 * Default (migrate / docker): replace when CSV hash ≠ data_seeds.words version
 * (or table empty). Same CSV → skip.
 *
 * Usage:
 *   npm run seed:words                 # versioned replace-if-needed
 *   npm run seed:words -- --replace    # always truncate + load
 *   npm run seed:words -- --if-empty   # only when words is empty
 *   SEED_WORDS=1 …                     # force replace (ignore version)
 */
import { createHash } from "crypto";
import fs from "fs";
import path from "path";
import { Client } from "pg";

const BATCH = 500;
const SEED_NAME = "words";
const CEFR = new Set(["A1", "A2", "B1", "B2", "C1", "C2"]);

export type WordRow = {
  lemma: string;
  cefr: string;
  freq_rank: number | null;
  freq_count: number | null;
  source: string;
  pos: string | null;
};

export type SeedWordsOptions = {
  csv?: string;
  replace?: boolean;
  /** Skip when words already has rows (legacy; prefer versioned default). */
  ifEmpty?: boolean;
  /**
   * Replace when CSV content hash differs from data_seeds (default true for migrate).
   * Set false only with --if-empty for empty-only behavior.
   */
  ifNeeded?: boolean;
  client?: Client;
  databaseUrl?: string;
};

function projectRoot(): string {
  if (process.env.PROJECT_ROOT) return path.resolve(process.env.PROJECT_ROOT);
  const fromCwd = path.resolve(process.cwd(), "../..");
  const fromFile = path.resolve(__dirname, "../../../../../");
  for (const dir of [fromCwd, fromFile]) {
    if (fs.existsSync(path.join(dir, "data/words"))) return dir;
  }
  return fromCwd;
}

export function defaultCsvPath(): string {
  return path.join(projectRoot(), "data/words/cefr-lemmas.csv");
}

export function csvVersion(csvBytes: Buffer | string): string {
  return createHash("sha256").update(csvBytes).digest("hex").slice(0, 16);
}

function parseArgs(argv: string[]): SeedWordsOptions {
  const opts: SeedWordsOptions = { ifNeeded: true };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--csv" && argv[i + 1]) {
      opts.csv = path.resolve(argv[++i]);
    } else if (argv[i] === "--replace") {
      opts.replace = true;
      opts.ifNeeded = false;
    } else if (argv[i] === "--if-empty") {
      opts.ifEmpty = true;
      opts.ifNeeded = false;
    }
  }
  return opts;
}

function parseIntOrNull(v: string): number | null {
  const t = v.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

/** Minimal CSV splitter for our flat vocabulary file (no nested quotes needed). */
export function parseCsv(text: string): WordRow[] {
  const lines = text.split(/\r?\n/).filter((l) => l.length > 0);
  if (lines.length < 2) return [];
  const header = lines[0].split(",").map((h) => h.trim());
  const idx = Object.fromEntries(header.map((h, i) => [h, i]));
  for (const col of ["lemma", "cefr", "freq_rank", "freq_count", "source", "pos"]) {
    if (idx[col] == null) throw new Error(`csv missing column: ${col}`);
  }

  const out: WordRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(",");
    const lemma = (cols[idx.lemma] || "").trim().toLowerCase();
    const cefr = (cols[idx.cefr] || "").trim().toUpperCase();
    if (!lemma || !CEFR.has(cefr)) continue;
    out.push({
      lemma,
      cefr,
      freq_rank: parseIntOrNull(cols[idx.freq_rank] || ""),
      freq_count: parseIntOrNull(cols[idx.freq_count] || ""),
      source: (cols[idx.source] || "import").trim() || "import",
      pos: (cols[idx.pos] || "").trim() || null,
    });
  }
  return out;
}

async function ensureDataSeedsTable(client: Client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS data_seeds (
      name TEXT PRIMARY KEY,
      version TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}

async function upsertBatch(client: Client, rows: WordRow[]) {
  if (rows.length === 0) return;
  await client.query(
    `INSERT INTO words (lemma, cefr, freq_rank, freq_count, source, pos)
     SELECT * FROM UNNEST(
       $1::text[], $2::text[], $3::int[], $4::int[], $5::text[], $6::text[]
     )
     ON CONFLICT (lemma) DO UPDATE SET
       cefr = EXCLUDED.cefr,
       freq_rank = EXCLUDED.freq_rank,
       freq_count = EXCLUDED.freq_count,
       source = EXCLUDED.source,
       pos = EXCLUDED.pos`,
    [
      rows.map((r) => r.lemma),
      rows.map((r) => r.cefr),
      rows.map((r) => r.freq_rank),
      rows.map((r) => r.freq_count),
      rows.map((r) => r.source),
      rows.map((r) => r.pos),
    ],
  );
}

export async function seedWords(opts: SeedWordsOptions = {}): Promise<{
  seeded: boolean;
  total: number;
  version?: string;
  skipped?: string;
}> {
  const csv = opts.csv || defaultCsvPath();
  const forceEnv =
    process.env.SEED_WORDS === "1" || process.env.SEED_WORDS === "true";
  const replace = Boolean(opts.replace) || forceEnv;
  const ifEmpty = Boolean(opts.ifEmpty);
  const ifNeeded = opts.ifNeeded !== false && !ifEmpty;

  if (!fs.existsSync(csv)) {
    throw new Error(
      `CSV not found: ${csv}\nRun: python3 scripts/vocab-db/build_vocab_csv.py`,
    );
  }

  const csvBytes = fs.readFileSync(csv);
  const version = csvVersion(csvBytes);
  const rows = parseCsv(csvBytes.toString("utf8"));
  if (rows.length === 0) throw new Error(`no rows parsed from ${csv}`);

  const ownsClient = !opts.client;
  const client =
    opts.client ||
    new Client({
      connectionString:
        opts.databaseUrl ||
        process.env.DATABASE_URL ||
        "postgres://english:english@127.0.0.1:5432/english",
    });
  if (ownsClient) await client.connect();

  try {
    await ensureDataSeedsTable(client);
    const before = await client.query("SELECT COUNT(*)::int AS n FROM words");
    const n = before.rows[0].n as number;
    const prev = await client.query(
      `SELECT version FROM data_seeds WHERE name = $1`,
      [SEED_NAME],
    );
    const applied = (prev.rows[0]?.version as string | undefined) ?? null;

    console.log("csv", csv);
    console.log("rows", rows.length);
    console.log("version", version, "applied", applied);
    console.log("replace", replace, "ifNeeded", ifNeeded, "ifEmpty", ifEmpty);
    console.log("words before", n);

    if (ifEmpty && !replace && n > 0) {
      console.log("words seed skipped: already", n);
      return { seeded: false, total: n, version, skipped: "already populated" };
    }

    if (ifNeeded && !replace && n > 0 && applied === version) {
      console.log("words seed skipped: version match", version);
      return { seeded: false, total: n, version, skipped: "version match" };
    }

    // Version mismatch / first seed / force: full replace so junk lemmas drop.
    const doTruncate = replace || ifNeeded || n === 0;

    await client.query("BEGIN");
    try {
      if (doTruncate) {
        await client.query("TRUNCATE words");
        console.log("truncate words");
      }
      for (let i = 0; i < rows.length; i += BATCH) {
        await upsertBatch(client, rows.slice(i, i + BATCH));
        if ((i / BATCH) % 20 === 0) {
          console.log(`upserted ${Math.min(i + BATCH, rows.length)} / ${rows.length}`);
        }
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

    const after = await client.query(
      `SELECT cefr, COUNT(*)::int AS n FROM words GROUP BY cefr ORDER BY cefr`,
    );
    const total = await client.query("SELECT COUNT(*)::int AS n FROM words");
    console.log("words after", total.rows[0].n);
    console.log(
      "by_cefr",
      Object.fromEntries(after.rows.map((r) => [r.cefr, r.n])),
    );
    return { seeded: true, total: total.rows[0].n as number, version };
  } finally {
    if (ownsClient) await client.end();
  }
}

async function main() {
  const result = await seedWords(parseArgs(process.argv.slice(2)));
  if (!result.seeded) {
    console.log("done:", result.skipped || "skipped");
  }
}

// Only auto-run when invoked as CLI (tsx/node …/seed-words.ts), not when imported by migrate.
if (process.argv[1]?.includes("seed-words")) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

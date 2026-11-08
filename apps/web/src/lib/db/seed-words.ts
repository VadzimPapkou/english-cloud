/**
 * Idempotent seed of `words` from data/words/cefr-lemmas.csv.
 *
 * Default: INSERT … ON CONFLICT (lemma) DO NOTHING (add missing lemmas only).
 *
 * Usage:
 *   npm run seed:words                 # insert-if-not-exists per lemma
 *   npm run seed:words -- --if-empty   # no-op when words already has rows
 *   npm run seed:words -- --replace    # truncate words, then load CSV
 *   DATABASE_URL=... npm run seed:words -- --csv /path/to/cefr-lemmas.csv
 *
 * `npm run migrate` seeds when the table is empty.
 */
import fs from "fs";
import path from "path";
import { Client } from "pg";

const BATCH = 500;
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
  /** Skip when `words` already has rows (unless replace). Used by migrate. */
  ifEmpty?: boolean;
  client?: Client;
  databaseUrl?: string;
};

export function defaultCsvPath(): string {
  const candidates = [
    process.env.PROJECT_ROOT
      ? path.join(
          /* turbopackIgnore: true */ process.env.PROJECT_ROOT,
          "data",
          "words",
          "cefr-lemmas.csv",
        )
      : null,
    path.join(process.cwd(), "data", "words", "cefr-lemmas.csv"),
    path.join(process.cwd(), "..", "..", "data", "words", "cefr-lemmas.csv"),
  ].filter(Boolean) as string[];
  for (const csv of candidates) {
    if (fs.existsSync(/* turbopackIgnore: true */ csv)) return csv;
  }
  return (
    candidates[0] ??
    path.join(process.cwd(), "..", "..", "data", "words", "cefr-lemmas.csv")
  );
}

function parseArgs(argv: string[]): SeedWordsOptions {
  const opts: SeedWordsOptions = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--csv" && argv[i + 1]) {
      opts.csv = path.resolve(argv[++i]);
    } else if (argv[i] === "--replace") {
      opts.replace = true;
    } else if (argv[i] === "--if-empty") {
      opts.ifEmpty = true;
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

async function insertBatch(
  client: Client,
  rows: WordRow[],
  mode: "if-not-exists" | "upsert",
) {
  if (rows.length === 0) return;
  const lemmas = rows.map((r) => r.lemma);
  const cefrs = rows.map((r) => r.cefr);
  const ranks = rows.map((r) => r.freq_rank);
  const counts = rows.map((r) => r.freq_count);
  const sources = rows.map((r) => r.source);
  const poses = rows.map((r) => r.pos);

  const onConflict =
    mode === "upsert"
      ? `ON CONFLICT (lemma) DO UPDATE SET
           cefr = EXCLUDED.cefr,
           freq_rank = EXCLUDED.freq_rank,
           freq_count = EXCLUDED.freq_count,
           source = EXCLUDED.source,
           pos = EXCLUDED.pos`
      : `ON CONFLICT (lemma) DO NOTHING`;

  await client.query(
    `INSERT INTO words (lemma, cefr, freq_rank, freq_count, source, pos)
     SELECT * FROM UNNEST(
       $1::text[], $2::text[], $3::int[], $4::int[], $5::text[], $6::text[]
     )
     ${onConflict}`,
    [lemmas, cefrs, ranks, counts, sources, poses],
  );
}

export async function seedWords(opts: SeedWordsOptions = {}): Promise<{
  seeded: boolean;
  total: number;
  skipped?: string;
}> {
  const csv = opts.csv || defaultCsvPath();
  const replace = Boolean(opts.replace);
  const ifEmpty = Boolean(opts.ifEmpty);
  const force =
    process.env.SEED_WORDS === "1" || process.env.SEED_WORDS === "true";

  if (!fs.existsSync(/* turbopackIgnore: true */ csv)) {
    throw new Error(
      `CSV not found: ${csv}\nRun: python3 scripts/vocab-db/build_vocab_csv.py`,
    );
  }

  const rows = parseCsv(
    fs.readFileSync(/* turbopackIgnore: true */ csv, "utf8"),
  );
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
    const before = await client.query("SELECT COUNT(*)::int AS n FROM words");
    const n = before.rows[0].n as number;
    console.log("csv", csv);
    console.log("rows", rows.length);
    console.log("replace", replace);
    console.log("ifEmpty", ifEmpty);
    console.log("words before", n);

    if (ifEmpty && !replace && !force && n > 0) {
      console.log("words seed skipped: already", n);
      return { seeded: false, total: n, skipped: "already populated" };
    }

    const mode = replace ? "upsert" : "if-not-exists";
    await client.query("BEGIN");
    try {
      if (replace) {
        await client.query("TRUNCATE words");
        console.log("truncate words");
      }
      for (let i = 0; i < rows.length; i += BATCH) {
        await insertBatch(client, rows.slice(i, i + BATCH), mode);
        if ((i / BATCH) % 20 === 0) {
          console.log(
            `inserted ${Math.min(i + BATCH, rows.length)} / ${rows.length} (${mode})`,
          );
        }
      }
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
    return { seeded: true, total: total.rows[0].n as number };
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

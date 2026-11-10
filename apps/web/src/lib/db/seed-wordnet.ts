/**
 * Seed Open English Wordnet tables from the official JSON zip / directory.
 *
 * Usage:
 *   npm run seed:wordnet
 *   npm run seed:wordnet -- --replace
 *   npm run seed:wordnet -- --zip ../../data/wordnet/english-wordnet-2025-json.zip
 *   npm run seed:wordnet -- --dir /tmp/oewn-2025-json
 *   npm run seed:wordnet -- --if-empty
 */
import fs from "fs";
import os from "os";
import path from "path";
import { Client } from "pg";
import AdmZip from "adm-zip";

const BATCH = 500;

/** Neon pooler drops long sessions — prefer the direct endpoint for bulk seed. */
export function preferDirectDatabaseUrl(url: string): string {
  try {
    const u = new URL(url);
    if (u.hostname.includes("-pooler.")) {
      u.hostname = u.hostname.replace("-pooler.", ".");
      return u.toString();
    }
  } catch {
    /* keep original */
  }
  return url;
}

type DbClient = {
  query: Client["query"];
  end: () => Promise<void>;
};

function createSeedClient(databaseUrl: string) {
  const client = new Client({
    connectionString: databaseUrl,
    keepAlive: true,
    connectionTimeoutMillis: 60_000,
    ssl:
      databaseUrl.includes("localhost") || databaseUrl.includes("127.0.0.1")
        ? undefined
        : { rejectUnauthorized: false },
  });
  // Prevent process crash on idle disconnect; query retries handle recovery.
  client.on("error", (err) => {
    console.warn("pg client error:", err.message);
  });
  return client;
}

async function withDbRetry<T>(
  getClient: () => Client,
  setClient: (c: Client) => void,
  databaseUrl: string,
  fn: (client: Client) => Promise<T>,
): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      return await fn(getClient());
    } catch (e) {
      lastErr = e;
      const msg = e instanceof Error ? e.message : String(e);
      const retryable = /ECONNRESET|ETIMEDOUT|Connection terminated|broken pipe/i.test(
        msg,
      );
      if (!retryable || attempt === 5) throw e;
      console.warn(`db retry ${attempt}/5:`, msg);
      try {
        await getClient().end();
      } catch {
        /* ignore */
      }
      const next = createSeedClient(databaseUrl);
      await next.connect();
      await next.query("SET statement_timeout = 0");
      await next.query("SET idle_in_transaction_session_timeout = 0");
      setClient(next);
    }
  }
  throw lastErr;
}

const REL_KEYS = new Set([
  "hypernym",
  "hyponym",
  "similar",
  "also",
  "antonym",
  "entails",
  "causes",
  "attribute",
  "exemplifies",
  "mero_part",
  "mero_member",
  "mero_substance",
  "holo_part",
  "holo_member",
  "holo_substance",
  "domain_topic",
  "domain_region",
  "has_domain_topic",
  "has_domain_region",
]);

type SynsetRow = {
  id: string;
  pos: string;
  definition: string;
  examples: string[];
  members: string[];
  ili: string | null;
};

type EntryRow = {
  lemma: string;
  pos: string;
  phonetic_us: string | null;
  phonetic_gb: string | null;
};

type SenseRow = {
  id: string;
  lemma: string;
  pos: string;
  synset_id: string;
  sense_n: number;
};

type RelRow = {
  src_synset: string;
  rel: string;
  dst_synset: string;
};

type Pronunciation = { value?: string; variety?: string };

type EntryPosBody = {
  sense?: Array<{ id?: string; synset?: string }>;
  pronunciation?: Pronunciation[];
};

type SynsetBody = {
  definition?: string[];
  example?: string[];
  members?: string[];
  partOfSpeech?: string;
  ili?: string;
  [key: string]: unknown;
};

export type SeedWordnetOptions = {
  zip?: string;
  dir?: string;
  replace?: boolean;
  ifEmpty?: boolean;
  client?: Client;
  databaseUrl?: string;
};

function projectRoot(): string {
  if (process.env.PROJECT_ROOT) return process.env.PROJECT_ROOT;
  const cwd = process.cwd();
  if (fs.existsSync(path.join(cwd, "data", "wordnet"))) return cwd;
  const up = path.join(cwd, "..", "..");
  if (fs.existsSync(path.join(up, "data", "wordnet"))) return up;
  return cwd;
}

export function defaultZipPath(): string {
  return path.join(
    projectRoot(),
    "data",
    "wordnet",
    "english-wordnet-2025-json.zip",
  );
}

function parseArgs(argv: string[]): SeedWordnetOptions {
  const opts: SeedWordnetOptions = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--zip" && argv[i + 1]) {
      opts.zip = path.resolve(argv[++i]);
    } else if (argv[i] === "--dir" && argv[i + 1]) {
      opts.dir = path.resolve(argv[++i]);
    } else if (argv[i] === "--replace") {
      opts.replace = true;
    } else if (argv[i] === "--if-empty") {
      opts.ifEmpty = true;
    }
  }
  return opts;
}

function pickPhonetic(
  prons: Pronunciation[] | undefined,
  variety: "US" | "GB",
): string | null {
  if (!prons?.length) return null;
  const hit = prons.find(
    (p) => (p.variety || "").toUpperCase() === variety && p.value?.trim(),
  );
  const raw = (hit?.value || prons.find((p) => p.value?.trim())?.value || "")
    .trim();
  if (!raw) return null;
  return raw.startsWith("/") ? raw : `/${raw}/`;
}

const OEWN_JSON_ZIP_URL =
  "https://github.com/globalwordnet/english-wordnet/releases/download/2025-edition/english-wordnet-2025-json.zip";

async function ensureZip(zipPath: string): Promise<string> {
  if (fs.existsSync(zipPath)) return zipPath;

  const tmpZip = path.join(os.tmpdir(), "english-wordnet-2025-json.zip");
  if (fs.existsSync(tmpZip)) return tmpZip;

  console.log("downloading", OEWN_JSON_ZIP_URL);
  const res = await fetch(OEWN_JSON_ZIP_URL, {
    headers: { "User-Agent": "english-cloud-seed-wordnet" },
    redirect: "follow",
    signal: AbortSignal.timeout(180_000),
  });
  if (!res.ok) {
    throw new Error(`wordnet zip download HTTP ${res.status}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 1_000_000) {
    throw new Error(`wordnet zip too small (${buf.length} bytes)`);
  }

  try {
    fs.mkdirSync(path.dirname(zipPath), { recursive: true });
    fs.writeFileSync(zipPath, buf);
    return zipPath;
  } catch {
    fs.writeFileSync(tmpZip, buf);
    return tmpZip;
  }
}

async function resolveJsonDir(opts: SeedWordnetOptions): Promise<{
  dir: string;
  cleanup: (() => void) | null;
}> {
  if (opts.dir) {
    if (!fs.existsSync(opts.dir)) {
      throw new Error(`wordnet dir not found: ${opts.dir}`);
    }
    return { dir: opts.dir, cleanup: null };
  }

  const zip = await ensureZip(opts.zip || defaultZipPath());
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "oewn-json-"));
  const archive = new AdmZip(zip);
  archive.extractAllTo(tmp, true);
  return {
    dir: tmp,
    cleanup: () => {
      fs.rmSync(tmp, { recursive: true, force: true });
    },
  };
}

function listJsonFiles(dir: string): string[] {
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => path.join(dir, f))
    .sort();
}

export function parseWordnetJson(dir: string): {
  synsets: SynsetRow[];
  entries: EntryRow[];
  senses: SenseRow[];
  rels: RelRow[];
} {
  const synsets: SynsetRow[] = [];
  const entries: EntryRow[] = [];
  const senses: SenseRow[] = [];
  const rels: RelRow[] = [];
  const seenSynset = new Set<string>();
  const seenEntry = new Set<string>();
  const seenSense = new Set<string>();
  const seenRel = new Set<string>();

  for (const file of listJsonFiles(dir)) {
    const base = path.basename(file);
    const raw = JSON.parse(fs.readFileSync(file, "utf8")) as unknown;

    if (base === "frames.json") continue;

    if (base.startsWith("entries-")) {
      const map = raw as Record<string, Record<string, EntryPosBody>>;
      for (const [lemmaRaw, poses] of Object.entries(map)) {
        const lemma = lemmaRaw.trim().toLowerCase();
        if (!lemma || !poses || typeof poses !== "object") continue;
        for (const [pos, body] of Object.entries(poses)) {
          if (!body || typeof body !== "object") continue;
          const entryKey = `${lemma}\0${pos}`;
          if (!seenEntry.has(entryKey)) {
            seenEntry.add(entryKey);
            entries.push({
              lemma,
              pos,
              phonetic_us: pickPhonetic(body.pronunciation, "US"),
              phonetic_gb: pickPhonetic(body.pronunciation, "GB"),
            });
          }
          const senseList = body.sense || [];
          for (let i = 0; i < senseList.length; i++) {
            const s = senseList[i]!;
            const sid = (s.id || "").trim();
            const synsetId = (s.synset || "").trim();
            if (!sid || !synsetId) continue;
            if (seenSense.has(sid)) continue;
            seenSense.add(sid);
            senses.push({
              id: sid,
              lemma,
              pos,
              synset_id: synsetId,
              sense_n: i,
            });
          }
        }
      }
      continue;
    }

    const map = raw as Record<string, SynsetBody>;
    for (const [id, body] of Object.entries(map)) {
      if (!body || typeof body !== "object") continue;
      if (seenSynset.has(id)) continue;
      seenSynset.add(id);
      const defs = (body.definition || [])
        .map((d) => String(d).trim())
        .filter(Boolean);
      const definition = defs.join("; ") || "(no definition)";
      const examples = (body.example || [])
        .map((e) => String(e).trim())
        .filter(Boolean);
      const members = (body.members || [])
        .map((m) => String(m).trim().toLowerCase())
        .filter(Boolean);
      const pos = String(body.partOfSpeech || id.slice(-1) || "?").trim();
      synsets.push({
        id,
        pos,
        definition,
        examples,
        members,
        ili: body.ili ? String(body.ili) : null,
      });

      for (const [key, val] of Object.entries(body)) {
        if (!REL_KEYS.has(key)) continue;
        if (!Array.isArray(val)) continue;
        for (const target of val) {
          const dst = String(target || "").trim();
          if (!dst) continue;
          const relKey = `${id}\0${key}\0${dst}`;
          if (seenRel.has(relKey)) continue;
          seenRel.add(relKey);
          rels.push({ src_synset: id, rel: key, dst_synset: dst });
        }
      }
    }
  }

  return { synsets, entries, senses, rels };
}

function logProgress(label: string, done: number, total: number) {
  if (done === total || done % (BATCH * 10) < BATCH) {
    console.log(`${label} ${Math.min(done, total)} / ${total}`);
  }
}

async function insertSynsets(client: Client, rows: SynsetRow[]) {
  for (let i = 0; i < rows.length; i += BATCH) {
    const chunk = rows.slice(i, i + BATCH);
    // jsonb_to_recordset avoids node-pg nested text[][] binding issues.
    await client.query(
      `INSERT INTO wn_synset (id, pos, definition, examples, members, ili)
       SELECT
         x.id,
         x.pos,
         x.definition,
         COALESCE(
           (SELECT array_agg(v) FROM jsonb_array_elements_text(x.examples) AS v),
           '{}'
         ),
         COALESCE(
           (SELECT array_agg(v) FROM jsonb_array_elements_text(x.members) AS v),
           '{}'
         ),
         x.ili
       FROM jsonb_to_recordset($1::jsonb) AS x(
         id text,
         pos text,
         definition text,
         examples jsonb,
         members jsonb,
         ili text
       )
       ON CONFLICT (id) DO UPDATE SET
         pos = EXCLUDED.pos,
         definition = EXCLUDED.definition,
         examples = EXCLUDED.examples,
         members = EXCLUDED.members,
         ili = EXCLUDED.ili`,
      [JSON.stringify(chunk)],
    );
    logProgress("synsets", i + chunk.length, rows.length);
  }
}

async function insertEntries(client: Client, rows: EntryRow[]) {
  for (let i = 0; i < rows.length; i += BATCH) {
    const chunk = rows.slice(i, i + BATCH);
    await client.query(
      `INSERT INTO wn_entry (lemma, pos, phonetic_us, phonetic_gb)
       SELECT * FROM UNNEST(
         $1::text[], $2::text[], $3::text[], $4::text[]
       )
       ON CONFLICT (lemma, pos) DO UPDATE SET
         phonetic_us = EXCLUDED.phonetic_us,
         phonetic_gb = EXCLUDED.phonetic_gb`,
      [
        chunk.map((r) => r.lemma),
        chunk.map((r) => r.pos),
        chunk.map((r) => r.phonetic_us),
        chunk.map((r) => r.phonetic_gb),
      ],
    );
    logProgress("entries", i + chunk.length, rows.length);
  }
}

async function insertSenses(client: Client, rows: SenseRow[]) {
  for (let i = 0; i < rows.length; i += BATCH) {
    const chunk = rows.slice(i, i + BATCH);
    await client.query(
      `INSERT INTO wn_sense (id, entry_id, synset_id, sense_n)
       SELECT s.id, e.id, s.synset_id, s.sense_n
       FROM UNNEST(
         $1::text[], $2::text[], $3::text[], $4::text[], $5::int[]
       ) AS s(id, lemma, pos, synset_id, sense_n)
       JOIN wn_entry e ON e.lemma = s.lemma AND e.pos = s.pos
       JOIN wn_synset syn ON syn.id = s.synset_id
       ON CONFLICT (id) DO UPDATE SET
         entry_id = EXCLUDED.entry_id,
         synset_id = EXCLUDED.synset_id,
         sense_n = EXCLUDED.sense_n`,
      [
        chunk.map((r) => r.id),
        chunk.map((r) => r.lemma),
        chunk.map((r) => r.pos),
        chunk.map((r) => r.synset_id),
        chunk.map((r) => r.sense_n),
      ],
    );
    logProgress("senses", i + chunk.length, rows.length);
  }
}

async function insertRels(client: Client, rows: RelRow[]) {
  // Skip edges whose target synset is missing (rare cross-file gaps).
  for (let i = 0; i < rows.length; i += BATCH) {
    const chunk = rows.slice(i, i + BATCH);
    await client.query(
      `INSERT INTO wn_rel (src_synset, rel, dst_synset)
       SELECT s.src, s.rel, s.dst
       FROM UNNEST($1::text[], $2::text[], $3::text[]) AS s(src, rel, dst)
       JOIN wn_synset a ON a.id = s.src
       JOIN wn_synset b ON b.id = s.dst
       ON CONFLICT DO NOTHING`,
      [
        chunk.map((r) => r.src_synset),
        chunk.map((r) => r.rel),
        chunk.map((r) => r.dst_synset),
      ],
    );
    logProgress("rels", i + chunk.length, rows.length);
  }
}

export async function seedWordnet(opts: SeedWordnetOptions = {}): Promise<{
  seeded: boolean;
  synsets: number;
  entries: number;
  senses: number;
  rels: number;
  skipped?: string;
}> {
  const replace = Boolean(opts.replace);
  const ifEmpty = Boolean(opts.ifEmpty);
  const { dir, cleanup } = await resolveJsonDir(opts);

  const rawUrl =
    opts.databaseUrl ||
    process.env.DATABASE_URL ||
    "postgres://english:english@127.0.0.1:5432/english";
  const databaseUrl = preferDirectDatabaseUrl(rawUrl);
  if (databaseUrl !== rawUrl) {
    console.log("using direct DB host (skipped -pooler)");
  }

  const ownsClient = !opts.client;
  let client = opts.client || createSeedClient(databaseUrl);
  if (ownsClient) await client.connect();

  const run = <T,>(fn: (c: Client) => Promise<T>) =>
    withDbRetry(
      () => client,
      (c) => {
        client = c;
      },
      databaseUrl,
      fn,
    );

  try {
    await run(async (c) => {
      await c.query("SET statement_timeout = 0");
      await c.query("SET idle_in_transaction_session_timeout = 0");
    });

    const before = await run((c) =>
      c.query(`
      SELECT
        (SELECT COUNT(*)::int FROM wn_synset) AS synsets,
        (SELECT COUNT(*)::int FROM wn_entry) AS entries
    `),
    );
    const synsetsBefore = before.rows[0].synsets as number;
    const entriesBefore = before.rows[0].entries as number;
    console.log("wordnet dir", dir);
    console.log("replace", replace);
    console.log("ifEmpty", ifEmpty);
    console.log("wn before", { synsets: synsetsBefore, entries: entriesBefore });

    if (ifEmpty && !replace && entriesBefore > 0) {
      console.log("wordnet seed skipped: already", entriesBefore, "entries");
      return {
        seeded: false,
        synsets: synsetsBefore,
        entries: entriesBefore,
        senses: 0,
        rels: 0,
        skipped: "already populated",
      };
    }

    console.log("parsing JSON…");
    const parsed = parseWordnetJson(dir);
    console.log("synsets", parsed.synsets.length);
    console.log("entries", parsed.entries.length);
    console.log("senses", parsed.senses.length);
    console.log("rels", parsed.rels.length);

    // Only wipe on --replace so interrupted Neon seeds can resume.
    if (replace) {
      await run((c) =>
        c.query(
          "TRUNCATE wn_rel, wn_sense, wn_entry, wn_synset RESTART IDENTITY",
        ),
      );
      console.log("truncate wn_*");
    }
    console.log("inserting synsets…");
    await run((c) => insertSynsets(c, parsed.synsets));
    console.log("inserting entries…");
    await run((c) => insertEntries(c, parsed.entries));
    console.log("inserting senses…");
    await run((c) => insertSenses(c, parsed.senses));
    try {
      console.log("inserting rels…");
      await run((c) => insertRels(c, parsed.rels));
    } catch (e) {
      console.warn(
        "wn_rel seed failed (lookup still works):",
        e instanceof Error ? e.message : e,
      );
    }

    const counts = await run((c) =>
      c.query(`
      SELECT
        (SELECT COUNT(*)::int FROM wn_synset) AS synsets,
        (SELECT COUNT(*)::int FROM wn_entry) AS entries,
        (SELECT COUNT(*)::int FROM wn_sense) AS senses,
        (SELECT COUNT(*)::int FROM wn_rel) AS rels
    `),
    );
    const row = counts.rows[0];
    console.log("wn after", row);
    return {
      seeded: true,
      synsets: row.synsets as number,
      entries: row.entries as number,
      senses: row.senses as number,
      rels: row.rels as number,
    };
  } finally {
    cleanup?.();
    if (ownsClient) await client.end();
  }
}

async function main() {
  const result = await seedWordnet(parseArgs(process.argv.slice(2)));
  if (!result.seeded) {
    console.log("done:", result.skipped || "skipped");
  } else {
    console.log("done");
  }
}

if (process.argv[1]?.includes("seed-wordnet")) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

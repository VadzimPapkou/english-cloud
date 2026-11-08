import fs from "fs";
import path from "path";
import { Client } from "pg";
import { seedWords } from "./seed-words";

export function sqlMigrationsDir(): string {
  const fromEnv = process.env.PROJECT_ROOT
    ? path.resolve(process.env.PROJECT_ROOT, "scripts/sql")
    : null;
  const fromCwd = path.resolve(process.cwd(), "../../scripts/sql");
  const fromCwdAlt = path.resolve(process.cwd(), "scripts/sql");
  const fromFile = path.resolve(__dirname, "../../../../scripts/sql");
  for (const dir of [fromEnv, fromCwd, fromCwdAlt, fromFile]) {
    if (dir && fs.existsSync(dir)) return dir;
  }
  throw new Error("scripts/sql not found");
}

export type MigrateResult = {
  applied: string[];
  skipped: string[];
  seeded: boolean;
  seedTotal: number | null;
  seedSkipped: string | null;
};

export type RunMigrationsOptions = {
  databaseUrl?: string;
  /** When true (CLI default), seed CEFR lemmas if `words` is empty. */
  seedIfEmpty?: boolean;
  client?: Client;
};

export async function runMigrations(
  opts: RunMigrationsOptions = {},
): Promise<MigrateResult> {
  const databaseUrl =
    opts.databaseUrl ||
    process.env.DATABASE_URL ||
    "postgres://english:english@127.0.0.1:5432/english";
  const dir = sqlMigrationsDir();
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  const ownClient = !opts.client;
  const client =
    opts.client || new Client({ connectionString: databaseUrl });
  if (ownClient) await client.connect();

  const applied: string[] = [];
  const skipped: string[] = [];

  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    for (const file of files) {
      const already = await client.query(
        "SELECT 1 FROM schema_migrations WHERE filename = $1",
        [file],
      );
      if (already.rowCount) {
        skipped.push(file);
        continue;
      }
      const sql = fs.readFileSync(path.join(dir, file), "utf8");
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query(
          "INSERT INTO schema_migrations (filename) VALUES ($1)",
          [file],
        );
        await client.query("COMMIT");
        applied.push(file);
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      }
    }

    let seeded = false;
    let seedTotal: number | null = null;
    let seedSkipped: string | null = null;

    if (opts.seedIfEmpty) {
      const result = await seedWords({ client, ifEmpty: true });
      seeded = result.seeded;
      seedTotal = result.total;
      seedSkipped = result.skipped ?? null;
    }

    return { applied, skipped, seeded, seedTotal, seedSkipped };
  } finally {
    if (ownClient) await client.end();
  }
}

async function main() {
  const result = await runMigrations({ seedIfEmpty: true });
  for (const file of result.skipped) console.log("skip", file);
  for (const file of result.applied) console.log("migrated", file);
  if (result.seeded) {
    console.log("seeded", result.seedTotal);
  } else if (result.seedSkipped) {
    console.log(result.seedSkipped);
  }
}

// Only auto-run when invoked as CLI (tsx/node …/migrate.ts), not when imported by API.
if (process.argv[1]?.includes("migrate")) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

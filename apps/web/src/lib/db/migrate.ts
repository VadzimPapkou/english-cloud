import fs from "fs";
import path from "path";
import { Client } from "pg";
import { seedWords } from "./seed-words";

function sqlDir(): string {
  const fromEnv = process.env.PROJECT_ROOT
    ? path.resolve(process.env.PROJECT_ROOT, "scripts/sql")
    : null;
  const fromCwd = path.resolve(process.cwd(), "../../scripts/sql");
  const fromFile = path.resolve(__dirname, "../../../../scripts/sql");
  for (const dir of [fromEnv, fromCwd, fromFile]) {
    if (dir && fs.existsSync(dir)) return dir;
  }
  throw new Error("scripts/sql not found");
}

async function main() {
  const databaseUrl =
    process.env.DATABASE_URL || "postgres://english:english@127.0.0.1:5432/english";
  const dir = sqlDir();
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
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
      console.log("skip", file);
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
      console.log("migrated", file);
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    }
  }

  // Same rule as docker bootstrap: replace when CSV hash ≠ data_seeds (or empty).
  await seedWords({ client, ifNeeded: true });

  await client.end();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

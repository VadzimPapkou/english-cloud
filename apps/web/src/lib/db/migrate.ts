import fs from "fs";
import path from "path";
import { Client } from "pg";

async function main() {
  const databaseUrl =
    process.env.DATABASE_URL || "postgres://english:english@127.0.0.1:5432/english";
  const sqlPath = path.resolve(
    process.env.PROJECT_ROOT || path.resolve(__dirname, "../../../../.."),
    "scripts/sql/001_init.sql",
  );
  // apps/web/src/lib/db -> repo root is ../../../../
  const alt = path.resolve(__dirname, "../../../../scripts/sql/001_init.sql");
  const file = fs.existsSync(sqlPath) ? sqlPath : alt;
  const sql = fs.readFileSync(file, "utf8");
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  await client.query(sql);
  await client.end();
  console.log("migrated", file);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

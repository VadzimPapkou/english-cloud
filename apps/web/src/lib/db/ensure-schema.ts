/**
 * Lazy schema heal for deploys where code lands before SQL migrate.
 * Idempotent via schema_migrations; concurrent callers share one in-flight run.
 */

import { runMigrations } from "./migrate";

let inFlight: Promise<void> | null = null;

export function isMissingRelationOrColumn(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /does not exist|undefined_column|42703|42P01/i.test(msg);
}

/** Apply pending scripts/sql migrations (no vocab seed). */
export async function ensureSchemaMigrations(): Promise<void> {
  if (!inFlight) {
    inFlight = runMigrations({ seedIfEmpty: false })
      .then(() => undefined)
      .catch((err) => {
        inFlight = null;
        throw err;
      });
  }
  await inFlight;
}

/** Retry once after auto-migrate when Postgres says a column/table is missing. */
export async function withSchemaRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (!isMissingRelationOrColumn(err)) throw err;
    await ensureSchemaMigrations();
    return await fn();
  }
}

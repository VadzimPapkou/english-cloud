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

/** Check constraints that newer migrations widen (e.g. wordnet / learners dictionary source). */
export function isHealableCheckConstraint(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    /users_anki_dictionary_source_check/i.test(msg) ||
    (/violates check constraint/i.test(msg) &&
      /anki_dictionary_source/i.test(msg))
  );
}

export function isSchemaHealableError(err: unknown): boolean {
  return isMissingRelationOrColumn(err) || isHealableCheckConstraint(err);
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

/** Retry once after auto-migrate when Postgres schema is behind the code. */
export async function withSchemaRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (!isSchemaHealableError(err)) throw err;
    await ensureSchemaMigrations();
    return await fn();
  }
}

import { getPool } from "./pool";
import { withSchemaRetry } from "./ensure-schema";

export async function getDictionaryCache(
  source: string,
  lemma: string,
): Promise<unknown | null> {
  return withSchemaRetry(async () => {
    const r = await getPool().query(
      `SELECT payload FROM dictionary_cache
       WHERE source = $1 AND lemma = $2`,
      [source, lemma.trim().toLowerCase()],
    );
    return r.rows[0]?.payload ?? null;
  });
}

export async function setDictionaryCache(
  source: string,
  lemma: string,
  payload: unknown,
): Promise<void> {
  await withSchemaRetry(async () => {
    await getPool().query(
      `INSERT INTO dictionary_cache (source, lemma, payload)
       VALUES ($1, $2, $3::jsonb)
       ON CONFLICT (source, lemma) DO NOTHING`,
      [source, lemma.trim().toLowerCase(), JSON.stringify(payload)],
    );
  });
}

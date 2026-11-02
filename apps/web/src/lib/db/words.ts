import { getPool } from "./pool";
import { isAtOrBelowBase, type CefrLevel } from "../cefr";
import type { LookupResult, UserWordStatus, WordHighlight } from "../types";
import { getUser } from "./users";

export async function lookupLemmas(
  userId: number,
  lemmas: string[],
): Promise<Record<string, LookupResult>> {
  const user = await getUser(userId);
  if (!user) throw new Error("user not found");
  const unique = [...new Set(lemmas.map((l) => l.toLowerCase()).filter(Boolean))];
  const out: Record<string, LookupResult> = {};
  if (unique.length === 0) return out;

  const pool = getPool();
  const words = await pool.query(
    `SELECT lemma, cefr FROM words WHERE lemma = ANY($1::text[])`,
    [unique],
  );
  const uws = await pool.query(
    `SELECT lemma, status, anki_note_id, anki_interval
     FROM user_words WHERE user_id = $1 AND lemma = ANY($2::text[])`,
    [userId, unique],
  );
  const wordMap = new Map(words.rows.map((r) => [r.lemma as string, r]));
  const uwMap = new Map(uws.rows.map((r) => [r.lemma as string, r]));

  for (const lemma of unique) {
    const word = wordMap.get(lemma);
    const uw = uwMap.get(lemma);
    let highlight: WordHighlight = "neutral";
    if (uw?.status === "ignored") highlight = "ignored";
    else if (uw?.status === "learning") highlight = "learning";
    else if (uw?.status === "known") highlight = "known";
    else if (word && isAtOrBelowBase(word.cefr, user.base_level as CefrLevel)) {
      highlight = "auto-familiar";
    } else {
      highlight = "unknown";
    }
    out[lemma] = {
      lemma,
      cefr: word?.cefr ?? null,
      status: (uw?.status as UserWordStatus) ?? null,
      anki_note_id: uw?.anki_note_id ?? null,
      anki_interval: uw?.anki_interval ?? null,
      highlight,
    };
  }
  return out;
}

export async function setWordStatus(
  userId: number,
  lemma: string,
  status: UserWordStatus,
  ankiNoteId?: number | null,
) {
  await getPool().query(
    `INSERT INTO user_words(user_id, lemma, status, anki_note_id, updated_at)
     VALUES ($1, $2, $3, $4, NOW())
     ON CONFLICT (user_id, lemma) DO UPDATE SET
       status = EXCLUDED.status,
       anki_note_id = COALESCE(EXCLUDED.anki_note_id, user_words.anki_note_id),
       updated_at = NOW()`,
    [userId, lemma.toLowerCase(), status, ankiNoteId ?? null],
  );
}

/** Clear Anki note link (COALESCE in setWordStatus cannot null it out). */
export async function clearAnkiNote(userId: number, lemma: string) {
  await getPool().query(
    `UPDATE user_words
     SET anki_note_id = NULL, anki_interval = NULL, updated_at = NOW()
     WHERE user_id = $1 AND lemma = $2`,
    [userId, lemma.toLowerCase()],
  );
}

/** Remove user status so highlight falls back to unknown / auto-familiar. */
export async function clearWordStatus(userId: number, lemma: string) {
  await getPool().query(
    `DELETE FROM user_words WHERE user_id = $1 AND lemma = $2`,
    [userId, lemma.toLowerCase()],
  );
}

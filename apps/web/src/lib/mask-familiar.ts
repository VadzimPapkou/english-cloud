/**
 * Approximate how many middle-dots fit one Latin letter in the subtitle sans.
 * · is typically ~half an average letter — one-per-letter masks look too short.
 */
const DOTS_PER_LETTER = 1.75;

/** Replace letter runs with enough · to approx. the run width; keep other chars. */
export function maskWordLetters(text: string): string {
  return text.replace(/\p{L}+/gu, (run) => {
    const n = Math.max(1, Math.round(run.length * DOTS_PER_LETTER));
    return "·".repeat(n);
  });
}

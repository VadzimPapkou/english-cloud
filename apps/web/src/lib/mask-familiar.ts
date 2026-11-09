import type { WordHighlight } from "./types";

/**
 * Highlights letter-masked in overlay hide/listen mode:
 * known / auto-familiar / ignored, plus neutral (no CEFR).
 * Unknown + learning stay visible.
 */
const MASK_IN_HIDE: ReadonlySet<WordHighlight> = new Set([
  "known",
  "auto-familiar",
  "ignored",
  "neutral",
]);

export function isFamiliarHighlight(highlight: WordHighlight): boolean {
  return MASK_IN_HIDE.has(highlight);
}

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

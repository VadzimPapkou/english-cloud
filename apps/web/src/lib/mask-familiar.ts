import type { WordHighlight } from "./types";

/** Statuses treated as "already known" for listen-mask on the video overlay. */
const FAMILIAR: ReadonlySet<WordHighlight> = new Set([
  "known",
  "auto-familiar",
  "ignored",
]);

export function isFamiliarHighlight(highlight: WordHighlight): boolean {
  return FAMILIAR.has(highlight);
}

/** Replace letters with middle dots; keep punctuation / digits / spaces. */
export function maskWordLetters(text: string): string {
  return text.replace(/\p{L}/gu, "·");
}

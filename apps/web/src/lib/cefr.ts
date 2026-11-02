export const CEFR_LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"] as const;
export type CefrLevel = (typeof CEFR_LEVELS)[number];

/** CSS classes from globals.css — work in light + system dark. */
export const CEFR_LEVEL_COLORS: Record<
  CefrLevel,
  { text: string; badge: string }
> = {
  A1: { text: "cefr-text-a1", badge: "cefr-badge cefr-a1" },
  A2: { text: "cefr-text-a2", badge: "cefr-badge cefr-a2" },
  B1: { text: "cefr-text-b1", badge: "cefr-badge cefr-b1" },
  B2: { text: "cefr-text-b2", badge: "cefr-badge cefr-b2" },
  C1: { text: "cefr-text-c1", badge: "cefr-badge cefr-c1" },
  C2: { text: "cefr-text-c2", badge: "cefr-badge cefr-c2" },
};

const ORDER: Record<string, number> = {
  A1: 1,
  A2: 2,
  B1: 3,
  B2: 4,
  C1: 5,
  C2: 6,
};

export function cefrRank(level: string | null | undefined): number | null {
  if (!level) return null;
  return ORDER[level.toUpperCase()] ?? null;
}

export function isAtOrBelowBase(
  wordCefr: string | null | undefined,
  baseLevel: string,
): boolean {
  const w = cefrRank(wordCefr);
  const b = cefrRank(baseLevel);
  if (w == null || b == null) return false;
  return w <= b;
}

export function isCefrLevel(v: string): v is CefrLevel {
  return (CEFR_LEVELS as readonly string[]).includes(v);
}

export function cefrLevelColor(level: string | null | undefined) {
  if (!level) return null;
  const key = level.toUpperCase();
  if (!isCefrLevel(key)) return null;
  return CEFR_LEVEL_COLORS[key];
}

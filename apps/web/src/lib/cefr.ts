export const CEFR_LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"] as const;
export type CefrLevel = (typeof CEFR_LEVELS)[number];

export const CEFR_LEVEL_COLORS: Record<CefrLevel, { text: string; badge: string }> = {
  A1: { text: "text-green-700", badge: "bg-green-100 text-green-800" },
  A2: { text: "text-lime-700", badge: "bg-lime-100 text-lime-800" },
  B1: { text: "text-amber-700", badge: "bg-amber-100 text-amber-900" },
  B2: { text: "text-orange-700", badge: "bg-orange-100 text-orange-900" },
  C1: { text: "text-red-700", badge: "bg-red-100 text-red-800" },
  C2: { text: "text-purple-700", badge: "bg-purple-100 text-purple-800" },
};

const ORDER: Record<string, number> = { A1: 1, A2: 2, B1: 3, B2: 4, C1: 5, C2: 6 };

export function cefrRank(level: string | null | undefined): number | null {
  if (!level) return null;
  return ORDER[level.toUpperCase()] ?? null;
}

export function isAtOrBelowBase(wordCefr: string | null | undefined, baseLevel: string): boolean {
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

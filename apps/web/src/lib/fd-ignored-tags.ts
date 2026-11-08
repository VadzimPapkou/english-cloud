/** Default tags filtered out of FreeDictionary senses / RU translations. */
export const DEFAULT_FD_IGNORED_TAGS = [
  "manglish",
  "india",
  "obsolete",
] as const;

/**
 * Tags offered in Settings multi-select (Wiktionary / FreeDictionary).
 * Stored values are lowercase.
 */
export const FD_IGNORABLE_TAGS = [
  "manglish",
  "india",
  "obsolete",
  "archaic",
  "dated",
  "historical",
  "rare",
  "slang",
  "vulgar",
  "offensive",
  "philippines",
  "malaysia",
  "singapore",
  "pakistan",
  "nigeria",
  "ireland",
  "scotland",
  "australia",
  "new zealand",
  "canada",
  "uk",
  "us",
] as const;

export type FdIgnorableTag = (typeof FD_IGNORABLE_TAGS)[number];

export function normalizeFdTag(raw: string): string {
  return String(raw || "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function normalizeFdIgnoredTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [...DEFAULT_FD_IGNORED_TAGS];
  }
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const key = normalizeFdTag(item);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  return out;
}

/** True if a sense/API tag should be dropped given the user's ignore list. */
export function tagIsIgnored(
  tag: string,
  ignored: ReadonlySet<string> | readonly string[],
): boolean {
  const key = normalizeFdTag(tag);
  if (!key) return false;
  const set =
    ignored instanceof Set
      ? ignored
      : new Set([...ignored].map(normalizeFdTag).filter(Boolean));
  if (set.has(key)) return true;
  // "(chiefly India)" / "India English" → tokens include "india"
  const tokens = key.split(/[\s/,;]+/).filter(Boolean);
  return tokens.some((t) => set.has(t));
}

export function senseTagsIgnored(
  tags: readonly string[] | undefined,
  ignored: ReadonlySet<string> | readonly string[],
): boolean {
  if (!tags?.length) return false;
  return tags.some((t) => tagIsIgnored(t, ignored));
}

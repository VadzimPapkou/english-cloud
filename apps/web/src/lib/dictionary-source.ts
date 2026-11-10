export const DICTIONARY_SOURCES = [
  "freedictionary",
  "cambridge",
  "wordnet",
  "learners",
] as const;

export type DictionarySource = (typeof DICTIONARY_SOURCES)[number];

export const DEFAULT_DICTIONARY_SOURCE: DictionarySource = "freedictionary";

export function isDictionarySource(value: unknown): value is DictionarySource {
  return (
    typeof value === "string" &&
    (DICTIONARY_SOURCES as readonly string[]).includes(value)
  );
}

export function dictionarySourceLabel(source: DictionarySource): string {
  switch (source) {
    case "cambridge":
      return "Cambridge Dictionary";
    case "freedictionary":
      return "FreeDictionary";
    case "wordnet":
      return "Open English Wordnet";
    case "learners":
      return "MW Learner's";
  }
}

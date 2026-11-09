export type SenseLabelKind = "grammar" | "register" | "domain" | "qualifier";

export type SenseLabel = {
  kind: SenseLabelKind;
  text: string;
};

const GRAMMAR = new Set([
  "transitive",
  "intransitive",
  "ditransitive",
  "ambitransitive",
  "ergative",
  "reflexive",
  "countable",
  "uncountable",
  "plural",
  "singular",
  "in plural",
  "plural only",
  "plural normally",
  "comparable",
  "not comparable",
  "no comparative",
  "comparative",
  "superlative",
  "positive",
  "attributive",
  "predicative",
  "pronoun",
  "determiner",
  "past",
  "present",
  "participle",
  "gerund",
  "infinitive",
  "indicative",
  "imperative",
  "subjunctive",
  "passive",
  "first person",
  "second person",
  "third person",
  "nominative",
  "objective",
  "possessive",
  "personal",
  "relative",
  "demonstrative",
  "interrogative",
  "indefinite",
  "definite",
  "stative",
  "copulative",
  "catenative",
  "form of",
  "alt of",
  "abbreviation",
  "contraction",
  "clipping",
  "ellipsis",
  "misspelling",
]);

const REGISTER = new Set([
  "obsolete",
  "archaic",
  "dated",
  "historical",
  "rare",
  "uncommon",
  "informal",
  "slang",
  "colloquial",
  "vulgar",
  "formal",
  "literary",
  "figurative",
  "figuratively",
  "by extension",
  "broadly",
  "less commonly",
  "more commonly",
  "humorous",
  "ironic",
  "euphemistic",
  "pejorative",
  "offensive",
  "uk",
  "us",
  "british",
  "american",
  "australia",
  "canadian",
  "ireland",
  "scotland",
  "new zealand",
  "india",
]);

const CROSS_REF_RE =
  /^(Alternative form of|Plural of|Present participle of|Simple past(?: and past participle)? of|Past participle of|Third-person singular simple present(?: indicative)? of|Synonym of|Antonym of|See |Compare )/i;

/** Tags from FreeDictionaryAPI that are structural / too noisy as chips. */
const SKIP_TAG = new Set([
  "alt of",
  "alternative",
  "form",
  // Usually headword-level; API repeats on every sense.
  "countable",
  "uncountable",
  "comparable",
  "not comparable",
]);

export function classifySenseLabel(raw: string): SenseLabelKind {
  const text = raw.replace(/\s+/g, " ").trim();
  const key = text.toLowerCase().replace(/-/g, " ");
  if (
    key.startsWith("of ") ||
    key.startsWith("especially ") ||
    key.startsWith("as ") ||
    key.startsWith("with ") ||
    key.startsWith("for ") ||
    key.startsWith("in ") ||
    key.startsWith("on ") ||
    key.startsWith("when ") ||
    key.startsWith("used ") ||
    key.startsWith("followed ") ||
    key.startsWith("before ") ||
    key.startsWith("after ") ||
    key.startsWith("about ")
  ) {
    return "qualifier";
  }
  if (GRAMMAR.has(key)) return "grammar";
  if (
    REGISTER.has(key) ||
    key.startsWith("chiefly ") ||
    key.startsWith("mainly ") ||
    key.startsWith("especially ")
  ) {
    return "register";
  }
  return "domain";
}

/**
 * Pull one or more leading Wiktionary `(…)` groups off a gloss and classify them.
 * Handles `(transitive, military)`, `(linguistics) (of a morpheme)`, etc.
 */
export function extractLeadingLabels(definition: string): {
  labels: SenseLabel[];
  definition: string;
} {
  let rest = definition.replace(/\s+/g, " ").trim();
  const labels: SenseLabel[] = [];
  const seen = new Set<string>();

  while (true) {
    const m = rest.match(/^\(([^)]+)\)\s*/);
    if (!m) break;
    const inner = m[1]!.replace(/\s+/g, " ").trim();
    rest = rest.slice(m[0].length).trim();
    if (!inner) continue;
    for (const part of inner.split(/,/)) {
      const text = part.replace(/\s+/g, " ").trim();
      if (!text) continue;
      const key = text.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      labels.push({ kind: classifySenseLabel(text), text });
    }
  }

  return { labels, definition: rest };
}

/** @deprecated Prefer extractLeadingLabels */
export function splitSenseDomain(definition: string): {
  domain?: string;
  definition: string;
} {
  const { labels, definition: text } = extractLeadingLabels(definition);
  const domain = labels.find((l) => l.kind === "domain")?.text;
  return domain ? { domain, definition: text } : { definition: text };
}

export function mergeSenseLabels(
  fromDefinition: SenseLabel[],
  apiTags: string[] | undefined,
): SenseLabel[] {
  const out = [...fromDefinition];
  const seen = new Set(out.map((l) => l.text.toLowerCase()));
  for (const raw of apiTags || []) {
    const text = String(raw || "").replace(/\s+/g, " ").trim();
    if (!text) continue;
    const key = text.toLowerCase();
    if (SKIP_TAG.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push({ kind: classifySenseLabel(text), text });
  }
  // Prefer domain → grammar → register → qualifier, keep the list short.
  const rank: Record<SenseLabelKind, number> = {
    domain: 0,
    grammar: 1,
    register: 2,
    qualifier: 3,
  };
  return out.sort((a, b) => rank[a.kind] - rank[b.kind]).slice(0, 5);
}

export function isCrossReference(definition: string): boolean {
  return CROSS_REF_RE.test(definition.trim());
}

export function senseDisplay(sense: {
  definition: string;
  domain?: string;
  labels?: SenseLabel[];
}): {
  labels: SenseLabel[];
  text: string;
  crossRef: boolean;
} {
  if (sense.labels?.length) {
    return {
      labels: sense.labels,
      text: sense.definition.trim(),
      crossRef: isCrossReference(sense.definition),
    };
  }
  const extracted = extractLeadingLabels(sense.definition.trim());
  const labels =
    sense.domain?.trim() &&
    !extracted.labels.some(
      (l) => l.text.toLowerCase() === sense.domain!.trim().toLowerCase(),
    )
      ? [
          ...extracted.labels,
          { kind: "domain" as const, text: sense.domain.trim() },
        ]
      : extracted.labels;
  return {
    labels,
    text: extracted.definition,
    crossRef: isCrossReference(extracted.definition),
  };
}


import lemmatize from "wink-lemmatizer";

const WORD_RE = /[A-Za-z]+(?:'[A-Za-z]+)?/g;

export type TokenSpan = {
  text: string;
  isWord: boolean;
  lemma?: string;
};

function stripPossessive(raw: string): string {
  return raw.replace(/'s$/i, "").replace(/'$/, "");
}

export function toLemma(surface: string): string {
  const cleaned = stripPossessive(surface).toLowerCase().replace(/[^a-z']/g, "");
  if (!cleaned) return "";
  const candidates = new Set<string>([
    cleaned,
    lemmatize.noun(cleaned),
    lemmatize.verb(cleaned),
    lemmatize.adjective(cleaned),
  ]);
  const list = [...candidates].filter(Boolean);
  list.sort((a, b) => a.length - b.length || a.localeCompare(b));
  return list[0] || cleaned;
}

export function tokenizeLine(line: string): TokenSpan[] {
  const tokens: TokenSpan[] = [];
  let last = 0;
  for (const match of line.matchAll(WORD_RE)) {
    const start = match.index ?? 0;
    if (start > last) tokens.push({ text: line.slice(last, start), isWord: false });
    const text = match[0];
    tokens.push({ text, isWord: true, lemma: toLemma(text) });
    last = start + text.length;
  }
  if (last < line.length) tokens.push({ text: line.slice(last), isWord: false });
  return tokens;
}

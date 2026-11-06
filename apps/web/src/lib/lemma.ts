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

/** Apostrophe-stripped contraction → head lemma already in `words` at A1/A2. */
const CONTRACTIONS: Record<string, string> = {
  aint: "be",
  arent: "be",
  cant: "can",
  couldnt: "could",
  didnt: "do",
  doesnt: "do",
  dont: "do",
  hadnt: "have",
  hasnt: "have",
  havent: "have",
  hed: "he",
  hell: "he",
  hes: "he",
  howd: "how",
  howll: "how",
  hows: "how",
  id: "i",
  ill: "i",
  im: "i",
  isnt: "be",
  itd: "it",
  itll: "it",
  ive: "i",
  lets: "let",
  mightnt: "might",
  mustnt: "must",
  neednt: "need",
  shed: "she",
  shell: "she",
  shes: "she",
  shouldnt: "should",
  thatd: "that",
  thatll: "that",
  thats: "that",
  thered: "there",
  therell: "there",
  theres: "there",
  theyd: "they",
  theyll: "they",
  theyre: "they",
  theyve: "they",
  wasnt: "be",
  wed: "we",
  well: "we",
  were: "we", // only when surface had apostrophe (we're)
  weve: "we",
  whatd: "what",
  whatll: "what",
  whats: "what",
  whens: "when",
  whered: "where",
  wheres: "where",
  whod: "who",
  wholl: "who",
  whos: "who",
  whove: "who",
  whyll: "why",
  whys: "why",
  wont: "will",
  wouldnt: "would",
  youd: "you",
  youll: "you",
  youre: "you",
  youve: "you",
};

export function toLemma(surface: string): string {
  // Strip possessives, then drop remaining apostrophes so contractions
  // match the words table (don't → do). Only expand when the surface
  // still had an apostrophe — otherwise "were"/"well"/"ill" collide.
  const lowered = stripPossessive(surface)
    .toLowerCase()
    .replace(/[^a-z']/g, "");
  if (!lowered) return "";
  const hadApostrophe = lowered.includes("'");
  const cleaned = lowered.replace(/'/g, "");
  if (!cleaned) return "";

  if (hadApostrophe) {
    const contracted = CONTRACTIONS[cleaned];
    if (contracted) return contracted;
  }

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

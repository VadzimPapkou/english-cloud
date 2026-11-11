/**
 * Lightweight lemma for caption paint — same contraction rules as apps/web,
 * without wink-lemmatizer (keeps the content/background bundles small).
 */

function stripPossessive(raw: string): string {
  return raw.replace(/'s$/i, "").replace(/'$/, "");
}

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
  were: "we",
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

function lightStem(word: string): string {
  if (word.length < 4) return word;
  if (word.endsWith("ies") && word.length > 4) return `${word.slice(0, -3)}y`;
  if (word.endsWith("ing") && word.length > 5) {
    const base = word.slice(0, -3);
    const last = base[base.length - 1];
    if (last && base.endsWith(last + last)) return base.slice(0, -1);
    return base;
  }
  if (word.endsWith("ed") && word.length > 4) {
    const base = word.slice(0, -2);
    const last = base[base.length - 1];
    if (last && base.endsWith(last + last)) return base.slice(0, -1);
    return base;
  }
  if (word.endsWith("es") && word.length > 4) return word.slice(0, -2);
  if (word.endsWith("s") && !word.endsWith("ss") && word.length > 3) {
    return word.slice(0, -1);
  }
  return word;
}

export function surfaceFromCaptionWord(text: string): string {
  const match = text.match(/[A-Za-z]+(?:'[A-Za-z]+)?/);
  return match?.[0] ?? "";
}

export function toLemma(surface: string): string {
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

  const stemmed = lightStem(cleaned);
  return stemmed.length <= cleaned.length ? stemmed : cleaned;
}

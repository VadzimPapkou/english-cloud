/**
 * Display labels for FreeDictionary / Wiktionary parts of speech and tags.
 * Keys are lowercase English (as stored on senses). Unknown keys fall back to the raw text.
 */

import type { AppLocale } from "@/i18n/config";

/** Expand abbreviated POS before translating. */
const POS_ALIASES: Record<string, string> = {
  v: "verb",
  n: "noun",
  adj: "adjective",
  adv: "adverb",
  prep: "preposition",
  conj: "conjunction",
  pron: "pronoun",
  excl: "exclamation",
  exclam: "exclamation",
  interj: "interjection",
  num: "numeral",
  det: "determiner",
  particle: "particle",
  prefix: "prefix",
  suffix: "suffix",
  infix: "infix",
  phrase: "phrase",
  proverb: "proverb",
  contraction: "contraction",
  abbreviation: "abbreviation",
  symbol: "symbol",
  letter: "letter",
  proper: "proper noun",
  "proper noun": "proper noun",
};

const POS_RU: Record<string, string> = {
  verb: "глагол",
  noun: "существительное",
  adjective: "прилагательное",
  adverb: "наречие",
  preposition: "предлог",
  conjunction: "союз",
  pronoun: "местоимение",
  exclamation: "междометие",
  interjection: "междометие",
  numeral: "числительное",
  determiner: "определитель",
  article: "артикл",
  particle: "частица",
  prefix: "приставка",
  suffix: "суффикс",
  infix: "инфикс",
  phrase: "фраза",
  proverb: "пословица",
  contraction: "сокращение",
  abbreviation: "аббревиатура",
  symbol: "символ",
  letter: "буква",
  "proper noun": "имя собственное",
  classifier: "классификатор",
  postposition: "послелог",
  "circumposition": "циркумпозиция",
};

/** Grammar / register / region / common domain chips + settings ignorable tags. */
const TAG_RU: Record<string, string> = {
  // grammar
  transitive: "переходный",
  intransitive: "непереходный",
  ditransitive: "дитранзитивный",
  ambitransitive: "амбитранзитивный",
  ergative: "эргативный",
  reflexive: "возвратный",
  countable: "исчисляемое",
  uncountable: "неисчисляемое",
  plural: "множественное",
  singular: "единственное",
  comparable: "сравнимое",
  "not comparable": "несравнимое",
  attributive: "атрибутивное",
  predicative: "предикативное",
  pronoun: "местоимение",
  determiner: "определитель",
  auxiliary: "вспомогательный",
  modal: "модальный",
  imperfective: "несовершенный вид",
  perfective: "совершенный вид",
  causative: "каузативный",
  reciprocal: "взаимный",
  impersonal: "безличный",
  mass: "вещественное",
  collective: "собирательное",

  // register / usage
  obsolete: "устаревшее",
  archaic: "архаичное",
  dated: "устаревающее",
  historical: "историческое",
  rare: "редкое",
  uncommon: "малоупотребительное",
  informal: "неформальное",
  slang: "сленг",
  colloquial: "разговорное",
  vulgar: "вульгарное",
  formal: "формальное",
  literary: "литературное",
  figurative: "переносное",
  figuratively: "переносно",
  "by extension": "в расширенном смысле",
  broadly: "в широком смысле",
  "less commonly": "реже",
  "more commonly": "чаще",
  humorous: "шутливое",
  ironic: "ироничное",
  euphemistic: "эвфемизм",
  pejorative: "уничижительное",
  offensive: "оскорбительное",
  derogatory: "уничижительное",
  childish: "детское",
  poetic: "поэтическое",
  technical: "техническое",
  internet: "интернет",
  manglish: "манглиш",
  loosely: "свободно",
  often: "часто",
  specifically: "конкретно",
  "often specifically": "часто конкретно",
  mainly: "гл. обр.",
  chiefly: "преим.",
  especially: "особ.",
  usually: "обычно",
  sometimes: "иногда",
  generally: "обычно",
  literally: "буквально",
  metaphorically: "метафорически",
  dialectal: "диалектное",
  regional: "региональное",
  euphemism: "эвфемизм",
  dysphemism: "дисфемизм",
  "of a person": "о человеке",
  "of a thing": "о предмете",
  system: "система",
  "westminster system": "вестминстерская система",

  // regions
  uk: "Великобритания",
  us: "США",
  british: "британское",
  american: "американское",
  australia: "Австралия",
  australian: "австралийское",
  canadian: "канадское",
  canada: "Канада",
  ireland: "Ирландия",
  irish: "ирландское",
  scotland: "Шотландия",
  scottish: "шотландское",
  "new zealand": "Новая Зеландия",
  india: "Индия",
  indian: "индийское",
  philippines: "Филиппины",
  malaysia: "Малайзия",
  singapore: "Сингапур",
  pakistan: "Пакистан",
  nigeria: "Нигерия",
  "south africa": "ЮАР",
  caribbean: "карибское",

  // common domains
  anatomy: "анатомия",
  biology: "биология",
  botany: "ботаника",
  chemistry: "химия",
  computing: "информатика",
  cooking: "кулинария",
  cuisine: "кухня",
  economics: "экономика",
  education: "образование",
  engineering: "инженерия",
  finance: "финансы",
  geography: "география",
  geology: "геология",
  grammar: "грамматика",
  history: "история",
  law: "право",
  linguistics: "лингвистика",
  literature: "литература",
  mathematics: "математика",
  medicine: "медицина",
  military: "военное",
  music: "музыка",
  mythology: "мифология",
  nautical: "мореходство",
  philosophy: "философия",
  physics: "физика",
  politics: "политика",
  psychology: "психология",
  religion: "религия",
  science: "наука",
  sports: "спорт",
  theatre: "театр",
  theater: "театр",
  zoology: "зоология",
  astrology: "астрология",
  astronomy: "астрономия",
  architecture: "архитектура",
  art: "искусство",
  business: "бизнес",
  "card games": "карточные игры",
  cinema: "кино",
  clothing: "одежда",
  cricket: "крикет",
  christianity: "христианство",
};

export function normalizePosKey(pos: string): string {
  const key = pos.trim().toLowerCase().replace(/\.$/, "");
  if (!key) return "";
  return POS_ALIASES[key] || key;
}

export function translatePos(pos: string, locale: AppLocale): string {
  const key = normalizePosKey(pos);
  if (!key) return "";
  if (locale === "ru") return POS_RU[key] || key;
  return key;
}

function stripChieflyPrefix(key: string): {
  prefix: "chiefly" | "mainly" | "especially" | null;
  rest: string;
} {
  for (const prefix of ["chiefly", "mainly", "especially"] as const) {
    if (key.startsWith(`${prefix} `)) {
      return { prefix, rest: key.slice(prefix.length + 1).trim() };
    }
  }
  return { prefix: null, rest: key };
}

const PREFIX_RU: Record<"chiefly" | "mainly" | "especially", string> = {
  chiefly: "преим.",
  mainly: "гл. обр.",
  especially: "особ.",
};

/** Longest-first keys so multi-word phrases win over single tokens. */
const TAG_RU_KEYS = Object.keys(TAG_RU).sort((a, b) => b.length - a.length);

/**
 * Greedy left-to-right phrase match against TAG_RU.
 * "Westminster system politics" → "вестминстерская система · политика"
 */
function translateTagCompound(key: string): string | null {
  const tokens = key.split(" ").filter(Boolean);
  if (tokens.length <= 1) return null;

  const chunks: Array<{ text: string; known: boolean }> = [];
  let i = 0;
  let translatedAny = false;
  while (i < tokens.length) {
    let matched = false;
    for (const phrase of TAG_RU_KEYS) {
      const parts = phrase.split(" ");
      if (parts.length > tokens.length - i) continue;
      if (tokens.slice(i, i + parts.length).join(" ") !== phrase) continue;
      chunks.push({ text: TAG_RU[phrase]!, known: true });
      i += parts.length;
      matched = true;
      translatedAny = true;
      break;
    }
    if (!matched) {
      chunks.push({ text: tokens[i]!, known: false });
      i += 1;
    }
  }
  if (!translatedAny) return null;

  let out = chunks[0]!.text;
  for (let j = 1; j < chunks.length; j++) {
    const prev = chunks[j - 1]!;
    const cur = chunks[j]!;
    out += prev.known && cur.known ? " · " : " ";
    out += cur.text;
  }
  return out;
}

export function translateSenseTag(tag: string, locale: AppLocale): string {
  const raw = String(tag || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!raw) return "";
  if (locale === "en") {
    if (raw === "uk" || raw === "us") return raw.toUpperCase();
    return raw;
  }

  const key = raw.toLowerCase();
  if (TAG_RU[key]) return TAG_RU[key]!;

  const { prefix, rest } = stripChieflyPrefix(key);
  if (prefix) {
    const restRu =
      TAG_RU[rest] || translateTagCompound(rest) || rest;
    return `${PREFIX_RU[prefix]} ${restRu}`;
  }

  return translateTagCompound(key) || raw;
}

/** Settings multi-select: prefer short title case in EN, RU map otherwise. */
export function translateIgnorableTag(
  tag: string,
  locale: AppLocale,
): string {
  const key = tag.toLowerCase();
  if (locale === "ru") {
    return TAG_RU[key] || translateSenseTag(tag, "ru");
  }
  if (key === "uk" || key === "us") return key.toUpperCase();
  return key.replace(/\b\w/g, (c) => c.toUpperCase());
}

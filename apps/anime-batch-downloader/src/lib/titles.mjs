export function norm(s) {
  return String(s || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’ʻ]/g, "'")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(the|a|an|season|cour|part|tv|ona|ova|movie|special)\b/g, " ")
    .replace(/\b(1st|2nd|3rd|4th|first|second|third|fourth)\b/g, (m) => {
      const map = {
        "1st": "1",
        first: "1",
        "2nd": "2",
        second: "2",
        "3rd": "3",
        third: "3",
        "4th": "4",
        fourth: "4",
      };
      return map[m] || m;
    })
    .replace(/\s+/g, " ")
    .trim();
}

export function asciiQuery(s) {
  return String(s || "")
    .replace(/[’‘ʻʼ]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .trim();
}

export function pickTitle(media) {
  return (
    media.title?.english?.trim() ||
    media.title?.romaji?.trim() ||
    media.title?.native?.trim() ||
    `AniList ${media.id}`
  );
}

export function slugify(s) {
  return norm(s).replace(/\s+/g, "-").slice(0, 80) || "anime";
}

function tokens(s) {
  return new Set(norm(s).split(" ").filter(Boolean));
}

export function jaccard(a, b) {
  const A = tokens(a);
  const B = tokens(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return inter / (A.size + B.size - inter);
}

export function queryCandidates(media) {
  const out = [];
  const push = (q) => {
    const t = asciiQuery(q);
    if (!t) return;
    if (out.some((x) => norm(x) === norm(t))) return;
    out.push(t);
  };
  push(media.title?.english);
  push(media.title?.romaji);
  for (const s of media.synonyms || []) {
    if (/[а-яА-Яぁ-んァ-ン一-龯ก-๙]/.test(s) && !/[A-Za-z]{3,}/.test(s)) continue;
    push(s);
  }
  return out;
}

export function scoreHit(media, hit, queryUsed) {
  const candidates = [
    media.title?.english,
    media.title?.romaji,
    ...(media.synonyms || []),
    queryUsed,
  ].filter(Boolean);

  let best = 0;
  let bestAgainst = null;
  for (const c of candidates) {
    const exact = norm(c) === norm(hit.title) ? 1 : 0;
    const jac = jaccard(c, hit.title);
    const s = Math.max(exact, jac * 0.95 + (exact ? 0.05 : 0));
    if (s > best) {
      best = s;
      bestAgainst = c;
    }
  }

  let bonus = 0;
  const ht = norm(hit.title);
  const title = pickTitle(media);
  const hitIsMovie = /\bmovie\b/i.test(hit.title);
  if (media.seasonYear && ht.includes(String(media.seasonYear))) bonus += 0.03;
  if (media.format === "MOVIE" && hitIsMovie) bonus += 0.08;
  if (media.format && media.format !== "MOVIE" && hitIsMovie) bonus -= 0.2;
  if (media.format === "MOVIE" && !hitIsMovie) bonus -= 0.15;
  // Prefer non-sequel when target title has no season marker
  const titleHasSeason = /\b(2nd|3rd|4th|season\s*[2-9])\b/i.test(title);
  const hitHasSeason = /\b(2nd|3rd|4th|season\s*[2-9])\b/i.test(hit.title);
  if (!titleHasSeason && hitHasSeason) bonus -= 0.15;
  for (const n of ["2", "3", "4"]) {
    const re = new RegExp(`${n}(nd|rd|th)|season ${n}|\\b${n}\\b`, "i");
    if (re.test(title) && re.test(hit.title)) bonus += 0.04;
  }

  return {
    score: Math.min(1, Math.max(0, best + bonus)),
    against: bestAgainst,
    exact: best >= 0.999 && Math.abs(bonus) < 0.01,
  };
}

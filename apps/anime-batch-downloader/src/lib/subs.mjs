/**
 * Subtitle helpers ported from apps/web/src/lib/anime/subs/util.ts
 * (dialogue VTT normalize + SRT/ASS convert) for the batch downloader.
 */

export function episodePad(n) {
  return String(n).padStart(2, "0");
}

export function cueCount(vtt) {
  return (vtt.match(/-->/g) || []).length;
}

export function normalizeVttHeader(content) {
  let body = content
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");
  body = body.replace(/^WEBVTT[^\n]*/i, "WEBVTT");
  body = body.replace(/^X-TIMESTAMP-MAP[=:][^\n]*\n?/im, "");
  if (!body.startsWith("WEBVTT")) body = `WEBVTT\n\n${body}`;
  return body.endsWith("\n") ? body : `${body}\n`;
}

export function assertDialogueVtt(content, label = "subtitle") {
  const normalized = normalizeVttHeader(content);
  if (!normalized.includes("-->") || cueCount(normalized) < 8) {
    throw new Error(`${label}: subtitle looks empty / signs-only`);
  }
  return normalized;
}

export function srtToVtt(text) {
  let body = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const lines = body
    .split("\n")
    .filter((line) => !/^\d+$/.test(line.trim()))
    .map((line) => line.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, "$1.$2"));
  body = `${lines.join("\n").trim()}\n`;
  if (!body.trimStart().startsWith("WEBVTT")) body = `WEBVTT\n\n${body}`;
  return body;
}

function assTimeToVtt(raw) {
  const m = raw.trim().match(/^(\d+):(\d{2}):(\d{2})[.:](\d{1,3})$/);
  if (!m) return raw.trim();
  const h = Number(m[1]);
  const min = m[2];
  const sec = m[3];
  let frac = m[4];
  if (frac.length === 1) frac = `${frac}00`;
  else if (frac.length === 2) frac = `${frac}0`;
  else frac = frac.slice(0, 3);
  return `${String(h).padStart(2, "0")}:${min}:${sec}.${frac}`;
}

function stripAssOverrides(text) {
  return text
    .replace(/\{[^}]*\}/g, "")
    .replace(/\\[nN]/g, "\n")
    .replace(/\\h/g, " ")
    .replace(/\\[a-zA-Z]+\d*/g, "")
    .replace(/\s+\n/g, "\n")
    .trim();
}

export function assToVtt(text) {
  const body = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const cues = [];
  for (const line of body.split("\n")) {
    if (!/^dialogue:/i.test(line)) continue;
    const payload = line.replace(/^dialogue:\s*/i, "");
    const parts = payload.split(",");
    if (parts.length < 10) continue;
    const start = assTimeToVtt(parts[1] || "");
    const end = assTimeToVtt(parts[2] || "");
    const dialogue = stripAssOverrides(parts.slice(9).join(","));
    if (!dialogue) continue;
    cues.push(`${start} --> ${end}\n${dialogue}`);
  }
  if (!cues.length) throw new Error("ASS/SSA has no Dialogue lines");
  return `WEBVTT\n\n${cues.join("\n\n")}\n`;
}

export function textToVtt(text) {
  const trimmed = text.replace(/^\uFEFF/, "").trimStart();
  if (trimmed.startsWith("WEBVTT")) {
    return text.endsWith("\n") ? text : `${text}\n`;
  }
  if (/\[script info\]/i.test(trimmed) || /^dialogue:/im.test(trimmed)) {
    return assToVtt(text);
  }
  return srtToVtt(text);
}

/** Pick best English caption track from MegaPlay/Zoko-style lists. */
export function pickEnglishTrack(tracks) {
  if (!Array.isArray(tracks) || !tracks.length) return null;
  const scored = tracks
    .map((t) => {
      const src = t.src || t.file || t.url || "";
      const label = String(t.label || "").trim();
      const lang = String(t.lang || t.language || "").toLowerCase();
      const kind = String(t.kind || "").toLowerCase();
      if (!src || kind === "thumbnails") return null;
      let score = 0;
      if (/^english$/i.test(label)) score += 100;
      if (/english/i.test(label)) score += 40;
      if (lang === "en" || lang.startsWith("en-")) score += 20;
      if (t.default) score += 5;
      return { src, label: label || "English", lang: lang || "en", score };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score);
  return scored[0] || null;
}

export async function fetchSubtitleText(url, referer) {
  const res = await fetch(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36",
      ...(referer ? { Referer: referer } : {}),
    },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`subtitle HTTP ${res.status}`);
  const text = await res.text();
  return assertDialogueVtt(textToVtt(text), url);
}

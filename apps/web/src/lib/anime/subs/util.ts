import AdmZip from "adm-zip";

export const SUBS_UA = "english-cloud/1.0";

export function env(name: string): string {
  return (process.env[name] || "").trim();
}

export function parseSeasonFromTitle(title: string): number {
  const m = title.match(/\b(?:season|s)\s*(\d+)\b/i);
  if (m?.[1]) return Math.max(1, Number(m[1]));
  return 1;
}

/** Strip season/part suffixes so feature search hits the show. */
export function cleanShowQuery(title: string): string {
  return title
    .replace(/\b(?:season|s)\s*\d+\b/gi, " ")
    .replace(/\bpart\s*\d+\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function episodePad(n: string | number): string {
  return String(n).padStart(2, "0");
}

export function cueCount(vtt: string): number {
  return (vtt.match(/-->/g) || []).length;
}

export function normalizeVttHeader(content: string): string {
  let body = content.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  body = body.replace(/^WEBVTT[^\n]*/i, "WEBVTT");
  body = body.replace(/^X-TIMESTAMP-MAP[=:][^\n]*\n?/im, "");
  if (!body.startsWith("WEBVTT")) body = `WEBVTT\n\n${body}`;
  return body.endsWith("\n") ? body : `${body}\n`;
}

export function assertDialogueVtt(content: string, label: string): string {
  const normalized = normalizeVttHeader(content);
  if (!normalized.includes("-->") || cueCount(normalized) < 40) {
    throw new Error(`${label}: subtitle file looks like signs-only / empty`);
  }
  return normalized;
}

export function srtToVtt(text: string): string {
  let body = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const lines = body
    .split("\n")
    .filter((line) => !/^\d+$/.test(line.trim()))
    .map((line) => line.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, "$1.$2"));
  body = `${lines.join("\n").trim()}\n`;
  if (!body.trimStart().startsWith("WEBVTT")) {
    body = `WEBVTT\n\n${body}`;
  }
  return body;
}

/** ASS/SSA `H:MM:SS.cs` (centiseconds) → WebVTT `HH:MM:SS.mmm`. */
function assTimeToVtt(raw: string): string {
  const m = raw.trim().match(/^(\d+):(\d{2}):(\d{2})[.:](\d{1,3})$/);
  if (!m) return raw.trim();
  const h = Number(m[1]);
  const min = m[2]!;
  const sec = m[3]!;
  let frac = m[4]!;
  if (frac.length === 1) frac = `${frac}00`;
  else if (frac.length === 2) frac = `${frac}0`;
  else frac = frac.slice(0, 3);
  return `${String(h).padStart(2, "0")}:${min}:${sec}.${frac}`;
}

function stripAssOverrides(text: string): string {
  return text
    .replace(/\{[^}]*\}/g, "")
    .replace(/\\[nN]/g, "\n")
    .replace(/\\h/g, " ")
    .replace(/\\[a-zA-Z]+\d*/g, "")
    .replace(/\s+\n/g, "\n")
    .trim();
}

export function assToVtt(text: string): string {
  const body = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const cues: string[] = [];
  for (const line of body.split("\n")) {
    if (!/^dialogue:/i.test(line)) continue;
    // Dialogue: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
    const payload = line.replace(/^dialogue:\s*/i, "");
    const parts = payload.split(",");
    if (parts.length < 10) continue;
    const start = assTimeToVtt(parts[1] || "");
    const end = assTimeToVtt(parts[2] || "");
    const dialogue = stripAssOverrides(parts.slice(9).join(","));
    if (!dialogue) continue;
    cues.push(`${start} --> ${end}\n${dialogue}`);
  }
  if (!cues.length) {
    throw new Error("ASS/SSA has no Dialogue lines");
  }
  return `WEBVTT\n\n${cues.join("\n\n")}\n`;
}

const SUB_EXT_RE = /\.(ass|ssa|srt|vtt|txt)$/i;

function decodeSubtitleBytes(raw: Buffer): string {
  // UTF-16 LE BOM
  if (raw.length >= 2 && raw[0] === 0xff && raw[1] === 0xfe) {
    return raw.subarray(2).toString("utf16le");
  }
  // UTF-16 BE BOM — swap to LE then decode
  if (raw.length >= 2 && raw[0] === 0xfe && raw[1] === 0xff) {
    const swapped = Buffer.alloc(raw.length - 2);
    for (let i = 2; i + 1 < raw.length; i += 2) {
      swapped[i - 2] = raw[i + 1]!;
      swapped[i - 1] = raw[i]!;
    }
    return swapped.toString("utf16le");
  }
  for (const enc of ["utf-8", "utf16le", "latin1"] as const) {
    try {
      const text = raw.toString(enc);
      if (
        text.includes("-->") ||
        text.includes("WEBVTT") ||
        /\[script info\]/i.test(text) ||
        /^dialogue:/im.test(text) ||
        /^\d+\s*$/m.test(text)
      ) {
        return text;
      }
    } catch {
      /* continue */
    }
  }
  return raw.toString("utf8");
}

export function textToVtt(text: string): string {
  const trimmed = text.replace(/^\uFEFF/, "").trimStart();
  if (trimmed.startsWith("WEBVTT")) {
    return text.endsWith("\n") ? text : `${text}\n`;
  }
  if (/\[script info\]/i.test(trimmed) || /^dialogue:/im.test(trimmed)) {
    return assToVtt(text);
  }
  return srtToVtt(text);
}

/** True if filename claims a specific SxxExx / NxNN / Episode N. */
export function hasEpisodeMarker(name: string): boolean {
  const base = name.replace(/^.*[\\/]/, "");
  return (
    /\bs\d+\s*e\d+\b/i.test(base) ||
    /\b\d+\s*[x×]\s*\d+\b/i.test(base) ||
    /\b(?:ep|episode)[\s._-]*\d+\b/i.test(base)
  );
}

/** Score how well a zip entry / filename matches SxxExx. */
export function scoreEpisodeFileName(
  name: string,
  season: number,
  episode: number,
): number {
  const base = name.replace(/^.*[\\/]/, "");
  const lower = base.toLowerCase();
  if (!SUB_EXT_RE.test(lower)) return -1;
  const sNum = String(season);
  const eNum = String(episode);
  // Allow S01E08 / S1E08 / S1E8 / 1x08
  const se = new RegExp(`\\bs0*${sNum}\\s*e0*${eNum}\\b`, "i");
  const nxn = new RegExp(`\\b0*${sNum}\\s*[x×]\\s*0*${eNum}\\b`, "i");
  let score = 0;
  if (se.test(base)) score += 100;
  else if (nxn.test(base)) score += 90;
  else if (
    new RegExp(`\\b(?:ep|episode)[\\s._-]*0*${eNum}\\b`, "i").test(base) &&
    !/\bs\d+/i.test(base)
  ) {
    score += 40;
  } else if (
    new RegExp(`\\be0*${eNum}\\b`, "i").test(base) &&
    !/\bs\d+/i.test(base)
  ) {
    score += 30;
  }
  if (lower.includes("sdh")) score += 5;
  if (lower.includes("dub")) score += 5;
  if (lower.includes("japanese") || lower.includes("jpn")) score -= 20;
  return score;
}

export type ZipSubtitleEntry = { name: string; data: Buffer };

export function listZipSubtitleEntries(raw: Buffer): ZipSubtitleEntry[] {
  const zip = new AdmZip(raw);
  const out: ZipSubtitleEntry[] = [];
  for (const entry of zip.getEntries()) {
    if (entry.isDirectory) continue;
    const name = entry.entryName || "";
    if (!SUB_EXT_RE.test(name)) continue;
    out.push({ name, data: entry.getData() });
  }
  return out;
}

export function pickZipEpisodeEntry(
  entries: ZipSubtitleEntry[],
  season: number,
  episode: number,
): ZipSubtitleEntry {
  if (!entries.length) throw new Error("zip has no subtitle files");

  const want = `S${episodePad(season)}E${episodePad(episode)}`;

  if (entries.length === 1) {
    const only = entries[0]!;
    const score = scoreEpisodeFileName(only.name, season, episode);
    // Accept unmarked single-file releases; reject wrong-episode singles
    // (SubDL "season" packs sometimes ship only E01).
    if (score >= 30 || !hasEpisodeMarker(only.name)) return only;
    throw new Error(
      `zip single file is ${only.name.replace(/^.*[\\/]/, "")}, want ${want}`,
    );
  }

  const ranked = entries
    .map((entry) => ({
      entry,
      score: scoreEpisodeFileName(entry.name, season, episode),
    }))
    .sort((a, b) => b.score - a.score);

  const best = ranked[0]!;
  if (best.score < 30) {
    throw new Error(
      `zip has no file for ${want} (got ${entries
        .map((e) => e.name.replace(/^.*[\\/]/, ""))
        .slice(0, 5)
        .join(", ")})`,
    );
  }
  return best.entry;
}

export type BytesToVttOptions = {
  season?: number;
  episode?: number;
};

/**
 * Convert raw download bytes (plain VTT/SRT/ASS or a zip of those) to WebVTT.
 * When season+episode are set, multi-file zips pick the matching episode file.
 */
export function bytesToVtt(raw: Buffer, opts: BytesToVttOptions = {}): string {
  let payload = raw;
  let fileName = "";

  if (raw.length >= 2 && raw[0] === 0x50 && raw[1] === 0x4b) {
    const entries = listZipSubtitleEntries(raw);
    if (!entries.length) throw new Error("zip has no subtitle files");
    const season = opts.season;
    const episode = opts.episode;
    const picked =
      season != null && episode != null
        ? pickZipEpisodeEntry(entries, season, episode)
        : entries.length === 1
          ? entries[0]!
          : (() => {
              throw new Error(
                `zip has ${entries.length} files; pass season/episode to pick one`,
              );
            })();
    payload = picked.data;
    fileName = picked.name;
  }

  const text = decodeSubtitleBytes(payload);
  const lowerName = fileName.toLowerCase();
  if (lowerName.endsWith(".ass") || lowerName.endsWith(".ssa")) {
    return assToVtt(text);
  }
  if (lowerName.endsWith(".vtt") || text.trimStart().startsWith("WEBVTT")) {
    return text.endsWith("\n") ? text : `${text}\n`;
  }
  if (lowerName.endsWith(".srt")) {
    return srtToVtt(text);
  }
  return textToVtt(text);
}

/** Prefer SDH / hearing-impaired / dub-tagged human tracks. */
export function scoreDialogueTrack(flags: {
  hearingImpaired?: boolean;
  machineTranslated?: boolean;
  aiTranslated?: boolean;
  ratings?: number;
  downloadCount?: number;
  name?: string;
  /** Prefer single-episode releases over season packs when set. */
  preferEpisodeOverSeason?: boolean;
}): number {
  let s = 0;
  if (flags.hearingImpaired) s += 50;
  if (!flags.machineTranslated) s += 30;
  if (!flags.aiTranslated) s += 30;
  s += Number(flags.ratings || 0) * 5;
  s += Math.min(Number(flags.downloadCount || 0), 5000) / 100;
  const name = (flags.name || "").toLowerCase();
  if (name.includes("sdh")) s += 20;
  if (name.includes("dub")) s += 15;
  if (name.includes("cc")) s += 5;
  if (name.includes("whisper") || name.includes("machine")) s -= 100;
  if (flags.preferEpisodeOverSeason) {
    // Incomplete "season" packs on SubDL often only ship E01; prefer ep zips.
    if (/\bs\d+e\d+\b/i.test(name) && !/\bs\d+(?!\s*e\d)/i.test(name.replace(/\bs\d+e\d+\b/gi, ""))) {
      s += 25;
    }
    if (/full.?season|season.?pack|\.s\d+\./i.test(name) && !/\bs\d+e\d+\b/i.test(name)) {
      s -= 15;
    }
  }
  return s;
}

export async function httpJson(
  url: string,
  opts: {
    method?: string;
    headers?: Record<string, string>;
    body?: unknown;
  } = {},
): Promise<{ status: number; json: unknown; raw: Buffer }> {
  const res = await fetch(url, {
    method: opts.method || "GET",
    headers: {
      Accept: "application/json",
      "User-Agent": SUBS_UA,
      ...(opts.body ? { "Content-Type": "application/json" } : {}),
      ...opts.headers,
    },
    body: opts.body != null ? JSON.stringify(opts.body) : undefined,
    signal: AbortSignal.timeout(45_000),
  });
  const raw = Buffer.from(await res.arrayBuffer());
  let json: unknown = null;
  try {
    json = JSON.parse(raw.toString("utf8"));
  } catch {
    json = null;
  }
  return { status: res.status, json, raw };
}

export async function httpBytes(
  url: string,
  headers?: Record<string, string>,
): Promise<Buffer> {
  const res = await fetch(url, {
    headers: { "User-Agent": SUBS_UA, ...headers },
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) {
    throw new Error(`download HTTP ${res.status}`);
  }
  return Buffer.from(await res.arrayBuffer());
}

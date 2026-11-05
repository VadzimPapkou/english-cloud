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

export function bytesToVtt(raw: Buffer): string {
  if (raw.length >= 2 && raw[0] === 0x50 && raw[1] === 0x4b) {
    throw new Error("zip subtitle payloads are not supported; request webvtt");
  }
  let text: string | null = null;
  for (const enc of ["utf-8", "utf16le", "latin1"] as const) {
    try {
      text = raw.toString(enc);
      if (text.includes("-->") || text.includes("WEBVTT")) break;
    } catch {
      /* continue */
    }
  }
  if (!text) text = raw.toString("utf8");
  if (text.trimStart().startsWith("WEBVTT")) {
    return text.endsWith("\n") ? text : `${text}\n`;
  }
  return srtToVtt(text);
}

/** Prefer SDH / hearing-impaired / dub-tagged human tracks. */
export function scoreDialogueTrack(flags: {
  hearingImpaired?: boolean;
  machineTranslated?: boolean;
  aiTranslated?: boolean;
  ratings?: number;
  downloadCount?: number;
  name?: string;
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

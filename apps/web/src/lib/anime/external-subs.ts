import fs from "fs";
import path from "path";
import { spawn } from "child_process";
import { englishRepoRoot } from "@/lib/default-media";
import type { FetchedSubtitle } from "@/lib/anime/hianime";
import { animeCacheDir } from "@/lib/anime/paths";

const OS_BASE = "https://api.opensubtitles.com";
const UA = "english-cloud/1.0";

type OsTrack = {
  attributes?: {
    language?: string;
    hearing_impaired?: boolean;
    machine_translated?: boolean;
    ai_translated?: boolean;
    ratings?: number;
    download_count?: number;
    files?: Array<{ file_id?: number; file_name?: string }>;
  };
};

function env(name: string): string {
  return (process.env[name] || "").trim();
}

export function parseSeasonFromTitle(title: string): number {
  const m = title.match(/\b(?:season|s)\s*(\d+)\b/i);
  if (m?.[1]) return Math.max(1, Number(m[1]));
  return 1;
}

/** Strip season/part suffixes so OpenSubtitles feature search hits the show. */
export function cleanShowQuery(title: string): string {
  return title
    .replace(/\b(?:season|s)\s*\d+\b/gi, " ")
    .replace(/\bpart\s*\d+\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function episodePad(n: string | number): string {
  return String(n).padStart(2, "0");
}

function cueCount(vtt: string): number {
  return (vtt.match(/-->/g) || []).length;
}

function normalizeVttHeader(content: string): string {
  let body = content.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  body = body.replace(/^WEBVTT[^\n]*/i, "WEBVTT");
  body = body.replace(/^X-TIMESTAMP-MAP[=:][^\n]*\n?/im, "");
  if (!body.startsWith("WEBVTT")) body = `WEBVTT\n\n${body}`;
  return body.endsWith("\n") ? body : `${body}\n`;
}

function assertDialogueVtt(content: string, label: string): string {
  const normalized = normalizeVttHeader(content);
  if (!normalized.includes("-->") || cueCount(normalized) < 40) {
    throw new Error(`${label}: subtitle file looks like signs-only / empty`);
  }
  return normalized;
}

function srtToVtt(text: string): string {
  let body = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const lines = body
    .split("\n")
    .filter((line) => !/^\d+$/.test(line.trim()))
    .map((line) =>
      line.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, "$1.$2"),
    );
  body = `${lines.join("\n").trim()}\n`;
  if (!body.trimStart().startsWith("WEBVTT")) {
    body = `WEBVTT\n\n${body}`;
  }
  return body;
}

function bytesToVtt(raw: Buffer): string {
  if (raw.length >= 2 && raw[0] === 0x50 && raw[1] === 0x4b) {
    // zip — rare; OpenSubtitles usually returns plain text for webvtt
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

async function httpJson(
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
      "User-Agent": UA,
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

async function httpBytes(
  url: string,
  headers?: Record<string, string>,
): Promise<Buffer> {
  const res = await fetch(url, {
    headers: { "User-Agent": UA, ...headers },
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) {
    throw new Error(`download HTTP ${res.status}`);
  }
  return Buffer.from(await res.arrayBuffer());
}

/** Prefer SDH / hearing-impaired / dub-tagged human tracks. */
function scoreOsTrack(attrs: NonNullable<OsTrack["attributes"]>): number {
  let s = 0;
  if (attrs.hearing_impaired) s += 50;
  if (!attrs.machine_translated) s += 30;
  if (!attrs.ai_translated) s += 30;
  s += Number(attrs.ratings || 0) * 5;
  s += Math.min(Number(attrs.download_count || 0), 5000) / 100;
  const name = (attrs.files?.[0]?.file_name || "").toLowerCase();
  if (name.includes("sdh")) s += 20;
  if (name.includes("dub")) s += 15;
  if (name.includes("whisper") || name.includes("machine")) s -= 100;
  return s;
}

async function fetchOpenSubtitles(input: {
  query: string;
  season: number;
  episode: number;
}): Promise<FetchedSubtitle> {
  const key = env("OPENSUBTITLES_API_KEY");
  if (!key) throw new Error("OPENSUBTITLES_API_KEY missing");

  let base = OS_BASE;
  const headers: Record<string, string> = {
    "Api-Key": key,
    "User-Agent": UA,
    Accept: "application/json",
  };

  const user = env("OPENSUBTITLES_USERNAME");
  const password = env("OPENSUBTITLES_PASSWORD");
  if (user && password) {
    const login = await httpJson(`${base}/api/v1/login`, {
      method: "POST",
      headers,
      body: { username: user, password },
    });
    if (login.status >= 400 || !login.json || typeof login.json !== "object") {
      throw new Error(`OpenSubtitles login failed HTTP ${login.status}`);
    }
    const lj = login.json as { token?: string; base_url?: string };
    if (lj.token) headers.Authorization = `Bearer ${lj.token}`;
    if (lj.base_url) base = `https://${lj.base_url}`;
  }

  const feat = await httpJson(
    `${base}/api/v1/features?${new URLSearchParams({
      query: input.query,
      type: "tvshow",
    })}`,
    { headers },
  );
  if (feat.status >= 400) {
    throw new Error(`OpenSubtitles features HTTP ${feat.status}`);
  }
  const items =
    (feat.json as { data?: Array<{ attributes?: { imdb_id?: number | string; title?: string } }> })
      ?.data || [];
  const imdbRaw = items[0]?.attributes?.imdb_id;
  if (imdbRaw == null) {
    throw new Error(`OpenSubtitles: no tvshow for ${JSON.stringify(input.query)}`);
  }
  const imdbNum = Number(String(imdbRaw).replace(/^tt/i, ""));
  if (!Number.isFinite(imdbNum)) {
    throw new Error("OpenSubtitles: invalid imdb id");
  }

  const subs = await httpJson(
    `${base}/api/v1/subtitles?${new URLSearchParams({
      parent_imdb_id: String(imdbNum),
      season_number: String(input.season),
      episode_number: String(input.episode),
      languages: "en",
      order_by: "download_count",
      order_direction: "desc",
    })}`,
    { headers },
  );
  if (subs.status >= 400) {
    throw new Error(`OpenSubtitles subtitles HTTP ${subs.status}`);
  }
  const tracks = ((subs.json as { data?: OsTrack[] })?.data || []).slice();
  if (!tracks.length) {
    throw new Error(
      `OpenSubtitles: no results S${episodePad(input.season)}E${episodePad(input.episode)}`,
    );
  }
  tracks.sort(
    (a, b) =>
      scoreOsTrack(b.attributes || {}) - scoreOsTrack(a.attributes || {}),
  );
  const best = tracks[0]!;
  const fileId = best.attributes?.files?.[0]?.file_id;
  const fileName = best.attributes?.files?.[0]?.file_name || "en.vtt";
  if (!fileId) throw new Error("OpenSubtitles: result has no files");

  let dl = await httpJson(`${base}/api/v1/download`, {
    method: "POST",
    headers,
    body: { file_id: fileId, sub_format: "webvtt" },
  });
  if (dl.status >= 400) {
    dl = await httpJson(`${base}/api/v1/download`, {
      method: "POST",
      headers,
      body: { file_id: fileId },
    });
  }
  if (dl.status === 406 || dl.status === 429) {
    throw new Error(`OpenSubtitles quota HTTP ${dl.status}`);
  }
  if (dl.status >= 400) {
    throw new Error(`OpenSubtitles download HTTP ${dl.status}`);
  }
  const link = (dl.json as { link?: string })?.link;
  if (!link) throw new Error("OpenSubtitles: no download link");

  const raw = await httpBytes(link);
  const content = assertDialogueVtt(bytesToVtt(raw), "OpenSubtitles");
  return {
    label: "English (dub)",
    lang: "en",
    content,
    sourceUrl: `opensubtitles:${fileName}`,
  };
}

async function fetchSubdl(input: {
  query: string;
  season: number;
  episode: number;
}): Promise<FetchedSubtitle> {
  const key = env("SUBDL_API_KEY");
  if (!key) throw new Error("SUBDL_API_KEY missing");

  const resolveUrl =
    "https://api.subdl.com/api/v1/subtitles?" +
    new URLSearchParams({
      api_key: key,
      film_name: input.query,
      type: "tv",
      languages: "EN",
      subs_per_page: "5",
    });
  const resolved = await httpJson(resolveUrl);
  if (resolved.status >= 400) {
    throw new Error(`SubDL resolve HTTP ${resolved.status}`);
  }
  const results =
    (resolved.json as { status?: boolean; results?: Array<{ imdb_id?: string; name?: string }> })
      ?.results || [];
  const imdbTt = results[0]?.imdb_id;
  if (!imdbTt) throw new Error(`SubDL: no results for ${JSON.stringify(input.query)}`);

  const trySearch = async (hi: boolean) => {
    const params = new URLSearchParams({
      api_key: key,
      imdb_id: imdbTt,
      type: "tv",
      season_number: String(input.season),
      episode_number: String(input.episode),
      languages: "EN",
      subs_per_page: "30",
    });
    if (hi) params.set("hi", "1");
    return httpJson(`https://api.subdl.com/api/v1/subtitles?${params}`);
  };

  let search = await trySearch(true);
  let list =
    (search.json as { status?: boolean; subtitles?: Array<Record<string, unknown>> })
      ?.subtitles || [];
  if (!list.length) {
    search = await trySearch(false);
    list =
      (search.json as { status?: boolean; subtitles?: Array<Record<string, unknown>> })
        ?.subtitles || [];
  }
  if (!list.length) {
    throw new Error(
      `SubDL: no subtitles S${episodePad(input.season)}E${episodePad(input.episode)}`,
    );
  }

  const scored = list
    .map((s) => {
      let sc = 0;
      if (s.hi) sc += 50;
      const name = `${s.name || ""} ${s.release_name || ""}`.toLowerCase();
      if (name.includes("sdh")) sc += 20;
      if (name.includes("dub")) sc += 15;
      if (name.includes("whisper") || name.includes("machine")) sc -= 100;
      return { s, sc };
    })
    .sort((a, b) => b.sc - a.sc);
  const best = scored[0]!.s;
  let rel = String(best.url || "");
  if (!rel) throw new Error("SubDL: subtitle has no url");
  if (!rel.startsWith("http")) {
    rel = `https://dl.subdl.com${rel.startsWith("/") ? "" : "/"}${rel}`;
  }
  const sep = rel.includes("?") ? "&" : "?";
  const dlUrl = `${rel}${sep}api_key=${encodeURIComponent(key)}`;
  const raw = await httpBytes(dlUrl, { "x-api-key": key });
  const content = assertDialogueVtt(bytesToVtt(raw), "SubDL");
  return {
    label: "English (dub)",
    lang: "en",
    content,
    sourceUrl: `subdl:${String(best.name || "en.vtt")}`,
  };
}

function runPythonDownload(input: {
  query: string;
  season: number;
  episode: number;
  outDir: string;
}): Promise<string> {
  const root = englishRepoRoot();
  const script = path.join(root, "scripts/subtitles/download.py");
  if (!fs.existsSync(script)) {
    return Promise.reject(new Error("english repo subtitle download.py missing"));
  }
  fs.mkdirSync(input.outDir, { recursive: true });
  return new Promise((resolve, reject) => {
    const child = spawn(
      "python3",
      [
        script,
        "--query",
        input.query,
        "--season",
        String(input.season),
        "--episodes",
        String(input.episode),
        "--lang",
        "en",
        "--out",
        input.outDir,
        "--prefer",
        "opensubtitles",
      ],
      {
        cwd: root,
        env: { ...process.env },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error("english download.py timed out"));
    }, 120_000);
    child.stdout.on("data", (d) => {
      stdout += String(d);
    });
    child.stderr.on("data", (d) => {
      stderr += String(d);
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      const dest = path.join(
        input.outDir,
        `S${episodePad(input.season)}E${episodePad(input.episode)}.en.vtt`,
      );
      if (code === 0 && fs.existsSync(dest) && fs.statSync(dest).size > 200) {
        resolve(dest);
        return;
      }
      reject(
        new Error(
          `english download.py failed (exit ${code}):\n${(stderr || stdout).slice(-1500)}`,
        ),
      );
    });
  });
}

function formatVttTimestamp(seconds: number): string {
  const s = Math.max(0, seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const whole = Math.floor(sec);
  const ms = Math.round((sec - whole) * 1000);
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(whole).padStart(2, "0")}.${String(ms).padStart(3, "0")}`;
}

function runFfmpeg(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", ...args], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stderr = "";
    child.stderr.on("data", (d) => {
      stderr += String(d);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg failed (exit ${code}): ${stderr.slice(-800)}`));
    });
  });
}

type WhisperSegment = { start?: number; end?: number; text?: string };

/**
 * Transcribe the local dub video with Groq Whisper → WebVTT.
 * Timing matches the exact file we play (unlike scraped CC adaptations).
 */
async function fetchGroqWhisperFromVideo(
  videoPath: string,
): Promise<FetchedSubtitle> {
  const key = env("GROQ_API_KEY");
  if (!key) throw new Error("GROQ_API_KEY missing");
  if (!fs.existsSync(videoPath)) {
    throw new Error(`video missing: ${videoPath}`);
  }

  const model = env("GROQ_WHISPER_MODEL") || "whisper-large-v3-turbo";
  const workDir = path.join(animeCacheDir(), "whisper-work");
  fs.mkdirSync(workDir, { recursive: true });
  const stamp = `${Date.now()}-${process.pid}`;
  const audioPath = path.join(workDir, `${stamp}.mp3`);

  try {
    // 16 kHz mono ~64k fits a typical episode under Groq free-tier 25 MB.
    await runFfmpeg([
      "-y",
      "-i",
      videoPath,
      "-vn",
      "-ac",
      "1",
      "-ar",
      "16000",
      "-c:a",
      "libmp3lame",
      "-b:a",
      "64k",
      audioPath,
    ]);

    const audioStat = fs.statSync(audioPath);
    const maxBytes = 24 * 1024 * 1024;
    const chunks: Array<{ file: string; offsetSec: number }> = [];

    if (audioStat.size <= maxBytes) {
      chunks.push({ file: audioPath, offsetSec: 0 });
    } else {
      // ~10 min chunks at 64 kbps ≈ 4.7 MB
      const chunkSec = 600;
      let offset = 0;
      let idx = 0;
      // probe duration via ffprobe-less trick: keep slicing until ffmpeg errors
      for (;;) {
        const part = path.join(workDir, `${stamp}.part${idx}.mp3`);
        try {
          await runFfmpeg([
            "-y",
            "-ss",
            String(offset),
            "-t",
            String(chunkSec),
            "-i",
            audioPath,
            "-ac",
            "1",
            "-ar",
            "16000",
            "-c:a",
            "libmp3lame",
            "-b:a",
            "64k",
            part,
          ]);
        } catch {
          break;
        }
        if (!fs.existsSync(part) || fs.statSync(part).size < 2000) {
          try {
            fs.unlinkSync(part);
          } catch {
            /* ignore */
          }
          break;
        }
        chunks.push({ file: part, offsetSec: offset });
        offset += chunkSec;
        idx += 1;
        if (idx > 40) break;
      }
      if (!chunks.length) throw new Error("failed to split audio for Whisper");
    }

    const allSegs: WhisperSegment[] = [];
    for (const chunk of chunks) {
      const buf = fs.readFileSync(chunk.file);
      const form = new FormData();
      form.append("file", new Blob([buf], { type: "audio/mpeg" }), path.basename(chunk.file));
      form.append("model", model);
      form.append("language", "en");
      form.append("response_format", "verbose_json");
      form.append("temperature", "0");
      form.append(
        "prompt",
        "English dubbed anime dialogue. Transcribe spoken English only.",
      );

      const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
        method: "POST",
        headers: { Authorization: `Bearer ${key}` },
        body: form,
        signal: AbortSignal.timeout(180_000),
      });
      const raw = Buffer.from(await res.arrayBuffer());
      if (!res.ok) {
        throw new Error(`Groq Whisper HTTP ${res.status}: ${raw.toString("utf8").slice(0, 400)}`);
      }
      const json = JSON.parse(raw.toString("utf8")) as {
        segments?: WhisperSegment[];
        text?: string;
      };
      const segs = json.segments || [];
      if (!segs.length && json.text?.trim()) {
        allSegs.push({
          start: chunk.offsetSec,
          end: chunk.offsetSec + 3,
          text: json.text.trim(),
        });
      } else {
        for (const seg of segs) {
          allSegs.push({
            start: (Number(seg.start) || 0) + chunk.offsetSec,
            end: (Number(seg.end) || 0) + chunk.offsetSec,
            text: String(seg.text || "").trim(),
          });
        }
      }
    }

    const lines: string[] = ["WEBVTT", ""];
    let n = 0;
    for (const seg of allSegs) {
      const text = (seg.text || "").replace(/\s+/g, " ").trim();
      if (!text || text.length < 2) continue;
      const start = Number(seg.start) || 0;
      let end = Number(seg.end) || start + 1.5;
      if (end <= start) end = start + 1.2;
      n += 1;
      lines.push(String(n));
      lines.push(`${formatVttTimestamp(start)} --> ${formatVttTimestamp(end)}`);
      lines.push(text);
      lines.push("");
    }
    const content = assertDialogueVtt(lines.join("\n"), "groq-whisper");
    return {
      label: "English (dub)",
      lang: "en",
      content,
      sourceUrl: `groq-whisper:${path.basename(videoPath)}`,
    };
  } finally {
    for (const f of fs.readdirSync(workDir)) {
      if (!f.startsWith(stamp)) continue;
      try {
        fs.unlinkSync(path.join(workDir, f));
      } catch {
        /* ignore */
      }
    }
  }
}

/**
 * Download English dialogue captions timed for the **dub** audio track.
 * Caller (`ensureModeSubtitles`) persists into Postgres; reuse DB rows first.
 * Providers: OpenSubtitles → SubDL → english download.py → Groq Whisper on video.
 * (ani.pm archived — docs/anime-dub-subs.md)
 */
export async function fetchDubDialogueSubtitles(input: {
  title: string;
  episode: string;
  season?: number;
  videoPath?: string | null;
}): Promise<FetchedSubtitle> {
  const season = input.season ?? parseSeasonFromTitle(input.title);
  const episode = Number(input.episode);
  if (!Number.isFinite(episode) || episode <= 0) {
    throw new Error(`Bad episode number: ${input.episode}`);
  }
  const query = cleanShowQuery(input.title);

  const errors: string[] = [];

  if (env("OPENSUBTITLES_API_KEY")) {
    try {
      return await fetchOpenSubtitles({ query, season, episode });
    } catch (err) {
      errors.push(`opensubtitles: ${err instanceof Error ? err.message : String(err)}`);
    }
  } else {
    errors.push("opensubtitles: OPENSUBTITLES_API_KEY not set");
  }

  if (env("SUBDL_API_KEY")) {
    try {
      return await fetchSubdl({ query, season, episode });
    } catch (err) {
      errors.push(`subdl: ${err instanceof Error ? err.message : String(err)}`);
    }
  } else {
    errors.push("subdl: SUBDL_API_KEY not set");
  }

  // Sibling english repo script loads its own .env (API keys) if present.
  try {
    const outDir = path.join(
      englishRepoRoot(),
      "tmp",
      "english-cloud-subs",
      query.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") ||
        "show",
    );
    const dest = await runPythonDownload({ query, season, episode, outDir });
    const content = assertDialogueVtt(fs.readFileSync(dest, "utf8"), dest);
    return {
      label: "English (dub)",
      lang: "en",
      content,
      sourceUrl: `file:${dest}`,
    };
  } catch (err) {
    errors.push(
      `english-script: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  if (input.videoPath && env("GROQ_API_KEY")) {
    try {
      return await fetchGroqWhisperFromVideo(input.videoPath);
    } catch (err) {
      errors.push(`groq-whisper: ${err instanceof Error ? err.message : String(err)}`);
    }
  } else if (!input.videoPath) {
    errors.push("groq-whisper: no video_path yet");
  } else {
    errors.push("groq-whisper: GROQ_API_KEY not set");
  }

  throw new Error(
    `No dub-synced English dialogue subtitles for ${query} S${episodePad(season)}E${episodePad(episode)}. ${errors.join(" | ")}`,
  );
}

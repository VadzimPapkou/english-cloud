export type VttCue = {
  index: number;
  start: string;
  end: string;
  startSec: number;
  endSec: number;
  text: string;
};

export function formatCueTime(raw: string): string {
  const cleaned = raw.trim().split(".")[0] ?? raw.trim();
  const parts = cleaned.split(":").map((p) => p.padStart(2, "0"));
  if (parts.length === 3) {
    const [h, m, s] = parts;
    if (h === "00") return `${m}:${s}`;
    return `${Number(h)}:${m}:${s}`;
  }
  if (parts.length === 2) return `${parts[0]}:${parts[1]}`;
  return cleaned;
}

export function parseTimestamp(ts: string): number {
  const clean = ts.trim().replace(",", ".");
  const parts = clean.split(":");
  if (parts.length === 3) {
    const [h, m, s] = parts;
    return Number(h) * 3600 + Number(m) * 60 + Number(s);
  }
  if (parts.length === 2) {
    const [m, s] = parts;
    return Number(m) * 60 + Number(s);
  }
  return Number(clean) || 0;
}

function stripTags(s: string): string {
  return s
    .replace(/<[^>]+>/g, "")
    .replace(/\{[^}]+\}/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseVtt(content: string): VttCue[] {
  const normalized = content.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const blocks = normalized.split(/\n\n+/);
  const cues: VttCue[] = [];
  let i = 0;

  for (const block of blocks) {
    const lines = block.split("\n").filter((l) => l.length > 0);
    if (lines.length === 0) continue;
    if (lines[0].startsWith("WEBVTT") || lines[0].startsWith("NOTE")) continue;

    let timeIdx = 0;
    if (!lines[0].includes("-->") && lines.length > 1 && lines[1].includes("-->")) {
      timeIdx = 1;
    }
    const timeLine = lines[timeIdx];
    if (!timeLine?.includes("-->")) continue;

    const [startRaw, endRaw] = timeLine.split("-->").map((s) => s.trim());
    const start = startRaw.split(" ")[0].replace(",", ".");
    const end = endRaw.split(" ")[0].replace(",", ".");
    const text = stripTags(lines.slice(timeIdx + 1).join(" "));
    if (!text) continue;
    cues.push({
      index: i++,
      start,
      end,
      startSec: parseTimestamp(start),
      endSec: parseTimestamp(end),
      text,
    });
  }
  return cues;
}

export function parseSrt(content: string): VttCue[] {
  const normalized = content.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const blocks = normalized.split(/\n\n+/);
  const cues: VttCue[] = [];
  let i = 0;
  for (const block of blocks) {
    const lines = block.split("\n").filter((l) => l.length > 0);
    if (lines.length < 2) continue;
    let timeIdx = 0;
    if (/^\d+$/.test(lines[0]) && lines[1]?.includes("-->")) timeIdx = 1;
    else if (lines[0].includes("-->")) timeIdx = 0;
    else continue;
    const timeLine = lines[timeIdx];
    const [startRaw, endRaw] = timeLine.split("-->").map((s) => s.trim());
    const start = startRaw.split(" ")[0].replace(",", ".");
    const end = endRaw.split(" ")[0].replace(",", ".");
    const text = stripTags(lines.slice(timeIdx + 1).join(" "));
    if (!text) continue;
    cues.push({
      index: i++,
      start,
      end,
      startSec: parseTimestamp(start),
      endSec: parseTimestamp(end),
      text,
    });
  }
  return cues;
}

export function parseSubtitleFile(content: string, filePath = ""): VttCue[] {
  const lower = filePath.toLowerCase();
  if (lower.endsWith(".srt") || (!content.trimStart().startsWith("WEBVTT") && content.includes("-->"))) {
    if (lower.endsWith(".srt") || /^\s*\d+\s*\n\d{2}:/.test(content.replace(/^\uFEFF/, ""))) {
      return parseSrt(content);
    }
  }
  return parseVtt(content);
}

/**
 * Browser resume positions for episode / local players.
 * Compact localStorage map with LRU cap + QuotaExceeded prune.
 */

const STORAGE_KEY = "ec-playback-resume-v1";
/** Soft cap — drop oldest by lastAccessed when exceeded. */
const MAX_ENTRIES = 40;
/** Don't resume / don't keep positions this close to the start. */
export const RESUME_MIN_SEC = 5;
/** Don't resume / clear when this close to the end (needs finite duration). */
export const RESUME_END_GUARD_SEC = 20;

type ResumeEntry = {
  /** currentTime seconds */
  t: number;
  /** lastAccessed epoch ms */
  a: number;
};

type ResumeMap = Record<string, ResumeEntry>;

function readMap(): ResumeMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const out: ResumeMap = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (!k || !v || typeof v !== "object" || Array.isArray(v)) continue;
      const row = v as Record<string, unknown>;
      const t = Number(row.t);
      const a = Number(row.a);
      if (!Number.isFinite(t) || t < 0) continue;
      out[k] = {
        t: Math.round(t * 10) / 10,
        a: Number.isFinite(a) ? a : 0,
      };
    }
    return out;
  } catch {
    return {};
  }
}

function pruneToCap(map: ResumeMap, cap = MAX_ENTRIES): ResumeMap {
  const keys = Object.keys(map);
  if (keys.length <= cap) return map;
  keys.sort((ka, kb) => (map[ka]!.a || 0) - (map[kb]!.a || 0));
  const drop = keys.length - cap;
  const next = { ...map };
  for (let i = 0; i < drop; i++) delete next[keys[i]!];
  return next;
}

function writeMap(map: ResumeMap): void {
  const capped = pruneToCap(map);
  const payload = JSON.stringify(capped);
  try {
    localStorage.setItem(STORAGE_KEY, payload);
  } catch (err) {
    const quota =
      err instanceof DOMException &&
      (err.name === "QuotaExceededError" || err.name === "NS_ERROR_DOM_QUOTA_REACHED");
    if (!quota) return;
    // Drop oldest half, then retry once.
    const pruned = pruneToCap(capped, Math.max(8, Math.floor(MAX_ENTRIES / 2)));
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(pruned));
    } catch {
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {
        /* ignore */
      }
    }
  }
}

export function shouldResumeAt(timeSec: number, durationSec: number): boolean {
  if (!Number.isFinite(timeSec) || timeSec < RESUME_MIN_SEC) return false;
  if (
    Number.isFinite(durationSec) &&
    durationSec > 0 &&
    timeSec >= durationSec - RESUME_END_GUARD_SEC
  ) {
    return false;
  }
  return true;
}

/** Saved currentTime, or null if missing / not worth resuming without duration. */
export function readResumeTime(key: string): number | null {
  const k = key.trim();
  if (!k) return null;
  const entry = readMap()[k];
  if (!entry) return null;
  if (!Number.isFinite(entry.t) || entry.t < RESUME_MIN_SEC) return null;
  return entry.t;
}

export function writeResumeTime(key: string, timeSec: number): void {
  const k = key.trim();
  if (!k) return;
  if (!Number.isFinite(timeSec) || timeSec < RESUME_MIN_SEC) return;

  const map = readMap();
  map[k] = {
    t: Math.round(timeSec * 10) / 10,
    a: Date.now(),
  };
  writeMap(map);
}

export function clearResumeTime(key: string): void {
  const k = key.trim();
  if (!k) return;
  const map = readMap();
  if (!(k in map)) return;
  delete map[k];
  writeMap(map);
}

/**
 * Persist position, or clear when near the end.
 * Near-start times are ignored (no write) — never clear here, so a flush at
 * t≈0 before resume-seek cannot wipe a saved mid-episode position.
 */
export function persistResumePosition(
  key: string,
  timeSec: number,
  durationSec: number,
): void {
  const k = key.trim();
  if (!k) return;
  if (!Number.isFinite(timeSec) || timeSec < RESUME_MIN_SEC) {
    return;
  }
  if (
    Number.isFinite(durationSec) &&
    durationSec > 0 &&
    timeSec >= durationSec - RESUME_END_GUARD_SEC
  ) {
    clearResumeTime(k);
    return;
  }
  writeResumeTime(k, timeSec);
}

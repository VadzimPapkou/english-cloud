export type DownloadProgress = {
  pct: number | null;
  downloadedBytes: number | null;
  totalBytes: number | null;
  speedBps: number | null;
  etaSec: number | null;
  phase: "queued" | "downloading" | "subs" | "done" | "error";
  updatedAt: number;
};

declare global {
  // eslint-disable-next-line no-var
  var __animeProgress: Map<number, DownloadProgress> | undefined;
}

function store(): Map<number, DownloadProgress> {
  if (!global.__animeProgress) global.__animeProgress = new Map();
  return global.__animeProgress;
}

export function getDownloadProgress(
  episodeFileId: number,
): DownloadProgress | null {
  return store().get(episodeFileId) ?? null;
}

export function clearDownloadProgress(episodeFileId: number) {
  store().delete(episodeFileId);
}

export function setDownloadProgress(
  episodeFileId: number,
  patch: Partial<DownloadProgress>,
) {
  const prev = store().get(episodeFileId);
  const next: DownloadProgress = {
    pct: patch.pct ?? prev?.pct ?? null,
    downloadedBytes:
      patch.downloadedBytes ?? prev?.downloadedBytes ?? null,
    totalBytes: patch.totalBytes ?? prev?.totalBytes ?? null,
    speedBps: patch.speedBps ?? prev?.speedBps ?? null,
    etaSec: patch.etaSec ?? prev?.etaSec ?? null,
    phase: patch.phase ?? prev?.phase ?? "downloading",
    updatedAt: Date.now(),
  };

  if (
    next.pct == null &&
    next.downloadedBytes != null &&
    next.totalBytes != null &&
    next.totalBytes > 0
  ) {
    next.pct = Math.min(
      99.5,
      (next.downloadedBytes / next.totalBytes) * 100,
    );
  }

  if (
    next.etaSec == null &&
    next.speedBps != null &&
    next.speedBps > 0 &&
    next.downloadedBytes != null &&
    next.totalBytes != null &&
    next.totalBytes > next.downloadedBytes
  ) {
    next.etaSec = Math.round(
      (next.totalBytes - next.downloadedBytes) / next.speedBps,
    );
  }

  store().set(episodeFileId, next);
  return next;
}

const UNIT: Record<string, number> = {
  b: 1,
  kib: 1024,
  kb: 1000,
  mib: 1024 ** 2,
  mb: 1000 ** 2,
  gib: 1024 ** 3,
  gb: 1000 ** 3,
};

function parseSize(n: string, unit: string): number {
  const u = unit.toLowerCase();
  const mult = UNIT[u] ?? UNIT[`${u}b`] ?? 1;
  return Number(n) * mult;
}

function parseEta(hms: string): number {
  const parts = hms.split(":").map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 3) {
    return parts[0]! * 3600 + parts[1]! * 60 + parts[2]!;
  }
  if (parts.length === 2) {
    return parts[0]! * 60 + parts[1]!;
  }
  return parts[0] ?? 0;
}

/** Parse yt-dlp / aria2-style progress lines from ani-cli stderr. */
export function parseDownloadProgressLine(
  line: string,
): Partial<DownloadProgress> | null {
  // [download]  45.2% of ~ 234.56MiB at  5.67MiB/s ETA 00:25
  // [download] 100% of 120.00MiB in 00:21
  const pctMatch = line.match(
    /\[download\]\s+(\d+(?:\.\d+)?)%\s+of\s+~?\s*([\d.]+)\s*(KiB|MiB|GiB|KB|MB|GB|B)\b/i,
  );
  if (!pctMatch) {
    // fragment style sometimes omits total: [download] Downloading item 3 of 12
    const frag = line.match(
      /\[download\]\s+Downloading item\s+(\d+)\s+of\s+(\d+)/i,
    );
    if (frag) {
      const cur = Number(frag[1]);
      const total = Number(frag[2]);
      if (total > 0) {
        return {
          pct: Math.min(99, (cur / total) * 100),
          phase: "downloading",
        };
      }
    }
    return null;
  }

  const pct = Number(pctMatch[1]);
  const totalBytes = parseSize(pctMatch[2]!, pctMatch[3]!);
  const downloadedBytes = Math.round((pct / 100) * totalBytes);

  const speedMatch = line.match(
    /\bat\s+([\d.]+)\s*(KiB|MiB|GiB|KB|MB|GB|B)\/s/i,
  );
  const speedBps = speedMatch
    ? parseSize(speedMatch[1]!, speedMatch[2]!)
    : null;

  const etaMatch = line.match(/\bETA\s+(\d{1,2}:\d{2}(?::\d{2})?)/i);
  const etaSec = etaMatch ? parseEta(etaMatch[1]!) : null;

  return {
    pct,
    downloadedBytes,
    totalBytes,
    speedBps,
    etaSec,
    phase: "downloading",
  };
}

export function formatBytes(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n) || n < 0) return "";
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

export function formatEta(sec: number | null | undefined): string {
  if (sec == null || !Number.isFinite(sec) || sec < 0) return "";
  const s = Math.round(sec);
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m >= 60) {
    const h = Math.floor(m / 60);
    const mm = m % 60;
    return `${h}:${String(mm).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  }
  return `${m}:${String(r).padStart(2, "0")}`;
}

export function progressDetail(
  p: Pick<
    DownloadProgress,
    "downloadedBytes" | "totalBytes" | "etaSec" | "pct"
  > | null | undefined,
): string {
  if (!p) return "";
  const bits: string[] = [];

  if (
    p.downloadedBytes != null &&
    p.totalBytes != null &&
    p.totalBytes > p.downloadedBytes
  ) {
    bits.push(`${formatBytes(p.totalBytes - p.downloadedBytes)} left`);
  } else if (p.downloadedBytes != null && p.totalBytes != null) {
    bits.push(`${formatBytes(p.downloadedBytes)} / ${formatBytes(p.totalBytes)}`);
  } else if (p.downloadedBytes != null) {
    bits.push(formatBytes(p.downloadedBytes));
  }

  if (p.etaSec != null && p.etaSec > 0 && (p.pct == null || p.pct < 99.5)) {
    bits.push(`~${formatEta(p.etaSec)}`);
  }

  return bits.join(" · ");
}

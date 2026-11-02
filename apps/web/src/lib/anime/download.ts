import { spawn } from "child_process";
import fs from "fs";
import path from "path";
import {
  ensureAnimeCacheDir,
  episodeVideoFilename,
} from "@/lib/anime/paths";
import {
  getEpisodeFile,
  insertSubtitle,
  listSubtitleMeta,
  setEpisodeStatus,
  type EpisodeMode,
} from "@/lib/anime/db";
import { fetchEnglishSubtitles } from "@/lib/anime/hianime";
import { fetchDubDialogueSubtitles } from "@/lib/anime/external-subs";
import {
  clearDownloadProgress,
  getDownloadProgress,
  parseDownloadProgressLine,
  setDownloadProgress,
} from "@/lib/anime/progress";

declare global {
  // eslint-disable-next-line no-var
  var __animeDownloads: Map<number, Promise<void>> | undefined;
}

function downloads(): Map<number, Promise<void>> {
  if (!global.__animeDownloads) global.__animeDownloads = new Map();
  return global.__animeDownloads;
}

function which(cmd: string): string | null {
  const dirs = (process.env.PATH || "").split(path.delimiter);
  for (const dir of dirs) {
    const full = path.join(dir, cmd);
    try {
      fs.accessSync(full, fs.constants.X_OK);
      return full;
    } catch {
      /* continue */
    }
  }
  return null;
}

function run(
  cmd: string,
  args: string[],
  opts: {
    cwd?: string;
    env?: NodeJS.ProcessEnv;
    timeoutMs?: number;
    onOutput?: (chunk: string, stream: "stdout" | "stderr") => void;
  },
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd: opts.cwd,
      env: opts.env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    const timer =
      opts.timeoutMs != null
        ? setTimeout(() => {
            child.kill("SIGTERM");
            reject(new Error(`Command timed out after ${opts.timeoutMs}ms`));
          }, opts.timeoutMs)
        : null;
    child.stdout.on("data", (d) => {
      const text = String(d);
      stdout += text;
      if (stdout.length > 200_000) stdout = stdout.slice(-100_000);
      opts.onOutput?.(text, "stdout");
    });
    child.stderr.on("data", (d) => {
      const text = String(d);
      stderr += text;
      if (stderr.length > 200_000) stderr = stderr.slice(-100_000);
      opts.onOutput?.(text, "stderr");
    });
    child.on("error", (err) => {
      if (timer) clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      if (timer) clearTimeout(timer);
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

function largestGrowingFile(dir: string, afterMs: number): number | null {
  try {
    let best = 0;
    for (const name of fs.readdirSync(dir)) {
      const lower = name.toLowerCase();
      if (
        !(
          lower.endsWith(".mp4") ||
          lower.endsWith(".part") ||
          lower.endsWith(".ytdl") ||
          lower.includes(".mp4.")
        )
      ) {
        continue;
      }
      const full = path.join(dir, name);
      const st = fs.statSync(full);
      if (st.mtimeMs < afterMs - 5_000) continue;
      if (st.size > best) best = st.size;
    }
    return best > 0 ? best : null;
  } catch {
    return null;
  }
}

function pickNewestMp4(dir: string, afterMs: number): string | null {
  const entries = fs
    .readdirSync(dir)
    .filter((n) => n.toLowerCase().endsWith(".mp4"))
    .map((n) => {
      const full = path.join(dir, n);
      const st = fs.statSync(full);
      return { full, mtime: st.mtimeMs, size: st.size };
    })
    .filter((e) => e.mtime >= afterMs - 5_000 && e.size > 1_000_000)
    .sort((a, b) => b.mtime - a.mtime);
  return entries[0]?.full ?? null;
}

async function downloadWithAniCli(input: {
  title: string;
  episode: string;
  mode: EpisodeMode;
  destDir: string;
  episodeFileId: number;
}): Promise<{ videoPath: string; stdout: string; stderr: string }> {
  const ani = which("ani-cli");
  if (!ani) {
    throw new Error("ani-cli not found on PATH");
  }
  const started = Date.now();
  const args = ["-d", "-e", String(input.episode), "-S", "1"];
  if (input.mode === "dub") args.push("--dub");
  args.push(input.title);

  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ANI_CLI_DOWNLOAD_DIR: input.destDir,
    ANI_CLI_EXACT: "1",
    // non-interactive menus if fzf somehow asks
    ANI_CLI_MENU: "fzf",
  };

  let lineBuf = "";
  const filePoll = setInterval(() => {
    const cur = getDownloadProgress(input.episodeFileId);
    // Prefer yt-dlp % when available; file size is a fallback only.
    if (cur?.pct != null) return;
    const size = largestGrowingFile(input.destDir, started);
    if (size == null) return;
    setDownloadProgress(input.episodeFileId, {
      downloadedBytes: size,
      phase: "downloading",
    });
  }, 1000);

  try {
    const result = await run(ani, args, {
      cwd: input.destDir,
      env,
      timeoutMs: 45 * 60 * 1000,
      onOutput: (chunk) => {
        // yt-dlp rewrites the same line with \r — treat as line breaks.
        lineBuf += chunk.replace(/\r/g, "\n");
        const parts = lineBuf.split("\n");
        lineBuf = parts.pop() ?? "";
        for (const line of parts) {
          const parsed = parseDownloadProgressLine(line);
          if (parsed) setDownloadProgress(input.episodeFileId, parsed);
        }
        if (lineBuf) {
          const parsedLive = parseDownloadProgressLine(lineBuf);
          if (parsedLive) setDownloadProgress(input.episodeFileId, parsedLive);
        }
      },
    });

    if (result.code !== 0) {
      throw new Error(
        `ani-cli failed (exit ${result.code}):\n${(result.stderr || result.stdout).slice(-2500)}`,
      );
    }

    const found = pickNewestMp4(input.destDir, started);
    if (!found) {
      throw new Error(
        `ani-cli finished but no mp4 found in ${input.destDir}\n${result.stdout.slice(-1500)}`,
      );
    }
    return { videoPath: found, stdout: result.stdout, stderr: result.stderr };
  } finally {
    clearInterval(filePoll);
  }
}

async function runDownloadJob(episodeFileId: number): Promise<void> {
  const row = await getEpisodeFile(episodeFileId);
  if (!row) return;
  if (row.status === "ready" && row.video_path && fs.existsSync(row.video_path)) {
    return;
  }

  await setEpisodeStatus(episodeFileId, { status: "downloading", error: null });
  setDownloadProgress(episodeFileId, {
    phase: "downloading",
    pct: 0,
    downloadedBytes: 0,
    totalBytes: null,
    speedBps: null,
    etaSec: null,
  });
  const destDir = ensureAnimeCacheDir();
  const finalName = episodeVideoFilename(row.title, row.episode, row.mode);
  const finalPath = path.join(destDir, finalName);

  try {
    if (fs.existsSync(finalPath) && fs.statSync(finalPath).size > 1_000_000) {
      const st = fs.statSync(finalPath);
      await setEpisodeStatus(episodeFileId, {
        status: "ready",
        videoPath: finalPath,
        bytes: st.size,
        error: null,
      });
      setDownloadProgress(episodeFileId, {
        phase: "done",
        pct: 100,
        downloadedBytes: st.size,
        totalBytes: st.size,
        etaSec: 0,
      });
      return;
    }

    const { videoPath } = await downloadWithAniCli({
      title: row.title,
      episode: row.episode,
      mode: row.mode,
      destDir,
      episodeFileId,
    });

    if (path.resolve(videoPath) !== path.resolve(finalPath)) {
      if (fs.existsSync(finalPath)) fs.unlinkSync(finalPath);
      fs.renameSync(videoPath, finalPath);
    }
    // Drop sparse dub softsubs ani-cli may have written next to the mp4.
    try {
      const leftoverVtt = videoPath.replace(/\.mp4$/i, ".vtt");
      if (fs.existsSync(leftoverVtt)) fs.unlinkSync(leftoverVtt);
      const namedVtt = finalPath.replace(/\.mp4$/i, ".vtt");
      if (fs.existsSync(namedVtt)) fs.unlinkSync(namedVtt);
    } catch {
      /* ignore */
    }

    const st = fs.statSync(finalPath);

    setDownloadProgress(episodeFileId, {
      phase: "subs",
      pct: 100,
      downloadedBytes: st.size,
      totalBytes: st.size,
      etaSec: 0,
    });

    await setEpisodeStatus(episodeFileId, {
      status: "ready",
      videoPath: finalPath,
      bytes: st.size,
      error: null,
    });

    // Sub: HiAnime softsubs (JP timing). Dub: SDH / Whisper (EN timing).
    await ensureModeSubtitles(episodeFileId);
    setDownloadProgress(episodeFileId, {
      phase: "done",
      pct: 100,
      downloadedBytes: st.size,
      totalBytes: st.size,
      etaSec: 0,
    });
  } catch (err) {
    setDownloadProgress(episodeFileId, { phase: "error" });
    await setEpisodeStatus(episodeFileId, {
      status: "error",
      error: err instanceof Error ? err.message : String(err),
    });
  } finally {
    // Keep last snapshot briefly for the client; drop after settle.
    setTimeout(() => clearDownloadProgress(episodeFileId), 15_000);
  }
}

function preferredSubLabel(mode: EpisodeMode): RegExp {
  return mode === "dub" ? /english \(dub\)/i : /english \(sub\)/i;
}

/** @deprecated use ensureModeSubtitles */
export async function ensureEnglishSubSubtitles(
  episodeFileId: number,
): Promise<{ id: number; label: string } | null> {
  return ensureModeSubtitles(episodeFileId);
}

/**
 * Ensure full English dialogue captions matching the episode audio:
 * - sub → HiAnime sub-embed softsubs (JP audio timing)
 * - dub → OpenSubtitles/SubDL/Whisper download into DB (HiAnime dub is signs-only)
 */
export async function ensureModeSubtitles(
  episodeFileId: number,
): Promise<{ id: number; label: string } | null> {
  const row = await getEpisodeFile(episodeFileId);
  if (!row) return null;

  // Always prefer whatever is already stored in Postgres for this episode.
  const existing = await listSubtitleMeta({
    sourceId: row.source_id,
    episode: row.episode,
  });
  const want = preferredSubLabel(row.mode);
  const good = existing.find(
    (s) =>
      want.test(s.label) &&
      (s.source_kind === "stream" ||
        s.source_kind === "external" ||
        s.source_kind === "upload"),
  );
  if (good) return { id: good.id, label: good.label };

  const fetched =
    row.mode === "dub"
      ? await fetchDubDialogueSubtitles({
          title: row.title,
          episode: row.episode,
          videoPath: row.video_path,
        })
      : await fetchEnglishSubtitles({
          sourceId: row.source_id,
          episode: row.episode,
        });

  const inserted = await insertSubtitle({
    episodeFileId,
    sourceId: row.source_id,
    title: row.title,
    episode: row.episode,
    lang: "en",
    label: fetched.label,
    sourceKind: row.mode === "dub" ? "external" : "stream",
    content: fetched.content,
  });
  return { id: inserted.id, label: inserted.label };
}

/** Start download if not already running; returns immediately. */
export function enqueueDownload(episodeFileId: number): void {
  const map = downloads();
  if (map.has(episodeFileId)) return;
  const job = runDownloadJob(episodeFileId).finally(() => {
    map.delete(episodeFileId);
  });
  map.set(episodeFileId, job);
}

export function downloadInFlight(episodeFileId: number): boolean {
  return downloads().has(episodeFileId);
}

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
  setDownloadProgress,
} from "@/lib/anime/progress";
import {
  isStreamMarker,
  resolvePlayback,
  STREAM_MARKER,
} from "@/lib/anime/stream-resolve";

declare global {
  // eslint-disable-next-line no-var
  var __animeDownloads: Map<number, Promise<void>> | undefined;
}

function downloads(): Map<number, Promise<void>> {
  if (!global.__animeDownloads) global.__animeDownloads = new Map();
  return global.__animeDownloads;
}

async function runResolveJob(episodeFileId: number): Promise<void> {
  const row = await getEpisodeFile(episodeFileId);
  if (!row) return;
  if (row.status === "ready" && isStreamMarker(row.video_path)) {
    return;
  }

  await setEpisodeStatus(episodeFileId, { status: "downloading", error: null });
  setDownloadProgress(episodeFileId, {
    phase: "downloading",
    pct: 10,
    downloadedBytes: null,
    totalBytes: null,
    speedBps: null,
    etaSec: null,
  });

  try {
    setDownloadProgress(episodeFileId, { pct: 40, phase: "downloading" });
    await resolvePlayback({
      sourceId: row.source_id,
      episode: row.episode,
      mode: row.mode,
      force: true,
    });

    setDownloadProgress(episodeFileId, {
      phase: "subs",
      pct: 80,
    });

    await setEpisodeStatus(episodeFileId, {
      status: "ready",
      videoPath: STREAM_MARKER,
      bytes: null,
      error: null,
    });

    // Sub: ZokoAnime softsubs (JP timing). Dub: SDH / OpenSubtitles (EN timing).
    await ensureModeSubtitles(episodeFileId);

    setDownloadProgress(episodeFileId, {
      phase: "done",
      pct: 100,
      etaSec: 0,
    });
  } catch (err) {
    setDownloadProgress(episodeFileId, { phase: "error" });
    await setEpisodeStatus(episodeFileId, {
      status: "error",
      error: err instanceof Error ? err.message : String(err),
    });
  } finally {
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
 * - sub → ZokoAnime sub-embed softsubs (JP audio timing)
 * - dub → OpenSubtitles/SubDL/Whisper download into DB
 */
export async function ensureModeSubtitles(
  episodeFileId: number,
): Promise<{ id: number; label: string } | null> {
  const row = await getEpisodeFile(episodeFileId);
  if (!row) return null;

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
          videoPath: isStreamMarker(row.video_path) ? null : row.video_path,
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

/** Start stream resolve if not already running; returns immediately. */
export function enqueueDownload(episodeFileId: number): void {
  const map = downloads();
  if (map.has(episodeFileId)) return;
  const job = runResolveJob(episodeFileId).finally(() => {
    map.delete(episodeFileId);
  });
  map.set(episodeFileId, job);
}

export function downloadInFlight(episodeFileId: number): boolean {
  return downloads().has(episodeFileId);
}

export { getDownloadProgress };

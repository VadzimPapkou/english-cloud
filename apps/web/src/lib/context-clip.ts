/** Client-side subtitle context clip for Anki (pad matches scripts/anki/context_clip.py). */
export const CONTEXT_CLIP_PAD_SEC = 0.2;

export type ContextClipExt = "webm" | "mp4" | "ogg" | "m4a";

export type ContextClip = {
  blob: Blob;
  ext: ContextClipExt;
  mime: string;
  startSec: number;
  endSec: number;
};

function waitEvent(
  target: EventTarget,
  event: string,
  timeoutMs = 15000,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`timeout waiting for ${event}`));
    }, timeoutMs);
    const onOk = () => {
      cleanup();
      resolve();
    };
    const onErr = () => {
      cleanup();
      reject(new Error(`${event} failed`));
    };
    const cleanup = () => {
      clearTimeout(timer);
      target.removeEventListener(event, onOk);
      target.removeEventListener("error", onErr);
    };
    target.addEventListener(event, onOk, { once: true });
    target.addEventListener("error", onErr, { once: true });
  });
}

function pickRecorderMime(): string | undefined {
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ];
  for (const type of candidates) {
    if (
      typeof MediaRecorder !== "undefined" &&
      MediaRecorder.isTypeSupported(type)
    ) {
      return type;
    }
  }
  return undefined;
}

function extFromMime(mime: string): ContextClipExt {
  const m = mime.toLowerCase();
  if (m.includes("mp4") || m.includes("m4a") || m.includes("aac")) return "mp4";
  if (m.includes("ogg")) return "ogg";
  return "webm";
}

export function contextAudioFilename(lemma: string, ext: string): string {
  const slug =
    lemma
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_|_$/g, "") || "word";
  const suffix = ext.startsWith(".") ? ext.toLowerCase() : `.${ext.toLowerCase()}`;
  return `context_${slug}${suffix}`;
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const chunk = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function findExistingVideo(videoSrc: string): HTMLVideoElement | null {
  const videos = document.querySelectorAll("video");
  for (const el of videos) {
    const v = el as HTMLVideoElement;
    if (v.currentSrc === videoSrc || v.src === videoSrc) return v;
  }
  return null;
}

type CaptureTarget = {
  video: HTMLVideoElement;
  owned: boolean;
  restore?: {
    time: number;
    paused: boolean;
    muted: boolean;
    volume: number;
  };
};

async function prepareVideo(videoSrc: string): Promise<CaptureTarget> {
  const existing = findExistingVideo(videoSrc);
  if (existing && Number.isFinite(existing.duration) && existing.duration > 0) {
    return {
      video: existing,
      owned: false,
      restore: {
        time: existing.currentTime,
        paused: existing.paused,
        muted: existing.muted,
        volume: existing.volume,
      },
    };
  }

  const video = document.createElement("video");
  video.preload = "auto";
  video.playsInline = true;
  video.crossOrigin = "anonymous";
  video.muted = false;
  video.volume = 0.001;
  video.style.position = "fixed";
  video.style.left = "-9999px";
  video.style.width = "1px";
  video.style.height = "1px";
  video.style.opacity = "0";
  video.style.pointerEvents = "none";
  document.body.appendChild(video);
  video.src = videoSrc;
  if (video.readyState < HTMLMediaElement.HAVE_METADATA) {
    await waitEvent(video, "loadedmetadata");
  }
  if (!Number.isFinite(video.duration) || video.duration <= 0) {
    video.remove();
    throw new Error("video has no duration");
  }
  return { video, owned: true };
}

async function restoreVideo(target: CaptureTarget) {
  const { video, owned, restore } = target;
  if (owned) {
    video.pause();
    video.removeAttribute("src");
    video.load();
    video.remove();
    return;
  }
  if (!restore) return;
  video.muted = restore.muted;
  video.volume = restore.volume;
  if (Math.abs(video.currentTime - restore.time) > 0.05) {
    video.currentTime = restore.time;
    try {
      await waitEvent(video, "seeked", 5000);
    } catch {
      /* ignore */
    }
  }
  if (!restore.paused) {
    await video.play().catch(() => {});
  } else {
    video.pause();
  }
}

/**
 * Cut audio for a subtitle cue from a video URL (blob: / MSE / same-origin),
 * with pad before/after. Returns the recorded container as-is (webm/mp4/ogg)
 * — no WAV decode/re-encode.
 */
export async function extractContextClip(
  videoSrc: string,
  cueStartSec: number,
  cueEndSec: number,
  padSec = CONTEXT_CLIP_PAD_SEC,
): Promise<ContextClip> {
  if (typeof document === "undefined") {
    throw new Error("extractContextClip requires a browser");
  }
  if (!videoSrc) throw new Error("video source required");

  const startSec = Math.max(0, cueStartSec - padSec);
  const endSec = Math.max(startSec + 0.05, cueEndSec + padSec);
  const durationSec = endSec - startSec;

  const target = await prepareVideo(videoSrc);
  const { video } = target;

  try {
    // captureStream drops audio when muted; keep unmuted and nearly silent.
    video.muted = false;
    video.volume = 0.001;

    const clippedEnd = Math.min(endSec, video.duration);
    const clippedStart = Math.min(startSec, Math.max(0, clippedEnd - 0.05));
    if (Math.abs(video.currentTime - clippedStart) > 0.05) {
      video.currentTime = clippedStart;
      await waitEvent(video, "seeked");
    } else {
      video.currentTime = clippedStart;
    }

    const capture =
      (
        video as HTMLVideoElement & {
          captureStream?: () => MediaStream;
          mozCaptureStream?: () => MediaStream;
        }
      ).captureStream?.() ??
      (
        video as HTMLVideoElement & {
          mozCaptureStream?: () => MediaStream;
        }
      ).mozCaptureStream?.();

    if (!capture) {
      throw new Error("captureStream is not supported in this browser");
    }

    const audioTracks = capture.getAudioTracks();
    if (audioTracks.length === 0) {
      throw new Error("no audio track on video");
    }
    const audioStream = new MediaStream(audioTracks);

    const mimeType = pickRecorderMime();
    const recorder = mimeType
      ? new MediaRecorder(audioStream, { mimeType })
      : new MediaRecorder(audioStream);
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };

    const stopped = new Promise<Blob>((resolve, reject) => {
      recorder.onstop = () => {
        resolve(new Blob(chunks, { type: recorder.mimeType || "audio/webm" }));
      };
      recorder.onerror = () => reject(new Error("MediaRecorder failed"));
    });

    recorder.start(100);
    try {
      await video.play();
    } catch (err) {
      if (recorder.state !== "inactive") recorder.stop();
      throw new Error(
        err instanceof Error
          ? `video play blocked: ${err.message}`
          : "video play blocked",
      );
    }

    await new Promise<void>((resolve) => {
      const check = () => {
        if (video.currentTime >= clippedEnd - 0.02 || video.ended) {
          video.removeEventListener("timeupdate", check);
          resolve();
        }
      };
      video.addEventListener("timeupdate", check);
      window.setTimeout(
        () => {
          video.removeEventListener("timeupdate", check);
          resolve();
        },
        Math.ceil(durationSec * 1000) + 250,
      );
    });

    if (recorder.state !== "inactive") recorder.stop();
    video.pause();
    for (const t of audioTracks) t.stop();

    const recorded = await stopped;
    if (recorded.size < 64) {
      throw new Error("recorded clip is empty");
    }

    const mime = recorded.type || mimeType || "audio/webm";
    return {
      blob: recorded,
      ext: extFromMime(mime),
      mime,
      startSec: clippedStart,
      endSec: clippedEnd,
    };
  } finally {
    await restoreVideo(target);
  }
}

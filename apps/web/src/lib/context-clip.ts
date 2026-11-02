/** Client-side subtitle context clip for Anki (pad matches scripts/anki/context_clip.py). */
export const CONTEXT_CLIP_PAD_SEC = 0.3;

export type ContextClip = {
  base64: string;
  ext: "wav";
  mime: "audio/wav";
  startSec: number;
  endSec: number;
};

function mixToMono(buffer: AudioBuffer): Float32Array {
  const { numberOfChannels, length } = buffer;
  if (numberOfChannels === 1) return buffer.getChannelData(0).slice();
  const out = new Float32Array(length);
  for (let ch = 0; ch < numberOfChannels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) out[i]! += data[i]! / numberOfChannels;
  }
  return out;
}

function encodeWavMono(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const numChannels = 1;
  const bitsPerSample = 16;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const byteRate = sampleRate * blockAlign;
  const dataSize = samples.length * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]!));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }
  return buffer;
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  const chunk = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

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

/**
 * Cut audio for a subtitle cue from a video URL (blob: or same-origin),
 * with pad before/after. Returns a WAV suitable for Anki media.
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

  const video = document.createElement("video");
  video.preload = "auto";
  video.playsInline = true;
  video.crossOrigin = "anonymous";
  // captureStream drops audio when muted; keep unmuted and nearly silent for output.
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

  try {
    if (video.readyState < HTMLMediaElement.HAVE_METADATA) {
      await waitEvent(video, "loadedmetadata");
    }
    if (!Number.isFinite(video.duration) || video.duration <= 0) {
      throw new Error("video has no duration");
    }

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
          return;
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

    const raw = await recorded.arrayBuffer();
    const audioCtx = new AudioContext();
    try {
      const decoded = await audioCtx.decodeAudioData(raw.slice(0));
      const mono = mixToMono(decoded);
      const wav = encodeWavMono(mono, decoded.sampleRate);
      return {
        base64: arrayBufferToBase64(wav),
        ext: "wav",
        mime: "audio/wav",
        startSec: clippedStart,
        endSec: clippedEnd,
      };
    } finally {
      await audioCtx.close().catch(() => {});
    }
  } finally {
    video.pause();
    video.removeAttribute("src");
    video.load();
    video.remove();
  }
}

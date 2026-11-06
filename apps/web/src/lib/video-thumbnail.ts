/** Capture a JPEG data-URL from the middle of a video blob (client-only). */

function waitEvent(
  target: EventTarget,
  event: string,
  timeoutMs = 12_000,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const onOk = () => {
      cleanup();
      resolve();
    };
    const onErr = () => {
      cleanup();
      reject(new Error(`video ${event} failed`));
    };
    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error(`video ${event} timeout`));
    }, timeoutMs);
    const cleanup = () => {
      window.clearTimeout(timer);
      target.removeEventListener(event, onOk);
      target.removeEventListener("error", onErr);
    };
    target.addEventListener(event, onOk, { once: true });
    target.addEventListener("error", onErr, { once: true });
  });
}

export async function captureMidframeThumbnail(
  source: Blob,
  opts?: { maxWidth?: number; quality?: number },
): Promise<string | null> {
  if (typeof document === "undefined") return null;

  const url = URL.createObjectURL(source);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.src = url;

  try {
    await waitEvent(video, "loadedmetadata");
    const duration = video.duration;
    const mid =
      Number.isFinite(duration) && duration > 0.2 ? duration / 2 : 0;

    if (mid > 0) {
      video.currentTime = mid;
      await waitEvent(video, "seeked");
    } else if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
      await waitEvent(video, "loadeddata");
    }

    const srcW = video.videoWidth || 320;
    const srcH = video.videoHeight || 180;
    if (srcW < 2 || srcH < 2) return null;

    const maxW = opts?.maxWidth ?? 640;
    const scale = Math.min(1, maxW / srcW);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(srcW * scale));
    canvas.height = Math.max(1, Math.round(srcH * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", opts?.quality ?? 0.82);
  } catch {
    return null;
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

/**
 * Prefetch / dedupe context clips per cue window.
 * Serializes extracts — they share the live <video> element.
 */

import {
  extractContextClip,
  type ContextClip,
} from "@/lib/context-clip";

export type PrefetchedClip =
  | { ok: true; clip: ContextClip }
  | { ok: false; error: string | null };

type Entry = {
  key: string;
  promise: Promise<PrefetchedClip>;
};

const DONE_MAX = 8;
const done = new Map<string, PrefetchedClip>();
const inflight = new Map<string, Promise<PrefetchedClip>>();

/** Serialize captureStream jobs on the shared player. */
let queue: Promise<void> = Promise.resolve();

function cueKey(src: string, startSec: number, endSec: number): string {
  return `${src}\0${startSec.toFixed(3)}\0${endSec.toFixed(3)}`;
}

function rememberDone(key: string, result: PrefetchedClip) {
  if (done.size >= DONE_MAX) {
    const oldest = done.keys().next().value;
    if (oldest != null) done.delete(oldest);
  }
  done.set(key, result);
}

/**
 * Start (or reuse) a clip extract for this cue. Safe to call on every menu open.
 */
export function prefetchContextClip(
  videoSrc: string | null | undefined,
  startSec: number,
  endSec: number,
): Promise<PrefetchedClip> {
  if (!videoSrc) return Promise.resolve({ ok: false, error: null });

  const key = cueKey(videoSrc, startSec, endSec);
  const cached = done.get(key);
  if (cached) return Promise.resolve(cached);

  const pending = inflight.get(key);
  if (pending) return pending;

  const entry: Entry = {
    key,
    promise: new Promise<PrefetchedClip>((resolve) => {
      queue = queue
        .catch(() => {})
        .then(async () => {
          try {
            // Another open may have finished this key while we waited.
            const hit = done.get(key);
            if (hit) {
              resolve(hit);
              return;
            }
            try {
              const clip = await extractContextClip(
                videoSrc,
                startSec,
                endSec,
              );
              const result: PrefetchedClip = { ok: true, clip };
              rememberDone(key, result);
              resolve(result);
            } catch (err) {
              resolve({
                ok: false,
                error: err instanceof Error ? err.message : String(err),
              });
            }
          } finally {
            inflight.delete(key);
          }
        });
    }),
  };

  inflight.set(key, entry.promise);
  return entry.promise;
}

/** Drop cached clips (e.g. when the video session changes). */
export function clearContextClipPrefetch() {
  done.clear();
  inflight.clear();
}

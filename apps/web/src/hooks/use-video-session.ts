"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useAnkiBridgeOptional } from "@/components/anki-bridge-provider";
import { composeContext } from "@/lib/anki/translation";
import { deleteCardFromAnki, pushOrQueueCard } from "@/lib/anki/push";
import {
  blobToBase64,
  contextAudioFilename,
} from "@/lib/context-clip";
import {
  clearContextClipPrefetch,
  prefetchContextClip,
} from "@/lib/context-clip-prefetch";
import { getCachedCueTranslation } from "@/lib/cue-translation-cache";
import { tokenizeLine } from "@/lib/lemma";
import type { LookupResult, UserWordStatus, WordHighlight } from "@/lib/types";
import { parseSubtitleFile, type VttCue } from "@/lib/vtt";
import type { WordActions } from "@/components/word-token";

type CueContext = Pick<VttCue, "index" | "text" | "startSec" | "endSec">;

const UNDO_MS = 8000;

function emptyLookup(lemma: string): LookupResult {
  return {
    lemma,
    cefr: null,
    anki_note_id: null,
    anki_interval: null,
    status: null,
    highlight: "neutral",
  };
}

async function postStatus(lemma: string, status: UserWordStatus | "clear") {
  await fetch("/api/words/status", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ lemma, status }),
  });
}

export function useVideoSession() {
  const videoUrlRef = useRef<string | null>(null);
  /** Only revoke blob URLs this hook created / was told to own. */
  const ownsVideoUrlRef = useRef(false);
  const lookupRef = useRef<Record<string, LookupResult>>({});
  const anki = useAnkiBridgeOptional();

  const [cues, setCues] = useState<VttCue[]>([]);
  const [lookup, setLookup] = useState<Record<string, LookupResult>>({});
  const [displayTitle, setDisplayTitle] = useState<string | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);

  useEffect(() => {
    lookupRef.current = lookup;
  }, [lookup]);

  useEffect(() => {
    return () => {
      const url = videoUrlRef.current;
      if (ownsVideoUrlRef.current && url?.startsWith("blob:")) {
        URL.revokeObjectURL(url);
      }
      videoUrlRef.current = null;
      ownsVideoUrlRef.current = false;
    };
  }, []);

  const loadLookup = useCallback(async (nextCues: VttCue[]) => {
    const lemmas = new Set<string>();
    for (const cue of nextCues) {
      for (const tok of tokenizeLine(cue.text)) {
        if (tok.isWord && tok.lemma) lemmas.add(tok.lemma);
      }
    }
    if (lemmas.size === 0) {
      setLookup({});
      return;
    }
    const lookRes = await fetch("/api/words/lookup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lemmas: [...lemmas] }),
    });
    const lookData = await lookRes.json();
    if (lookRes.ok) setLookup(lookData.lookup || {});
    else setLookup({});
  }, []);

  const applyLocalStatus = useCallback(
    (
      lemma: string,
      status: UserWordStatus | null,
      highlight: WordHighlight,
      extra?: Partial<LookupResult>,
    ) => {
      setLookup((prev) => ({
        ...prev,
        [lemma]: {
          ...(prev[lemma] || emptyLookup(lemma)),
          status,
          highlight,
          ...extra,
        },
      }));
    },
    [],
  );

  const refreshLemma = useCallback(async (lemma: string) => {
    try {
      const res = await fetch("/api/words/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lemmas: [lemma] }),
      });
      const data = await res.json();
      const next = data?.lookup?.[lemma] as LookupResult | undefined;
      if (res.ok && next) {
        setLookup((prev) => ({ ...prev, [lemma]: next }));
      }
    } catch {
      /* keep optimistic state */
    }
  }, []);

  const restoreSnapshot = useCallback(
    (lemma: string, previous: LookupResult | undefined) => {
      if (previous) {
        setLookup((prev) => ({ ...prev, [lemma]: previous }));
      } else {
        setLookup((prev) => {
          const cur = prev[lemma] || emptyLookup(lemma);
          return {
            ...prev,
            [lemma]: {
              ...cur,
              status: null,
              // No prior snapshot: without cefr stay neutral (not unknown).
              highlight: cur.cefr ? "unknown" : "neutral",
            },
          };
        });
      }
    },
    [],
  );

  const undoStatusChange = useCallback(
    async (lemma: string, previous: LookupResult | undefined) => {
      const prevStatus = previous?.status ?? null;
      if (prevStatus) {
        await postStatus(lemma, prevStatus);
        restoreSnapshot(lemma, previous);
      } else {
        await postStatus(lemma, "clear");
        if (previous) {
          restoreSnapshot(lemma, { ...previous, status: null });
        } else {
          await refreshLemma(lemma);
        }
      }
    },
    [refreshLemma, restoreSnapshot],
  );

  const makeActions = useCallback(
    (lemma: string, cue: CueContext): WordActions => ({
      onPrefetchClip: () => {
        void prefetchContextClip(
          videoUrlRef.current,
          cue.startSec,
          cue.endSec,
        );
      },
      onCreateCard: async () => {
        const previous = lookupRef.current[lemma];
        // Creating a card always means the word is in learning — flip ASAP.
        if (previous?.status !== "learning") {
          applyLocalStatus(lemma, "learning", "learning", {
            anki_note_id: previous?.anki_note_id ?? null,
            anki_interval: previous?.anki_interval ?? null,
          });
          void postStatus(lemma, "learning");
        }
        const context = cue.text;
        const contextTranslation = getCachedCueTranslation(context);
        const src = videoUrlRef.current;
        const pending = toast.loading(`Creating card for “${lemma}”…`);

        // Prefer clip started when the menu opened; enrich runs in parallel.
        const clipPromise = prefetchContextClip(
          src,
          cue.startSec,
          cue.endSec,
        );

        const createPromise = fetch("/api/cards/create", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            lemma,
            context,
            contextTranslation: contextTranslation || undefined,
          }),
        }).then(async (res) => ({ res, data: await res.json() }));

        try {
          const [clipResult, created] = await Promise.all([
            clipPromise,
            createPromise,
          ]);

          if (clipResult.ok === false && clipResult.error) {
            toast.message("Context audio skipped", {
              description: clipResult.error,
            });
          }

          const { res, data } = created;
          if (!res.ok || !data.ok) {
            toast.error(data.error || "create card failed", { id: pending });
            applyLocalStatus(lemma, "learning", "learning", {
              anki_note_id: null,
            });
            return;
          }

          const fields: Record<string, string> = { ...(data.fields || {}) };
          const media: Array<{ filename: string; data: string; role: string }> =
            [...(data.media || [])];
          let hasContextClip = false;

          if (clipResult.ok) {
            try {
              const filename = contextAudioFilename(lemma, clipResult.clip.ext);
              const b64 = await blobToBase64(clipResult.clip.blob);
              media.push({
                filename,
                data: b64,
                role: "context",
              });
              fields.Context = composeContext(context, filename);
              hasContextClip = true;
            } catch (err) {
              toast.message("Context audio skipped", {
                description:
                  err instanceof Error ? err.message : String(err),
              });
            }
          }

          // Deck comes from user DB via /api/cards/create (mirrored in browser).
          const pushed = await pushOrQueueCard({
            lemma: data.lemma || lemma,
            deck: data.deck,
            model: data.model,
            fields,
            media,
            tags: data.tags,
          });
          await anki?.refreshQueue();

          if (!pushed.ok) {
            toast.error(pushed.error || "Anki write failed", { id: pending });
            applyLocalStatus(lemma, "learning", "learning", {
              anki_note_id: null,
            });
            return;
          }

          if (pushed.queued) {
            toast.message(`Queued “${lemma}” for Anki`, {
              id: pending,
              description:
                "AnkiConnect offline — card waits in Profile until Anki is open",
            });
            applyLocalStatus(lemma, "learning", "learning", {
              anki_note_id: null,
            });
          } else {
            await fetch("/api/words/status", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                lemma,
                status: "learning",
                anki_note_id: pushed.noteId,
              }),
            });
            toast.success(`Card added to “${pushed.deck}”`, {
              id: pending,
              description: hasContextClip
                ? `“${lemma}” · with clip`
                : `“${lemma}”`,
            });
            applyLocalStatus(lemma, "learning", "learning", {
              anki_note_id: pushed.noteId,
            });
          }
        } catch (err) {
          toast.error(
            err instanceof Error ? err.message : "create card failed",
            { id: pending },
          );
        }
      },
      onDeleteCard: async () => {
        const previous = lookupRef.current[lemma];
        const noteId = previous?.anki_note_id ?? null;
        applyLocalStatus(lemma, null, previous?.cefr ? "unknown" : "neutral", {
          anki_note_id: null,
          anki_interval: null,
        });

        const ankiDel = await deleteCardFromAnki({ lemma, noteId });
        await anki?.refreshQueue();
        if (!ankiDel.ok) {
          applyLocalStatus(
            lemma,
            previous?.status ?? "learning",
            previous?.highlight ?? "learning",
            {
              anki_note_id: previous?.anki_note_id ?? null,
              anki_interval: previous?.anki_interval ?? null,
            },
          );
          toast.error(ankiDel.error || "delete card failed");
          return;
        }

        const res = await fetch("/api/cards/delete", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lemma }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          applyLocalStatus(
            lemma,
            previous?.status ?? "learning",
            previous?.highlight ?? "learning",
            {
              anki_note_id: previous?.anki_note_id ?? null,
              anki_interval: previous?.anki_interval ?? null,
            },
          );
          toast.error(data.error || "failed to clear note link");
          return;
        }
        toast.success(`Card deleted for “${lemma}”`);
        await refreshLemma(lemma);
      },
      onIgnore: async () => {
        const previous = lookupRef.current[lemma];
        applyLocalStatus(lemma, "ignored", "ignored");
        await postStatus(lemma, "ignored");
        toast(`Ignored “${lemma}”`, {
          duration: UNDO_MS,
          action: {
            label: "Undo",
            onClick: () => {
              void undoStatusChange(lemma, previous);
            },
          },
        });
      },
      onMarkLearning: async () => {
        const previous = lookupRef.current[lemma];
        applyLocalStatus(lemma, "learning", "learning", {
          anki_note_id: previous?.anki_note_id ?? null,
          anki_interval: previous?.anki_interval ?? null,
        });
        await postStatus(lemma, "learning");
        toast(`Marked “${lemma}” learning`, {
          duration: UNDO_MS,
          action: {
            label: "Undo",
            onClick: () => {
              void undoStatusChange(lemma, previous);
            },
          },
        });
      },
      onMarkKnown: async () => {
        const previous = lookupRef.current[lemma];
        applyLocalStatus(lemma, "known", "known");
        await postStatus(lemma, "known");
        toast(`Marked “${lemma}” known`, {
          duration: UNDO_MS,
          action: {
            label: "Undo",
            onClick: () => {
              void undoStatusChange(lemma, previous);
            },
          },
        });
      },
      onClearStatus: async () => {
        const previous = lookupRef.current[lemma];
        if (previous?.anki_note_id) {
          applyLocalStatus(lemma, "learning", "learning", {
            anki_note_id: previous.anki_note_id,
            anki_interval: previous.anki_interval,
          });
          await postStatus(lemma, "learning");
        } else {
          applyLocalStatus(lemma, null, previous?.cefr ? "unknown" : "neutral", {
            anki_note_id: null,
            anki_interval: null,
          });
          await postStatus(lemma, "clear");
          await refreshLemma(lemma);
        }
        toast(`Cleared status for “${lemma}”`, {
          duration: UNDO_MS,
          action: {
            label: "Undo",
            onClick: () => {
              void undoStatusChange(lemma, previous);
            },
          },
        });
      },
    }),
    [anki, applyLocalStatus, refreshLemma, undoStatusChange],
  );

  const openFromSources = useCallback(
    async (opts: {
      videoSrc: string;
      /** Omit or leave empty to open video without a transcript. */
      subText?: string | null;
      subName?: string;
      episodeTitle: string;
      revokeObjectUrl?: boolean;
      /** When false (default), empty parsed cues are an error. */
      allowEmptySubtitles?: boolean;
    }) => {
      const raw = opts.subText?.trim() ?? "";
      const nextCues = raw
        ? parseSubtitleFile(raw, opts.subName || "subs.vtt")
        : [];
      if (nextCues.length === 0 && !opts.allowEmptySubtitles) {
        throw new Error(
          raw
            ? "No subtitle cues found in the file"
            : "No subtitles available",
        );
      }

      // Local upload blobs are owned by local-media-store — never revoke them
      // here (React Strict Mode remount would otherwise kill the file mid-play).
      const takeOwnership = opts.revokeObjectUrl !== false;
      if (
        ownsVideoUrlRef.current &&
        videoUrlRef.current?.startsWith("blob:") &&
        videoUrlRef.current !== opts.videoSrc
      ) {
        URL.revokeObjectURL(videoUrlRef.current);
      }
      videoUrlRef.current = opts.videoSrc;
      ownsVideoUrlRef.current = takeOwnership;
      clearContextClipPrefetch();

      setVideoUrl(opts.videoSrc);
      setCues(nextCues);
      setDisplayTitle(opts.episodeTitle);
      await loadLookup(nextCues);
    },
    [loadLookup],
  );

  const clearSession = useCallback(() => {
    if (ownsVideoUrlRef.current && videoUrlRef.current?.startsWith("blob:")) {
      URL.revokeObjectURL(videoUrlRef.current);
    }
    videoUrlRef.current = null;
    ownsVideoUrlRef.current = false;
    clearContextClipPrefetch();
    setVideoUrl(null);
    setCues([]);
    setDisplayTitle(null);
    setLookup({});
  }, []);

  return {
    cues,
    lookup,
    displayTitle,
    videoUrl,
    makeActions,
    openFromSources,
    clearSession,
  };
}

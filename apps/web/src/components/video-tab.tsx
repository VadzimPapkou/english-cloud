"use client";

import {
  FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { extractContextClip } from "@/lib/context-clip";
import { tokenizeLine } from "@/lib/lemma";
import type { LookupResult, UserWordStatus, WordHighlight } from "@/lib/types";
import { parseSubtitleFile, type VttCue } from "@/lib/vtt";
import type { WordActions } from "@/components/word-token";
import { AnimeBrowse } from "@/components/anime-browse";
import { EpisodePlayer } from "@/components/episode-player";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type CueContext = Pick<VttCue, "text" | "startSec" | "endSec">;

const UNDO_MS = 8000;

function emptyLookup(lemma: string): LookupResult {
  return {
    lemma,
    cefr: null,
    anki_note_id: null,
    anki_interval: null,
    status: null,
    highlight: "unknown",
  };
}

async function postStatus(lemma: string, status: UserWordStatus | "clear") {
  await fetch("/api/words/status", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ lemma, status }),
  });
}

export function VideoTab() {
  const videoUrlRef = useRef<string | null>(null);
  const lookupRef = useRef<Record<string, LookupResult>>({});

  const [cues, setCues] = useState<VttCue[]>([]);
  const [lookup, setLookup] = useState<Record<string, LookupResult>>({});
  const [title, setTitle] = useState("S01E01");
  const [displayTitle, setDisplayTitle] = useState<string | null>(null);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [subFile, setSubFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [defaultHint, setDefaultHint] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  useEffect(() => {
    lookupRef.current = lookup;
  }, [lookup]);

  useEffect(() => {
    return () => {
      const url = videoUrlRef.current;
      if (url?.startsWith("blob:")) URL.revokeObjectURL(url);
      videoUrlRef.current = null;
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
              highlight: "unknown",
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
      onCreateCard: async () => {
        const context = cue.text;
        let contextAudioBase64: string | undefined;
        let contextAudioExt: string | undefined;
        const src = videoUrlRef.current;
        const pending = toast.loading(`Creating card for “${lemma}”…`);
        if (src) {
          try {
            const clip = await extractContextClip(
              src,
              cue.startSec,
              cue.endSec,
            );
            contextAudioBase64 = clip.base64;
            contextAudioExt = clip.ext;
          } catch (err) {
            toast.message("Context audio skipped", {
              description:
                err instanceof Error ? err.message : String(err),
            });
          }
        }
        try {
          const res = await fetch("/api/cards/create", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              lemma,
              context,
              contextAudioBase64,
              contextAudioExt,
            }),
          });
          const data = await res.json();
          if (!res.ok || !data.ok) {
            toast.error(data.error || "create card failed", { id: pending });
          } else if (data.translationWarning) {
            toast.warning(`Card created for “${lemma}”`, {
              id: pending,
              description: String(data.translationWarning),
            });
          } else {
            toast.success(
              data.contextAudio
                ? `Card created for “${lemma}” · with clip`
                : `Card created for “${lemma}”`,
              { id: pending },
            );
          }
          applyLocalStatus(lemma, "learning", "learning", {
            anki_note_id:
              data.note_id ?? lookupRef.current[lemma]?.anki_note_id ?? null,
          });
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
        // Optimistic: flip menu back to Create immediately.
        applyLocalStatus(
          lemma,
          previous?.status ?? "learning",
          previous?.highlight ?? "learning",
          { anki_note_id: null, anki_interval: null },
        );
        const res = await fetch("/api/cards/delete", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lemma, note_id: noteId }),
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
          toast.error(data.error || "delete card failed");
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
        // Keep Anki link: drop back to learning instead of deleting the row.
        if (previous?.anki_note_id) {
          applyLocalStatus(lemma, "learning", "learning", {
            anki_note_id: previous.anki_note_id,
            anki_interval: previous.anki_interval,
          });
          await postStatus(lemma, "learning");
        } else {
          applyLocalStatus(lemma, null, "unknown", {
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
    [applyLocalStatus, refreshLemma, undoStatusChange],
  );

  const openFromSources = useCallback(
    async (opts: {
      videoSrc: string;
      subText: string;
      subName: string;
      episodeTitle: string;
      revokeObjectUrl?: boolean;
    }) => {
      const nextCues = parseSubtitleFile(opts.subText, opts.subName);
      if (nextCues.length === 0) {
        throw new Error("No subtitle cues found in the file");
      }

      if (opts.revokeObjectUrl !== false && videoUrlRef.current?.startsWith("blob:")) {
        URL.revokeObjectURL(videoUrlRef.current);
      }
      videoUrlRef.current = opts.videoSrc;

      setVideoUrl(opts.videoSrc);
      setCues(nextCues);
      setDisplayTitle(opts.episodeTitle);
      setPickerOpen(false);
      toast.success(
        `Opened “${opts.episodeTitle}” · ${nextCues.length} cues`,
      );
      await loadLookup(nextCues);
    },
    [loadLookup],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const metaRes = await fetch("/api/media/default");
        const meta = await metaRes.json();
        if (!metaRes.ok || !meta.available) {
          if (!cancelled) {
            setDefaultHint(
              meta.available === false
                ? "Bundled demo not found — pick a video and subtitles below."
                : null,
            );
          }
          return;
        }
        if (cancelled) return;

        setBusy(true);
        setTitle("S01E01");
        setDefaultHint(meta.title);

        const subRes = await fetch(meta.subsUrl as string);
        if (!subRes.ok) {
          throw new Error(`Failed to load default subtitles (${subRes.status})`);
        }
        const subText = await subRes.text();
        if (cancelled) return;

        await openFromSources({
          videoSrc: meta.videoUrl as string,
          subText,
          subName: "S01E01.en.vtt",
          episodeTitle: (meta.title as string) || "S01E01",
          revokeObjectUrl: true,
        });
      } catch (err) {
        if (!cancelled) {
          setDefaultHint(
            err instanceof Error ? err.message : String(err),
          );
        }
      } finally {
        if (!cancelled) setBusy(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [openFromSources]);

  async function onOpen(e: FormEvent) {
    e.preventDefault();
    if (!videoFile || !subFile) {
      toast.error("Choose both a video file and a subtitle (.vtt/.srt)");
      return;
    }
    const subName = subFile.name.toLowerCase();
    if (!subName.endsWith(".vtt") && !subName.endsWith(".srt")) {
      toast.error("subtitle must be .vtt or .srt");
      return;
    }

    setBusy(true);
    try {
      const text = await subFile.text();
      const url = URL.createObjectURL(videoFile);
      await openFromSources({
        videoSrc: url,
        subText: text,
        subName: subFile.name,
        episodeTitle: title.trim() || videoFile.name,
        revokeObjectUrl: true,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-col gap-5">
      {videoUrl ? (
        <EpisodePlayer
          key={videoUrl}
          src={videoUrl}
          title={displayTitle ?? undefined}
          cues={cues}
          lookup={lookup}
          makeActions={makeActions}
        />
      ) : null}

      <AnimeBrowse
        busy={busy}
        onOpen={async (payload) => {
          setBusy(true);
          try {
            await openFromSources({
              videoSrc: payload.videoUrl,
              subText: payload.subText,
              subName: payload.subName,
              episodeTitle: payload.episodeTitle,
              revokeObjectUrl: true,
            });
          } finally {
            setBusy(false);
          }
        }}
      />

      <details
        open={pickerOpen}
        onToggle={(e) => setPickerOpen(e.currentTarget.open)}
        className="group rounded-xl bg-secondary/60 open:bg-secondary/80"
      >
        <summary className="cursor-pointer list-none px-4 py-3 text-sm font-medium marker:content-none [&::-webkit-details-marker]:hidden">
          <span className="inline-flex items-center gap-2">
            Local files
            <span className="text-xs font-normal text-muted-foreground group-open:hidden">
              · video + subtitles from disk
            </span>
          </span>
        </summary>
        <form onSubmit={onOpen} className="border-t border-black/5 px-4 pb-4 pt-3">
          <p className="text-sm text-muted-foreground">
            Bundled demo loads automatically when available. Or pick your own
            video and subtitle files (stay in the browser).
          </p>
          {defaultHint ? (
            <p className="mt-2 text-xs text-muted-foreground">{defaultHint}</p>
          ) : null}
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <div className="flex flex-col gap-1.5 text-sm">
              <Label htmlFor="ep-title">Title</Label>
              <Input
                id="ep-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="S01E01"
              />
            </div>
            <div className="flex flex-col gap-1.5 text-sm">
              <Label htmlFor="ep-video">Video</Label>
              <Input
                id="ep-video"
                type="file"
                accept="video/*,.mp4,.webm,.mkv,.mov"
                className="cursor-pointer pt-1.5"
                onChange={(e) => setVideoFile(e.target.files?.[0] || null)}
              />
            </div>
            <div className="flex flex-col gap-1.5 text-sm">
              <Label htmlFor="ep-subs">Subtitles</Label>
              <Input
                id="ep-subs"
                type="file"
                accept=".vtt,.srt,text/vtt"
                className="cursor-pointer pt-1.5"
                onChange={(e) => setSubFile(e.target.files?.[0] || null)}
              />
            </div>
          </div>
          <Button type="submit" disabled={busy} className="mt-4 rounded-full px-5">
            {busy ? "Opening…" : "Open"}
          </Button>
        </form>
      </details>
    </section>
  );
}

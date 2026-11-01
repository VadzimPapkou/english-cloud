"use client";

import {
  FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { tokenizeLine } from "@/lib/lemma";
import type { LookupResult } from "@/lib/types";
import { formatCueTime, type VttCue } from "@/lib/vtt";
import { WordToken, type WordActions } from "@/components/word-token";

type MediaItem = { id: number; title: string; created_at: string };

export function VideoTab() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const cueListRef = useRef<HTMLDivElement>(null);
  const cueEls = useRef<Map<number, HTMLDivElement>>(new Map());
  const wasPlaying = useRef(false);
  const hoverPaused = useRef(false);

  const [items, setItems] = useState<MediaItem[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [cues, setCues] = useState<VttCue[]>([]);
  const [lookup, setLookup] = useState<Record<string, LookupResult>>({});
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [subFile, setSubFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refreshList = useCallback(async () => {
    const res = await fetch("/api/media");
    const data = await res.json();
    if (!res.ok || !data.ok) {
      setError(data.error || "failed to list media");
      return;
    }
    setItems(data.items);
    if (!selectedId && data.items[0]) setSelectedId(data.items[0].id);
  }, [selectedId]);

  useEffect(() => {
    void refreshList();
  }, [refreshList]);

  useEffect(() => {
    if (selectedId == null) {
      setCues([]);
      setLookup({});
      return;
    }
    let cancelled = false;
    (async () => {
      setError(null);
      const res = await fetch(`/api/media/${selectedId}/cues`);
      const data = await res.json();
      if (cancelled) return;
      if (!res.ok || !data.ok) {
        setError(data.error || "failed to load cues");
        return;
      }
      setCues(data.cues);
      const lemmas = new Set<string>();
      for (const cue of data.cues as VttCue[]) {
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
      if (!cancelled && lookRes.ok) setLookup(lookData.lookup || {});
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  const onTimeUpdate = useCallback(() => {
    const t = videoRef.current?.currentTime ?? 0;
    let idx: number | null = null;
    for (let i = 0; i < cues.length; i++) {
      const c = cues[i];
      if (t >= c.startSec && t <= c.endSec) {
        idx = i;
        break;
      }
      if (t < c.startSec) break;
      idx = i;
    }
    setActiveIdx((prev) => (prev === idx ? prev : idx));
  }, [cues]);

  useEffect(() => {
    if (activeIdx == null) return;
    const el = cueEls.current.get(activeIdx);
    el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [activeIdx]);

  function pauseForHover() {
    const v = videoRef.current;
    if (!v || v.paused) return;
    wasPlaying.current = true;
    hoverPaused.current = true;
    v.pause();
  }

  function resumeAfterHover() {
    const v = videoRef.current;
    if (!v || !hoverPaused.current) return;
    hoverPaused.current = false;
    if (wasPlaying.current) void v.play();
    wasPlaying.current = false;
  }

  function seekTo(cue: VttCue) {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = cue.startSec + 0.01;
    void v.play();
  }

  const makeActions = useCallback(
    (lemma: string, context: string): WordActions => ({
      onCreateCard: async () => {
        setMessage(null);
        const res = await fetch("/api/cards/create", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lemma, context }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          setError(data.error || "create card failed");
        } else {
          setMessage(`Card created for “${lemma}”`);
        }
        setLookup((prev) => ({
          ...prev,
          [lemma]: {
            ...(prev[lemma] || { lemma, cefr: null, anki_note_id: null, anki_interval: null }),
            status: "learning",
            highlight: "learning",
            anki_note_id: data.note_id ?? prev[lemma]?.anki_note_id ?? null,
          },
        }));
      },
      onIgnore: async () => {
        await fetch("/api/words/status", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lemma, status: "ignored" }),
        });
        setLookup((prev) => ({
          ...prev,
          [lemma]: {
            ...(prev[lemma] || { lemma, cefr: null, anki_note_id: null, anki_interval: null }),
            status: "ignored",
            highlight: "ignored",
          },
        }));
      },
      onMarkKnown: async () => {
        await fetch("/api/words/status", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lemma, status: "known" }),
        });
        setLookup((prev) => ({
          ...prev,
          [lemma]: {
            ...(prev[lemma] || { lemma, cefr: null, anki_note_id: null, anki_interval: null }),
            status: "known",
            highlight: "known",
          },
        }));
      },
    }),
    [],
  );

  async function onUpload(e: FormEvent) {
    e.preventDefault();
    if (!videoFile || !subFile) {
      setError("Choose both a video file and a subtitle (.vtt/.srt)");
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const form = new FormData();
      form.set("title", title || videoFile.name);
      form.set("video", videoFile);
      form.set("subtitle", subFile);
      const res = await fetch("/api/media/upload", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || "upload failed");
        return;
      }
      setMessage(`Uploaded “${data.title}”`);
      setTitle("");
      setVideoFile(null);
      setSubFile(null);
      await refreshList();
      setSelectedId(data.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const selected = useMemo(
    () => items.find((i) => i.id === selectedId) || null,
    [items, selectedId],
  );

  return (
    <section className="space-y-4">
      <form
        onSubmit={onUpload}
        className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-card)] p-4 sm:p-5"
      >
        <h2 className="font-[family-name:var(--font-heading)] text-xl">
          Upload episode
        </h2>
        <p className="mt-1 text-sm text-[var(--color-muted-foreground)]">
          Separate video and subtitle files (VTT preferred; SRT accepted).
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <label className="block space-y-1 text-sm sm:col-span-1">
            <span>Title</span>
            <input
              className="w-full rounded-lg border border-[var(--color-border)] bg-white px-3 py-2"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="S01E01"
            />
          </label>
          <label className="block space-y-1 text-sm">
            <span>Video</span>
            <input
              type="file"
              accept="video/*,.mp4,.webm,.mkv,.mov"
              className="block w-full text-sm"
              onChange={(e) => setVideoFile(e.target.files?.[0] || null)}
            />
          </label>
          <label className="block space-y-1 text-sm">
            <span>Subtitles</span>
            <input
              type="file"
              accept=".vtt,.srt,text/vtt"
              className="block w-full text-sm"
              onChange={(e) => setSubFile(e.target.files?.[0] || null)}
            />
          </label>
        </div>
        <button
          type="submit"
          disabled={busy}
          className="mt-4 rounded-lg bg-[var(--color-accent)] px-4 py-2 text-sm font-medium text-[var(--color-accent-foreground)] disabled:opacity-60"
        >
          {busy ? "Uploading…" : "Upload"}
        </button>
      </form>

      {items.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSelectedId(item.id)}
              className={`rounded-full border px-3 py-1 text-sm ${
                selectedId === item.id
                  ? "border-[var(--color-accent)] bg-[var(--color-accent)] text-[var(--color-accent-foreground)]"
                  : "border-[var(--color-border)] bg-white"
              }`}
            >
              {item.title}
            </button>
          ))}
        </div>
      ) : (
        <p className="text-sm text-[var(--color-muted-foreground)]">
          No media yet — upload a video + subtitles to start.
        </p>
      )}

      {message ? <p className="text-sm text-teal-800">{message}</p> : null}
      {error ? <p className="text-sm text-[var(--color-danger)]">{error}</p> : null}

      {selectedId != null ? (
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <div
            className="overflow-hidden rounded-2xl border border-[var(--color-border)] bg-black"
            onMouseEnter={pauseForHover}
            onMouseLeave={resumeAfterHover}
            onTouchStart={pauseForHover}
            onTouchEnd={resumeAfterHover}
          >
            <video
              ref={videoRef}
              key={selectedId}
              className="aspect-video w-full"
              controls
              playsInline
              preload="metadata"
              src={`/api/media/${selectedId}/video`}
              onTimeUpdate={onTimeUpdate}
            />
            <div className="border-t border-white/10 bg-black/80 px-3 py-2 text-xs text-white/70">
              {selected?.title || "Video"} · hover/touch pauses for reading
            </div>
          </div>

          <div
            ref={cueListRef}
            className="max-h-[70vh] overflow-y-auto rounded-2xl border border-[var(--color-border)] bg-[var(--color-card)]"
            onMouseEnter={pauseForHover}
            onMouseLeave={resumeAfterHover}
          >
            <div className="sticky top-0 z-10 border-b border-[var(--color-border)] bg-[var(--color-card)] px-4 py-2 text-sm font-medium">
              Subtitles · right-click / tap word for actions
            </div>
            <div className="space-y-1 p-2 sm:p-3">
              {cues.map((cue, i) => (
                <div
                  key={cue.index}
                  ref={(el) => {
                    if (el) cueEls.current.set(i, el);
                    else cueEls.current.delete(i);
                  }}
                  className={`flex cursor-pointer gap-3 rounded-xl px-3 py-2 text-[0.98rem] leading-relaxed ${
                    activeIdx === i ? "cue-active" : "hover:bg-[var(--color-muted)]"
                  }`}
                  onClick={() => seekTo(cue)}
                >
                  <time className="w-12 shrink-0 pt-0.5 font-mono text-xs text-[var(--color-muted-foreground)]">
                    {formatCueTime(cue.start)}
                  </time>
                  <p className="min-w-0 flex-1">
                    {tokenizeLine(cue.text).map((tok, ti) =>
                      tok.isWord && tok.lemma ? (
                        <WordToken
                          key={`${cue.index}-${ti}`}
                          text={tok.text}
                          lemma={tok.lemma}
                          info={lookup[tok.lemma]}
                          actions={makeActions(tok.lemma, cue.text)}
                        />
                      ) : (
                        <span key={`${cue.index}-${ti}`}>{tok.text}</span>
                      ),
                    )}
                  </p>
                </div>
              ))}
              {cues.length === 0 ? (
                <p className="p-4 text-sm text-[var(--color-muted-foreground)]">
                  No cues loaded.
                </p>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}

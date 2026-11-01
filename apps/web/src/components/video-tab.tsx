"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { tokenizeLine } from "@/lib/lemma";
import type { LookupResult } from "@/lib/types";
import type { VttCue } from "@/lib/vtt";
import type { WordActions } from "@/components/word-token";
import { EpisodePlayer } from "@/components/episode-player";

type MediaItem = { id: number; title: string; created_at: string };

export function VideoTab() {
  const [items, setItems] = useState<MediaItem[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [cues, setCues] = useState<VttCue[]>([]);
  const [lookup, setLookup] = useState<Record<string, LookupResult>>({});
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
            ...(prev[lemma] || {
              lemma,
              cefr: null,
              anki_note_id: null,
              anki_interval: null,
            }),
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
            ...(prev[lemma] || {
              lemma,
              cefr: null,
              anki_note_id: null,
              anki_interval: null,
            }),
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
            ...(prev[lemma] || {
              lemma,
              cefr: null,
              anki_note_id: null,
              anki_interval: null,
            }),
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
        <EpisodePlayer
          key={selectedId}
          src={`/api/media/${selectedId}/video`}
          title={selected?.title}
          cues={cues}
          lookup={lookup}
          makeActions={makeActions}
        />
      ) : null}
    </section>
  );
}

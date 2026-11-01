"use client";

import {
  FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { tokenizeLine } from "@/lib/lemma";
import type { LookupResult } from "@/lib/types";
import { parseSubtitleFile, type VttCue } from "@/lib/vtt";
import type { WordActions } from "@/components/word-token";
import { EpisodePlayer } from "@/components/episode-player";

export function VideoTab() {
  const videoUrlRef = useRef<string | null>(null);

  const [cues, setCues] = useState<VttCue[]>([]);
  const [lookup, setLookup] = useState<Record<string, LookupResult>>({});
  const [title, setTitle] = useState("");
  const [displayTitle, setDisplayTitle] = useState<string | null>(null);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [subFile, setSubFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (videoUrlRef.current) {
        URL.revokeObjectURL(videoUrlRef.current);
        videoUrlRef.current = null;
      }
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

  async function onOpen(e: FormEvent) {
    e.preventDefault();
    if (!videoFile || !subFile) {
      setError("Choose both a video file and a subtitle (.vtt/.srt)");
      return;
    }
    const subName = subFile.name.toLowerCase();
    if (!subName.endsWith(".vtt") && !subName.endsWith(".srt")) {
      setError("subtitle must be .vtt or .srt");
      return;
    }

    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const text = await subFile.text();
      const nextCues = parseSubtitleFile(text, subFile.name);
      if (nextCues.length === 0) {
        setError("No subtitle cues found in the file");
        return;
      }

      if (videoUrlRef.current) URL.revokeObjectURL(videoUrlRef.current);
      const url = URL.createObjectURL(videoFile);
      videoUrlRef.current = url;

      setVideoUrl(url);
      setCues(nextCues);
      setDisplayTitle(title.trim() || videoFile.name);
      setMessage(
        `Opened “${title.trim() || videoFile.name}” · ${nextCues.length} cues`,
      );
      await loadLookup(nextCues);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-4">
      <form
        onSubmit={onOpen}
        className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-card)] p-4 sm:p-5"
      >
        <h2 className="font-[family-name:var(--font-heading)] text-xl">
          Open episode
        </h2>
        <p className="mt-1 text-sm text-[var(--color-muted-foreground)]">
          Video and subtitles stay in the browser — nothing is uploaded.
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
          {busy ? "Opening…" : "Open"}
        </button>
      </form>

      {!videoUrl ? (
        <p className="text-sm text-[var(--color-muted-foreground)]">
          Choose a local video + subtitles to start.
        </p>
      ) : null}

      {message ? <p className="text-sm text-teal-800">{message}</p> : null}
      {error ? <p className="text-sm text-[var(--color-danger)]">{error}</p> : null}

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
    </section>
  );
}

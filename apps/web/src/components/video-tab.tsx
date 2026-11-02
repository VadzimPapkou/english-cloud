"use client";

import {
  FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { tokenizeLine } from "@/lib/lemma";
import type { LookupResult } from "@/lib/types";
import { parseSubtitleFile, type VttCue } from "@/lib/vtt";
import type { WordActions } from "@/components/word-token";
import { EpisodePlayer } from "@/components/episode-player";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function VideoTab() {
  const videoUrlRef = useRef<string | null>(null);

  const [cues, setCues] = useState<VttCue[]>([]);
  const [lookup, setLookup] = useState<Record<string, LookupResult>>({});
  const [title, setTitle] = useState("S01E01");
  const [displayTitle, setDisplayTitle] = useState<string | null>(null);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [subFile, setSubFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [defaultHint, setDefaultHint] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(true);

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
        const res = await fetch("/api/cards/create", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lemma, context }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          toast.error(data.error || "create card failed");
        } else {
          toast.success(`Card created for “${lemma}”`);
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

      if (opts.revokeObjectUrl !== false && videoUrlRef.current) {
        URL.revokeObjectURL(videoUrlRef.current);
        videoUrlRef.current = null;
      }

      if (opts.videoSrc.startsWith("blob:")) {
        videoUrlRef.current = opts.videoSrc;
      }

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
                ? "Default Apothecary S01E01 media not found on disk — pick files manually."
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

      <details
        open={pickerOpen}
        onToggle={(e) => setPickerOpen(e.currentTarget.open)}
        className="group rounded-xl bg-secondary/60 open:bg-secondary/80"
      >
        <summary className="cursor-pointer list-none px-4 py-3 text-sm font-medium marker:content-none [&::-webkit-details-marker]:hidden">
          <span className="inline-flex items-center gap-2">
            Open episode
            <span className="text-xs font-normal text-muted-foreground group-open:hidden">
              · change files
            </span>
          </span>
        </summary>
        <form onSubmit={onOpen} className="border-t border-black/5 px-4 pb-4 pt-3">
          <p className="text-sm text-muted-foreground">
            Defaults to Apothecary S01E01 dub from sibling{" "}
            <code className="text-xs">english/tmp</code> + opensubtitles. Manual
            picks stay in the browser.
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

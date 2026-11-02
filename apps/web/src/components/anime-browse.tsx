"use client";

import {
  FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Clapperboard,
  Download,
  Loader2,
  Search,
  Subtitles,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

type SearchHit = { id: string; title: string };

type EpisodeRow = {
  id: string;
  number: string;
  cache: {
    sub: { id: number; status: string } | null;
    dub: { id: number; status: string } | null;
  };
};

type CacheItem = {
  id: number;
  sourceId: string;
  title: string;
  episode: string;
  mode: "sub" | "dub";
  status: string;
  bytes: number | null;
  error: string | null;
  lastUsedAt: string;
  videoUrl: string | null;
  downloading?: boolean;
};

type SubItem = {
  id: number;
  label: string;
  lang: string;
  sourceKind: string;
  url: string;
};

export type AnimeOpenPayload = {
  videoUrl: string;
  subText: string;
  subName: string;
  episodeTitle: string;
};

type Props = {
  onOpen: (payload: AnimeOpenPayload) => Promise<void>;
  busy?: boolean;
};

function formatBytes(n: number | null | undefined) {
  if (!n || n <= 0) return "";
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function statusTone(status: string) {
  if (status === "ready") return "text-emerald-600 dark:text-emerald-400";
  if (status === "downloading" || status === "queued")
    return "text-sky-600 dark:text-sky-400";
  if (status === "error") return "text-destructive";
  return "text-muted-foreground";
}

export function AnimeBrowse({ onOpen, busy }: Props) {
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [selected, setSelected] = useState<SearchHit | null>(null);
  const [episodes, setEpisodes] = useState<EpisodeRow[]>([]);
  const [loadingEps, setLoadingEps] = useState(false);
  const [mode, setMode] = useState<"sub" | "dub">("dub");
  const [activeEp, setActiveEp] = useState<string | null>(null);
  const [cacheItem, setCacheItem] = useState<CacheItem | null>(null);
  const [subs, setSubs] = useState<SubItem[]>([]);
  const [selectedSubId, setSelectedSubId] = useState<number | null>(null);
  const [ttlHours, setTtlHours] = useState(2);
  const [library, setLibrary] = useState<CacheItem[]>([]);
  const [actionBusy, setActionBusy] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const clearPoll = useCallback(() => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  useEffect(() => () => clearPoll(), [clearPoll]);

  const refreshLibrary = useCallback(async () => {
    try {
      const res = await fetch("/api/anime/cache");
      const data = await res.json();
      if (res.ok && data.ok) {
        setLibrary(data.items || []);
        if (typeof data.ttlHours === "number") setTtlHours(data.ttlHours);
      }
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    void refreshLibrary();
  }, [refreshLibrary]);

  const loadSubs = useCallback(
    async (episodeFileId: number, forMode: "sub" | "dub" = mode) => {
      // ensure=1: reuse DB row, else download into DB (dub SDH / sub softsubs).
      const res = await fetch(
        `/api/anime/cache/${episodeFileId}/subs?ensure=1`,
      );
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setSubs([]);
        return;
      }
      if (data.fetchError) {
        toast.error(`Subtitles: ${data.fetchError}`);
      }
      const items = (data.items || []) as SubItem[];
      setSubs(items);
      setSelectedSubId((prev) => {
        if (prev && items.some((s) => s.id === prev)) return prev;
        const want =
          forMode === "dub" ? /english \(dub\)/i : /english \(sub\)/i;
        const preferred =
          items.find((s) => want.test(s.label)) || items[0];
        return preferred?.id ?? null;
      });
    },
    [mode],
  );

  const pollItem = useCallback(
    (id: number) => {
      clearPoll();
      pollRef.current = setInterval(async () => {
        try {
          const res = await fetch(`/api/anime/cache/${id}`);
          const data = await res.json();
          if (!res.ok || !data.ok) return;
          const item = data.item as CacheItem;
          setCacheItem(item);
          if (item.status === "ready") {
            clearPoll();
            await loadSubs(item.id, item.mode);
            await refreshLibrary();
            toast.success(`Ready · ep ${item.episode} (${item.mode})`);
          } else if (item.status === "error") {
            clearPoll();
            toast.error(item.error || "Download failed");
            await refreshLibrary();
          }
        } catch {
          /* ignore poll errors */
        }
      }, 2000);
    },
    [clearPoll, loadSubs, refreshLibrary],
  );

  async function onSearch(e: FormEvent) {
    e.preventDefault();
    const q = query.trim();
    if (q.length < 2) {
      toast.error("Type at least 2 characters");
      return;
    }
    setSearching(true);
    setSelected(null);
    setEpisodes([]);
    setCacheItem(null);
    setSubs([]);
    setActiveEp(null);
    try {
      const res = await fetch(`/api/anime/search?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Search failed");
      setHits(data.results || []);
      if (!(data.results || []).length) toast.message("No shows found");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setSearching(false);
    }
  }

  async function selectShow(hit: SearchHit) {
    setSelected(hit);
    setLoadingEps(true);
    setEpisodes([]);
    setCacheItem(null);
    setSubs([]);
    setActiveEp(null);
    clearPoll();
    try {
      const res = await fetch(
        `/api/anime/episodes?sourceId=${encodeURIComponent(hit.id)}`,
      );
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Episodes failed");
      setEpisodes(data.episodes || []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingEps(false);
    }
  }

  async function startDownload(epNumber: string) {
    if (!selected) return;
    setActiveEp(epNumber);
    setActionBusy(true);
    setSubs([]);
    setSelectedSubId(null);
    try {
      const res = await fetch("/api/anime/download", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceId: selected.id,
          title: selected.title,
          episode: epNumber,
          mode,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Download failed");
      const item = data.item as CacheItem;
      setCacheItem(item);
      await refreshLibrary();
      if (item.status === "ready") {
        await loadSubs(item.id, item.mode);
        toast.success("Already cached");
      } else {
        toast.message(`Downloading ep ${epNumber}…`);
        pollItem(item.id);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setActionBusy(false);
    }
  }

  async function openCached(item: CacheItem, subId?: number | null) {
    if (item.status !== "ready" || !item.videoUrl) {
      toast.error("Video not ready yet");
      return;
    }
    const sid = subId ?? selectedSubId;
    if (!sid) {
      toast.error("Pick or upload subtitles first");
      return;
    }
    setActionBusy(true);
    try {
      const subRes = await fetch(`/api/anime/subs/${sid}?format=json`);
      const subData = await subRes.json();
      if (!subRes.ok || !subData.ok) {
        throw new Error(subData.error || "Failed to load subtitles");
      }
      await onOpen({
        videoUrl: item.videoUrl,
        subText: subData.item.content as string,
        subName: `${subData.item.label || "subs"}.vtt`,
        episodeTitle: `${item.title} · E${item.episode} (${item.mode})`,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setActionBusy(false);
    }
  }

  async function onUploadSubs(file: File | null) {
    if (!cacheItem || !file) return;
    const name = file.name.toLowerCase();
    if (!name.endsWith(".vtt") && !name.endsWith(".srt")) {
      toast.error("Use .vtt or .srt");
      return;
    }
    setActionBusy(true);
    try {
      const content = await file.text();
      const res = await fetch(`/api/anime/cache/${cacheItem.id}/subs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content,
          fileName: file.name,
          label: file.name,
          lang: "en",
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Upload failed");
      await loadSubs(cacheItem.id);
      setSelectedSubId(data.item.id);
      toast.success("Subtitles saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setActionBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  const downloading =
    cacheItem?.status === "downloading" || cacheItem?.status === "queued";

  const episodeButtons = useMemo(() => episodes, [episodes]);

  return (
    <section className="overflow-hidden rounded-2xl border border-border/70 bg-gradient-to-b from-secondary/80 to-secondary/40">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-black/5 px-4 py-3 dark:border-white/5">
        <div>
          <div className="flex items-center gap-2 text-sm font-medium">
            <Clapperboard className="size-4 opacity-70" />
            Browse & cache
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Search → download to tmp → stream. Unused files drop after{" "}
            {ttlHours}h.
          </p>
        </div>
        <div className="flex rounded-full bg-background/70 p-0.5 text-xs">
          {(["dub", "sub"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={cn(
                "rounded-full px-3 py-1 capitalize transition-colors",
                mode === m
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      <form
        onSubmit={onSearch}
        className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center"
      >
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search anime title…"
            className="h-10 rounded-full border-0 bg-background/90 pl-10 shadow-sm"
            autoComplete="off"
          />
        </div>
        <Button
          type="submit"
          disabled={searching}
          className="h-10 rounded-full px-5"
        >
          {searching ? (
            <>
              <Loader2 className="size-4 animate-spin" />
              Searching
            </>
          ) : (
            "Search"
          )}
        </Button>
      </form>

      {hits.length > 0 ? (
        <div className="flex gap-2 overflow-x-auto px-4 pb-3">
          {hits.map((hit) => {
            const active = selected?.id === hit.id;
            return (
              <button
                key={hit.id}
                type="button"
                onClick={() => void selectShow(hit)}
                className={cn(
                  "shrink-0 rounded-xl px-3.5 py-2 text-left text-sm transition-all",
                  active
                    ? "bg-foreground text-background shadow-md"
                    : "bg-background/70 text-foreground hover:bg-background",
                )}
              >
                <div className="max-w-[220px] truncate font-medium">
                  {hit.title}
                </div>
              </button>
            );
          })}
        </div>
      ) : null}

      {selected ? (
        <div className="border-t border-black/5 px-4 py-3 dark:border-white/5">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="truncate text-sm font-medium">{selected.title}</h3>
            {loadingEps ? (
              <Loader2 className="size-4 animate-spin text-muted-foreground" />
            ) : (
              <span className="text-xs text-muted-foreground">
                {episodeButtons.length} eps · {mode}
              </span>
            )}
          </div>
          <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto pr-1">
            {episodeButtons.map((ep) => {
              const cached = mode === "dub" ? ep.cache.dub : ep.cache.sub;
              const isActive = activeEp === ep.number;
              return (
                <button
                  key={ep.number}
                  type="button"
                  disabled={actionBusy || downloading}
                  onClick={() => void startDownload(ep.number)}
                  className={cn(
                    "relative min-w-10 rounded-lg px-2.5 py-1.5 text-sm tabular-nums transition-colors",
                    isActive
                      ? "bg-[#065fd4] text-white"
                      : cached?.status === "ready"
                        ? "bg-emerald-500/15 text-foreground hover:bg-emerald-500/25"
                        : "bg-background/80 hover:bg-background",
                  )}
                  title={
                    cached
                      ? `${cached.status}`
                      : `Download ep ${ep.number} (${mode})`
                  }
                >
                  {ep.number}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {cacheItem ? (
        <div className="space-y-3 border-t border-black/5 px-4 py-3 dark:border-white/5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="truncate text-sm font-medium">
                {cacheItem.title} · E{cacheItem.episode}
              </div>
              <div className={cn("text-xs", statusTone(cacheItem.status))}>
                {cacheItem.status}
                {cacheItem.bytes ? ` · ${formatBytes(cacheItem.bytes)}` : ""}
                {downloading ? " · caching to tmp…" : ""}
              </div>
              {cacheItem.error ? (
                <p className="mt-1 max-h-16 overflow-y-auto text-xs text-destructive whitespace-pre-wrap">
                  {cacheItem.error}
                </p>
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2">
              {cacheItem.status === "ready" ? (
                <Button
                  type="button"
                  className="rounded-full"
                  disabled={actionBusy || busy || !selectedSubId}
                  onClick={() => void openCached(cacheItem)}
                >
                  Watch
                </Button>
              ) : downloading ? (
                <Button type="button" variant="secondary" disabled className="rounded-full">
                  <Loader2 className="size-4 animate-spin" />
                  Downloading
                </Button>
              ) : cacheItem.status === "error" ? (
                <Button
                  type="button"
                  variant="secondary"
                  className="rounded-full"
                  disabled={actionBusy}
                  onClick={() =>
                    activeEp ? void startDownload(activeEp) : undefined
                  }
                >
                  <Download className="size-4" />
                  Retry
                </Button>
              ) : null}
            </div>
          </div>

          {cacheItem.status === "ready" ? (
            <div className="rounded-xl bg-background/60 p-3">
              <div className="mb-2 flex items-center gap-2 text-sm font-medium">
                <Subtitles className="size-4 opacity-70" />
                Subtitles
              </div>
              {subs.length === 0 ? (
                <p className="mb-2 text-xs text-muted-foreground">
                  No subtitles yet — dub downloads EN SDH into DB
                  (OpenSubtitles/SubDL, else Whisper); sub uses HiAnime
                  softsubs. Or upload a .vtt / .srt.
                </p>
              ) : (
                <div className="mb-2 flex flex-col gap-1">
                  {subs.map((s) => (
                    <label
                      key={s.id}
                      className={cn(
                        "flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm transition-colors",
                        selectedSubId === s.id
                          ? "bg-foreground/5 ring-1 ring-foreground/15"
                          : "hover:bg-foreground/5",
                      )}
                    >
                      <input
                        type="radio"
                        name="anime-sub"
                        className="accent-[#065fd4]"
                        checked={selectedSubId === s.id}
                        onChange={() => setSelectedSubId(s.id)}
                      />
                      <span className="min-w-0 flex-1 truncate">{s.label}</span>
                      <span className="text-[11px] text-muted-foreground uppercase">
                        {s.lang} · {s.sourceKind}
                      </span>
                    </label>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap items-end gap-2">
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <Label htmlFor="anime-sub-upload" className="text-xs">
                    Upload subtitles
                  </Label>
                  <Input
                    id="anime-sub-upload"
                    ref={fileRef}
                    type="file"
                    accept=".vtt,.srt,text/vtt"
                    className="cursor-pointer"
                    onChange={(e) =>
                      void onUploadSubs(e.target.files?.[0] || null)
                    }
                  />
                </div>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {library.length > 0 ? (
        <div className="border-t border-black/5 px-4 py-3 dark:border-white/5">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-medium tracking-wide text-muted-foreground">
              Cache
            </span>
            <button
              type="button"
              className="text-xs text-muted-foreground hover:text-foreground"
              onClick={() => void refreshLibrary()}
            >
              Refresh
            </button>
          </div>
          <ul className="flex max-h-36 flex-col gap-1 overflow-y-auto">
            {library.map((item) => (
              <li
                key={item.id}
                className="flex items-center gap-2 rounded-lg bg-background/50 px-2.5 py-1.5 text-sm"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate">
                    {item.title}{" "}
                    <span className="text-muted-foreground">
                      E{item.episode} · {item.mode}
                    </span>
                  </div>
                  <div className={cn("text-[11px]", statusTone(item.status))}>
                    {item.status}
                    {item.bytes ? ` · ${formatBytes(item.bytes)}` : ""}
                  </div>
                </div>
                {item.status === "ready" ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="h-7 rounded-full"
                    onClick={() => {
                      setSelected({
                        id: item.sourceId,
                        title: item.title,
                      });
                      setActiveEp(item.episode);
                      setMode(item.mode);
                      setCacheItem(item);
                      void loadSubs(item.id, item.mode);
                    }}
                  >
                    Open
                  </Button>
                ) : item.status === "error" ? (
                  <Trash2 className="size-3.5 text-muted-foreground opacity-50" />
                ) : (
                  <Loader2 className="size-3.5 animate-spin text-muted-foreground" />
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

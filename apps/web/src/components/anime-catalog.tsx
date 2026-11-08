"use client";

import {
  FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { History, Loader2, Search, SlidersHorizontal, X } from "lucide-react";
import { toast } from "sonner";
import { AnimeCatalogGridSkeleton } from "@/components/page-skeletons";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

type SearchHit = {
  id: string;
  title: string;
  coverImage?: string | null;
  episodes?: number | null;
  averageScore?: number | null;
  seasonYear?: number | null;
  format?: string | null;
  status?: string | null;
  genres?: string[];
  color?: string | null;
};

type PageInfo = {
  total: number;
  currentPage: number;
  lastPage: number;
  hasNextPage: boolean;
};

type Meta = {
  genres: string[];
  formats: string[];
  statuses: string[];
  seasons: string[];
  sorts: string[];
  years: number[];
};

type Filters = {
  genre: string;
  format: string;
  status: string;
  season: string;
  seasonYear: string;
  sort: string;
};

const DEFAULT_FILTERS: Filters = {
  genre: "",
  format: "",
  status: "",
  season: "",
  seasonYear: "",
  sort: "TRENDING_DESC",
};

const SORT_LABELS: Record<string, string> = {
  TRENDING_DESC: "Trending",
  POPULARITY_DESC: "Popular",
  SCORE_DESC: "Top rated",
  START_DATE_DESC: "Newest",
  TITLE_ROMAJI: "Title A–Z",
  EPISODES_DESC: "Most episodes",
};

const FORMAT_LABELS: Record<string, string> = {
  TV: "TV",
  TV_SHORT: "TV short",
  MOVIE: "Movie",
  SPECIAL: "Special",
  OVA: "OVA",
  ONA: "ONA",
  MUSIC: "Music",
};

const STATUS_LABELS: Record<string, string> = {
  FINISHED: "Finished",
  RELEASING: "Airing",
  NOT_YET_RELEASED: "Upcoming",
  CANCELLED: "Cancelled",
  HIATUS: "Hiatus",
};

const SEASON_LABELS: Record<string, string> = {
  WINTER: "Winter",
  SPRING: "Spring",
  SUMMER: "Summer",
  FALL: "Fall",
};

function formatLabel(map: Record<string, string>, value: string) {
  return map[value] || value.replace(/_/g, " ").toLowerCase();
}

function SelectField({
  label,
  value,
  onChange,
  options,
  allLabel = "Any",
  allowEmpty = true,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: Array<{ value: string; label: string }>;
  allLabel?: string;
  allowEmpty?: boolean;
}) {
  const items = [
    ...(allowEmpty ? [{ label: allLabel, value: null as string | null }] : []),
    ...options.map((opt) => ({ label: opt.label, value: opt.value })),
  ];

  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="text-[11px] text-muted-foreground">{label}</span>
      <Select
        items={items}
        value={allowEmpty && value === "" ? null : value}
        onValueChange={(next) => onChange(next == null ? "" : String(next))}
      >
        <SelectTrigger
          className={cn(
            "h-9 w-full min-w-[7.5rem] border-0 bg-secondary dark:bg-secondary dark:hover:bg-secondary",
          )}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false} align="start">
          <SelectGroup>
            {items.map((item) => (
              <SelectItem
                key={item.value ?? "__empty"}
                value={item.value}
              >
                {item.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </label>
  );
}

export function AnimeCatalog() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [draftQuery, setDraftQuery] = useState("");
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [pageInfo, setPageInfo] = useState<PageInfo | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [hasHistory, setHasHistory] = useState(false);
  const [, startTransition] = useTransition();
  const abortRef = useRef<AbortController | null>(null);
  const requestId = useRef(0);

  useEffect(() => {
    void fetch("/api/anime/meta")
      .then((r) => r.json())
      .then((data) => {
        if (data.ok) {
          setMeta({
            genres: data.genres || [],
            formats: data.formats || [],
            statuses: data.statuses || [],
            seasons: data.seasons || [],
            sorts: data.sorts || [],
            years: data.years || [],
          });
        }
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/anime/progress")
      .then((r) => r.json())
      .then((data) => {
        if (cancelled || !data.ok) return;
        setHasHistory(Array.isArray(data.items) && data.items.length > 0);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const activeFilterCount = useMemo(() => {
    let n = 0;
    if (filters.genre) n++;
    if (filters.format) n++;
    if (filters.status) n++;
    if (filters.season) n++;
    if (filters.seasonYear) n++;
    if (filters.sort && filters.sort !== "TRENDING_DESC") n++;
    return n;
  }, [filters]);

  const load = useCallback(
    async (opts: {
      q: string;
      page: number;
      filters: Filters;
      append: boolean;
    }) => {
      const id = ++requestId.current;
      abortRef.current?.abort();
      const ac = new AbortController();
      abortRef.current = ac;

      if (opts.append) setLoadingMore(true);
      else setLoading(true);

      try {
        const params = new URLSearchParams();
        if (opts.q.trim()) params.set("q", opts.q.trim());
        params.set("page", String(opts.page));
        params.set("perPage", "24");
        params.set("sort", opts.filters.sort || "TRENDING_DESC");
        if (opts.filters.genre) params.set("genre", opts.filters.genre);
        if (opts.filters.format) params.set("format", opts.filters.format);
        if (opts.filters.status) params.set("status", opts.filters.status);
        if (opts.filters.season) params.set("season", opts.filters.season);
        if (opts.filters.seasonYear) {
          params.set("seasonYear", opts.filters.seasonYear);
        }

        const res = await fetch(`/api/anime/search?${params}`, {
          signal: ac.signal,
        });
        const data = await res.json();
        if (id !== requestId.current) return;
        if (!res.ok || !data.ok) {
          throw new Error(data.error || "Catalog failed");
        }

        const next = (data.results || []) as SearchHit[];
        setHits((prev) => (opts.append ? [...prev, ...next] : next));
        setPageInfo(data.pageInfo || null);
        setPage(opts.page);
        if (!opts.append && !next.length) {
          toast.message("No anime matched these filters");
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (id !== requestId.current) return;
        toast.error(err instanceof Error ? err.message : String(err));
        if (!opts.append) setHits([]);
      } finally {
        if (id === requestId.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    void load({ q: query, page: 1, filters, append: false });
    return () => {
      abortRef.current?.abort();
    };
  }, [query, filters, load]);

  function onSearch(e: FormEvent) {
    e.preventDefault();
    const q = draftQuery.trim();
    if (q && q.length < 2) {
      toast.error("Type at least 2 characters");
      return;
    }
    startTransition(() => setQuery(q));
  }

  function setFilter<K extends keyof Filters>(key: K, value: Filters[K]) {
    setFilters((prev) => ({ ...prev, [key]: value }));
  }

  function clearFilters() {
    setFilters(DEFAULT_FILTERS);
    setDraftQuery("");
    setQuery("");
  }

  function openShow(hit: SearchHit) {
    const params = new URLSearchParams({ title: hit.title, mode: "dub" });
    router.push(
      `/anime/${encodeURIComponent(hit.id)}/1?${params}`,
    );
  }

  return (
    <section className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-medium tracking-tight">Anime</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Browse AniList — streams from built-in providers.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {pageInfo && pageInfo.total <= 1000 ? (
            <p className="text-xs text-muted-foreground tabular-nums">
              {pageInfo.total.toLocaleString()} titles
            </p>
          ) : null}
          {hasHistory ? (
            <Link
              href="/anime/history"
              className={cn(
                buttonVariants({ variant: "secondary", size: "lg" }),
                "h-9 rounded-full px-4",
              )}
            >
              <History className="size-4" />
              Watch history
            </Link>
          ) : null}
        </div>
      </div>

      <form
        onSubmit={onSearch}
        className="flex flex-col gap-2 sm:flex-row sm:items-center"
      >
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={draftQuery}
            onChange={(e) => setDraftQuery(e.target.value)}
            placeholder="Search titles…"
            className="h-10 rounded-full border-0 bg-secondary pl-10 pr-10"
            autoComplete="off"
          />
          {draftQuery ? (
            <button
              type="button"
              aria-label="Clear search"
              className="absolute top-1/2 right-3 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              onClick={() => {
                setDraftQuery("");
                setQuery("");
              }}
            >
              <X className="size-4" />
            </button>
          ) : null}
        </div>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="secondary"
            className="h-10 rounded-full px-4"
            onClick={() => setFiltersOpen((v) => !v)}
          >
            <SlidersHorizontal className="size-4" />
            Filters
            {activeFilterCount > 0 ? (
              <span className="ml-1 rounded-full bg-foreground px-1.5 text-[10px] font-medium text-background tabular-nums">
                {activeFilterCount}
              </span>
            ) : null}
          </Button>
          <Button type="submit" className="h-10 rounded-full px-5">
            Search
          </Button>
        </div>
      </form>

      {filtersOpen || activeFilterCount > 0 ? (
        <div className="rounded-xl bg-secondary/50 p-3 sm:p-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <SelectField
              label="Sort"
              value={filters.sort}
              onChange={(v) => setFilter("sort", v || "TRENDING_DESC")}
              allowEmpty={false}
              options={(meta?.sorts || Object.keys(SORT_LABELS)).map((s) => ({
                value: s,
                label: SORT_LABELS[s] || s,
              }))}
            />
            <SelectField
              label="Genre"
              value={filters.genre}
              onChange={(v) => setFilter("genre", v)}
              options={(meta?.genres || []).map((g) => ({
                value: g,
                label: g,
              }))}
            />
            <SelectField
              label="Format"
              value={filters.format}
              onChange={(v) => setFilter("format", v)}
              options={(meta?.formats || []).map((f) => ({
                value: f,
                label: formatLabel(FORMAT_LABELS, f),
              }))}
            />
            <SelectField
              label="Status"
              value={filters.status}
              onChange={(v) => setFilter("status", v)}
              options={(meta?.statuses || []).map((s) => ({
                value: s,
                label: formatLabel(STATUS_LABELS, s),
              }))}
            />
            <SelectField
              label="Season"
              value={filters.season}
              onChange={(v) => setFilter("season", v)}
              options={(meta?.seasons || []).map((s) => ({
                value: s,
                label: formatLabel(SEASON_LABELS, s),
              }))}
            />
            <SelectField
              label="Year"
              value={filters.seasonYear}
              onChange={(v) => setFilter("seasonYear", v)}
              options={(meta?.years || []).map((y) => ({
                value: String(y),
                label: String(y),
              }))}
            />
          </div>
          {activeFilterCount > 0 ? (
            <div className="mt-3 flex justify-end">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 rounded-full"
                onClick={clearFilters}
              >
                Reset filters
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {loading ? (
        <AnimeCatalogGridSkeleton />
      ) : hits.length > 0 ? (
        <>
          <ul className="grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6">
            {hits.map((hit) => (
              <li key={hit.id}>
                <button
                  type="button"
                  onClick={() => openShow(hit)}
                  className={cn(
                    "group flex w-full flex-col gap-2 text-left outline-none",
                    "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                  )}
                >
                  <div
                    className="relative aspect-[3/4] overflow-hidden rounded-xl bg-secondary"
                    style={
                      hit.color
                        ? { backgroundColor: `${hit.color}22` }
                        : undefined
                    }
                  >
                    {hit.coverImage ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={hit.coverImage}
                        alt=""
                        loading="lazy"
                        className="size-full object-cover transition-transform duration-300 ease-out group-hover:scale-105"
                      />
                    ) : null}
                    {hit.averageScore != null ? (
                      <span className="absolute top-2 right-2 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-medium text-white tabular-nums backdrop-blur-sm">
                        {(hit.averageScore / 10).toFixed(1)}
                      </span>
                    ) : null}
                  </div>
                  <div className="min-w-0 px-0.5">
                    <p className="line-clamp-2 text-sm font-medium leading-snug transition-colors group-hover:text-[#065fd4] dark:group-hover:text-[#3ea6ff]">
                      {hit.title}
                    </p>
                    <p className="mt-0.5 truncate text-[12px] text-muted-foreground">
                      {[
                        hit.format ? formatLabel(FORMAT_LABELS, hit.format) : null,
                        hit.seasonYear,
                        hit.episodes != null ? `${hit.episodes} ep` : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                </button>
              </li>
            ))}
          </ul>

          {pageInfo?.hasNextPage ? (
            <div className="flex justify-center pt-1">
              <Button
                type="button"
                variant="secondary"
                disabled={loadingMore}
                className="h-10 rounded-full px-6"
                onClick={() =>
                  void load({
                    q: query,
                    page: page + 1,
                    filters,
                    append: true,
                  })
                }
              >
                {loadingMore ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    Loading
                  </>
                ) : (
                  "Load more"
                )}
              </Button>
            </div>
          ) : null}
        </>
      ) : (
        <div className="rounded-xl bg-secondary/40 px-4 py-10 text-center">
          <p className="text-sm text-muted-foreground">
            Nothing here — try another search or clear filters.
          </p>
        </div>
      )}
    </section>
  );
}

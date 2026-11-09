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
import { useTranslations } from "next-intl";
import { History, Loader2, Search, SlidersHorizontal, X } from "lucide-react";
import { toast } from "sonner";
import { AnimeMediaHoverOverlay } from "@/components/anime-media-popover";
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
  titleEnglish?: string | null;
  titleRomaji?: string | null;
  titleNative?: string | null;
  coverImage?: string | null;
  episodes?: number | null;
  averageScore?: number | null;
  seasonYear?: number | null;
  season?: string | null;
  format?: string | null;
  status?: string | null;
  genres?: string[];
  description?: string | null;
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

const SORT_KEYS = [
  "TRENDING_DESC",
  "POPULARITY_DESC",
  "SCORE_DESC",
  "START_DATE_DESC",
  "TITLE_ROMAJI",
  "EPISODES_DESC",
] as const;

function formatFallback(value: string) {
  return value.replace(/_/g, " ").toLowerCase();
}

function SelectField({
  label,
  value,
  onChange,
  options,
  allLabel,
  allowEmpty = true,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: Array<{ value: string; label: string }>;
  allLabel: string;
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
  const t = useTranslations("anime");
  const tNav = useTranslations("nav");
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

  const sortLabel = useCallback(
    (value: string) => {
      switch (value) {
        case "TRENDING_DESC":
          return t("sortTrending");
        case "POPULARITY_DESC":
          return t("sortPopular");
        case "SCORE_DESC":
          return t("sortTopRated");
        case "START_DATE_DESC":
          return t("sortNewest");
        case "TITLE_ROMAJI":
          return t("sortTitle");
        case "EPISODES_DESC":
          return t("sortEpisodes");
        default:
          return formatFallback(value);
      }
    },
    [t],
  );

  const formatLabel = useCallback(
    (value: string) => {
      switch (value) {
        case "TV":
          return t("formatTv");
        case "TV_SHORT":
          return t("formatTvShort");
        case "MOVIE":
          return t("formatMovie");
        case "SPECIAL":
          return t("formatSpecial");
        case "OVA":
          return t("formatOva");
        case "ONA":
          return t("formatOna");
        case "MUSIC":
          return t("formatMusic");
        default:
          return formatFallback(value);
      }
    },
    [t],
  );

  const statusLabel = useCallback(
    (value: string) => {
      switch (value) {
        case "FINISHED":
          return t("statusFinished");
        case "RELEASING":
          return t("statusAiring");
        case "NOT_YET_RELEASED":
          return t("statusUpcoming");
        case "CANCELLED":
          return t("statusCancelled");
        case "HIATUS":
          return t("statusHiatus");
        default:
          return formatFallback(value);
      }
    },
    [t],
  );

  const seasonLabel = useCallback(
    (value: string) => {
      switch (value) {
        case "WINTER":
          return t("seasonWinter");
        case "SPRING":
          return t("seasonSpring");
        case "SUMMER":
          return t("seasonSummer");
        case "FALL":
          return t("seasonFall");
        default:
          return formatFallback(value);
      }
    },
    [t],
  );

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
          throw new Error(data.error || t("catalogFailed"));
        }

        const next = (data.results || []) as SearchHit[];
        setHits((prev) => (opts.append ? [...prev, ...next] : next));
        setPageInfo(data.pageInfo || null);
        setPage(opts.page);
        if (!opts.append && !next.length) {
          toast.message(t("noMatch"));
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
    [t],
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
      toast.error(t("typeMinChars"));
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
    router.push(`/anime/${encodeURIComponent(hit.id)}/1`);
  }

  return (
    <section className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-medium tracking-tight">{tNav("anime")}</h1>
        </div>
        <div className="flex items-center gap-3">
          {pageInfo && pageInfo.total <= 1000 ? (
            <p className="text-xs text-muted-foreground tabular-nums">
              {pageInfo.total.toLocaleString()}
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
              {t("historyLink")}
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
            placeholder={t("searchPlaceholder")}
            className="h-10 rounded-full border-0 bg-secondary pl-10 pr-10"
            autoComplete="off"
          />
          {draftQuery ? (
            <button
              type="button"
              aria-label={t("clearSearch")}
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
            {t("filters")}
            {activeFilterCount > 0 ? (
              <span className="ml-1 rounded-full bg-foreground px-1.5 text-[10px] font-medium text-background tabular-nums">
                {activeFilterCount}
              </span>
            ) : null}
          </Button>
          <Button type="submit" className="h-10 rounded-full px-5">
            {t("search")}
          </Button>
        </div>
      </form>

      {filtersOpen || activeFilterCount > 0 ? (
        <div className="rounded-xl bg-secondary/50 p-3 sm:p-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <SelectField
              label={t("sort")}
              value={filters.sort}
              onChange={(v) => setFilter("sort", v || "TRENDING_DESC")}
              allowEmpty={false}
              allLabel={t("any")}
              options={(meta?.sorts || [...SORT_KEYS]).map((s) => ({
                value: s,
                label: sortLabel(s),
              }))}
            />
            <SelectField
              label={t("genre")}
              value={filters.genre}
              onChange={(v) => setFilter("genre", v)}
              allLabel={t("any")}
              options={(meta?.genres || []).map((g) => ({
                value: g,
                label: g,
              }))}
            />
            <SelectField
              label={t("format")}
              value={filters.format}
              onChange={(v) => setFilter("format", v)}
              allLabel={t("any")}
              options={(meta?.formats || []).map((f) => ({
                value: f,
                label: formatLabel(f),
              }))}
            />
            <SelectField
              label={t("status")}
              value={filters.status}
              onChange={(v) => setFilter("status", v)}
              allLabel={t("any")}
              options={(meta?.statuses || []).map((s) => ({
                value: s,
                label: statusLabel(s),
              }))}
            />
            <SelectField
              label={t("season")}
              value={filters.season}
              onChange={(v) => setFilter("season", v)}
              allLabel={t("any")}
              options={(meta?.seasons || []).map((s) => ({
                value: s,
                label: seasonLabel(s),
              }))}
            />
            <SelectField
              label={t("year")}
              value={filters.seasonYear}
              onChange={(v) => setFilter("seasonYear", v)}
              allLabel={t("any")}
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
                {t("clearFilters")}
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
                        className="anime-catalog-cover size-full object-cover"
                      />
                    ) : (
                      <div className="size-full bg-secondary transition-colors group-hover:bg-secondary/40 group-focus-visible:bg-secondary/40" />
                    )}
                    {hit.averageScore != null ? (
                      <span className="absolute top-2 right-2 z-10 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-medium text-white tabular-nums transition-opacity duration-500 ease-out group-hover:opacity-0 group-focus-visible:opacity-0">
                        {(hit.averageScore / 10).toFixed(1)}
                      </span>
                    ) : null}
                    <div className="anime-catalog-cover-overlay pointer-events-none absolute inset-0 z-[1]">
                      <AnimeMediaHoverOverlay media={hit} />
                    </div>
                  </div>
                  <div className="min-w-0 px-0.5">
                    <p className="line-clamp-2 text-sm font-medium leading-snug transition-colors group-hover:text-[#065fd4] dark:group-hover:text-[#3ea6ff]">
                      {hit.title}
                    </p>
                    <p className="mt-0.5 truncate text-[12px] text-muted-foreground">
                      {[
                        hit.format ? formatLabel(hit.format) : null,
                        hit.seasonYear,
                        hit.episodes != null
                          ? t("episode", { n: hit.episodes })
                          : null,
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
                    {t("loadingMore")}
                  </>
                ) : (
                  t("loadMore")
                )}
              </Button>
            </div>
          ) : null}
        </>
      ) : (
        <div className="rounded-xl bg-secondary/40 px-4 py-10 text-center">
          <p className="text-sm text-muted-foreground">{t("noMatch")}</p>
        </div>
      )}
    </section>
  );
}

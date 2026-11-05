"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { AnimeSearchResultsSkeleton } from "@/components/page-skeletons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

type SearchHit = { id: string; title: string };

export function AnimeSearch() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [hits, setHits] = useState<SearchHit[]>([]);

  async function onSearch(e: FormEvent) {
    e.preventDefault();
    const q = query.trim();
    if (q.length < 2) {
      toast.error("Type at least 2 characters");
      return;
    }
    setSearching(true);
    setHits([]);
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

  function openShow(hit: SearchHit) {
    const params = new URLSearchParams({ title: hit.title, mode: "dub" });
    router.push(
      `/videos/anime/${encodeURIComponent(hit.id)}/1?${params}`,
    );
  }

  return (
    <section className="flex flex-col gap-4">
      <Breadcrumbs
        items={[
          { label: "Videos", href: "/videos" },
          { label: "Anime" },
        ]}
      />

      <div>
        <h1 className="text-xl font-medium tracking-tight">Anime</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Search a show to open episode 1.
        </p>
      </div>

      <form
        onSubmit={onSearch}
        className="flex max-w-xl flex-col gap-2 sm:flex-row sm:items-center"
      >
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Anime title…"
            className="h-10 rounded-full border-0 bg-secondary pl-10"
            autoComplete="off"
            autoFocus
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

      {searching ? (
        <AnimeSearchResultsSkeleton />
      ) : hits.length > 0 ? (
        <ul className="flex max-w-xl flex-col gap-1">
          {hits.map((hit) => (
            <li key={hit.id}>
              <button
                type="button"
                onClick={() => openShow(hit)}
                className={cn(
                  "w-full rounded-xl px-3 py-2.5 text-left text-sm transition-colors",
                  "bg-secondary/60 hover:bg-secondary",
                )}
              >
                <span className="line-clamp-2 font-medium">{hit.title}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

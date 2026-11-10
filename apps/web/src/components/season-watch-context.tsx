"use client";

import { createContext, useContext } from "react";
import type { EpisodeWithCache } from "@/lib/anime/episodes";

export type SeasonWatchValue = {
  seasonId: string;
  title: string;
  episodes: EpisodeWithCache[];
};

const SeasonWatchContext = createContext<SeasonWatchValue | null>(null);

export function SeasonWatchProvider({
  value,
  children,
}: {
  value: SeasonWatchValue;
  children: React.ReactNode;
}) {
  return (
    <SeasonWatchContext.Provider value={value}>
      {children}
    </SeasonWatchContext.Provider>
  );
}

export function useSeasonWatch(): SeasonWatchValue | null {
  return useContext(SeasonWatchContext);
}

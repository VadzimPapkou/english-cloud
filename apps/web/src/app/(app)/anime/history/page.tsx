import type { Metadata } from "next";
import { AnimeWatchHistoryPage } from "@/components/anime-watch-history-page";

export const metadata: Metadata = { title: "Watch history" };

export default function AnimeHistoryPage() {
  return <AnimeWatchHistoryPage />;
}

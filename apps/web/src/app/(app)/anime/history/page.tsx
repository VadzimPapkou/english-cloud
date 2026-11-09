import { getTranslations } from "next-intl/server";
import { AnimeWatchHistoryPage } from "@/components/anime-watch-history-page";

export async function generateMetadata() {
  const t = await getTranslations("pages");
  return { title: t("history") };
}

export default function AnimeHistoryPage() {
  return <AnimeWatchHistoryPage />;
}

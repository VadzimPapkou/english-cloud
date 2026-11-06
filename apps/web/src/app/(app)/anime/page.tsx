import type { Metadata } from "next";
import { AnimeCatalog } from "@/components/anime-catalog";

export const metadata: Metadata = { title: "Anime" };

export default function AnimePage() {
  return <AnimeCatalog />;
}

import { getTranslations } from "next-intl/server";
import { AnimeCatalog } from "@/components/anime-catalog";

export async function generateMetadata() {
  const t = await getTranslations("pages");
  return { title: t("anime") };
}

export default function AnimePage() {
  return <AnimeCatalog />;
}

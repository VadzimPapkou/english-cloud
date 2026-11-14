import { getTranslations } from "next-intl/server";
import { GuidePage } from "@/components/guide-page";

export async function generateMetadata() {
  const t = await getTranslations("pages");
  return { title: t("guide") };
}

export default function GuideRoute() {
  return <GuidePage />;
}

import { getTranslations } from "next-intl/server";
import { AnkiConnectTab } from "@/components/anki-connect-tab";

export async function generateMetadata() {
  const t = await getTranslations("pages");
  return { title: t("anki") };
}

export default function AnkiPage() {
  return (
    <section className="flex flex-col gap-1">
      <AnkiConnectTab />
    </section>
  );
}

import type { Metadata } from "next";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { AnkiConnectTab } from "@/components/anki-connect-tab";

export const metadata: Metadata = { title: "Anki" };

export default function AnkiPage() {
  return (
    <section className="flex flex-col gap-1">
      <Breadcrumbs items={[{ label: "Anki" }]} />
      <AnkiConnectTab />
    </section>
  );
}

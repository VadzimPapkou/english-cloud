"use client";

import { Breadcrumbs } from "@/components/breadcrumbs";
import { AnkiSyncTab } from "@/components/anki-sync-tab";

export default function AnkiPage() {
  return (
    <section className="flex flex-col gap-1">
      <Breadcrumbs items={[{ label: "Anki sync" }]} />
      <AnkiSyncTab />
    </section>
  );
}

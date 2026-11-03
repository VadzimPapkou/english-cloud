import { Breadcrumbs } from "@/components/breadcrumbs";
import { AnkiSyncTab } from "@/components/anki-sync-tab";
import { getAnkiStatus } from "@/lib/anki/status";

export default async function AnkiPage() {
  const status = await getAnkiStatus();

  return (
    <section className="flex flex-col gap-1">
      <Breadcrumbs items={[{ label: "Anki sync" }]} />
      <AnkiSyncTab initialStatus={status} />
    </section>
  );
}

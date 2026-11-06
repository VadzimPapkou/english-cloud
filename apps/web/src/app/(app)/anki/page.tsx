import { Breadcrumbs } from "@/components/breadcrumbs";
import { AnkiConnectTab } from "@/components/anki-connect-tab";

export default function AnkiPage() {
  return (
    <section className="flex flex-col gap-1">
      <Breadcrumbs items={[{ label: "Anki" }]} />
      <AnkiConnectTab />
    </section>
  );
}

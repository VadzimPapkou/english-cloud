import type { Metadata } from "next";
import { AnkiConnectTab } from "@/components/anki-connect-tab";

export const metadata: Metadata = { title: "Anki" };

export default function AnkiPage() {
  return (
    <section className="flex flex-col gap-1">
      <AnkiConnectTab />
    </section>
  );
}

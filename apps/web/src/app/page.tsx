import { Suspense } from "react";
import { AppShell } from "@/components/app-shell";

export default function HomePage() {
  return (
    <Suspense fallback={<main className="p-6 text-muted-foreground">Loading…</main>}>
      <AppShell />
    </Suspense>
  );
}

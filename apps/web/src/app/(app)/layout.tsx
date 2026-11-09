import { redirect } from "next/navigation";
import { AnkiBridgeShell } from "@/components/anki-bridge-shell";
import { AppShell } from "@/components/app-shell";
import { SyncUiLocale } from "@/components/sync-ui-locale";
import { requireUser } from "@/lib/auth";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requireUser();
  if (!user) redirect("/login");

  return (
    <AnkiBridgeShell>
      <SyncUiLocale locale={user.ui_locale} />
      <AppShell
        user={{
          id: user.id,
          username: user.username,
          base_level: user.base_level,
        }}
      >
        {children}
      </AppShell>
    </AnkiBridgeShell>
  );
}

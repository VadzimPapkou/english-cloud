import type { Metadata } from "next";
import { AppSettings } from "@/components/app-settings";
import { requireUser } from "@/lib/auth";
import type { CefrLevel } from "@/lib/cefr";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const user = await requireUser();
  if (!user) return null;

  return (
    <section className="mx-auto flex w-full max-w-2xl flex-col gap-1">
      <h1 className="text-lg font-semibold tracking-tight">Settings</h1>
      <p className="text-sm text-muted-foreground">
        Language level and FreeDictionary lookup preferences.
      </p>
      <AppSettings
        baseLevel={user.base_level as CefrLevel}
        fdIgnoredTags={user.fd_ignored_tags}
      />
    </section>
  );
}

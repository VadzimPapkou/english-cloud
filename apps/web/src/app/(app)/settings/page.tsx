import { getTranslations } from "next-intl/server";
import { AppSettings } from "@/components/app-settings";
import { requireUser } from "@/lib/auth";
import type { CefrLevel } from "@/lib/cefr";

export async function generateMetadata() {
  const t = await getTranslations("pages");
  return { title: t("settings") };
}

export default async function SettingsPage() {
  const user = await requireUser();
  if (!user) return null;
  const t = await getTranslations("settings");

  return (
    <section className="mx-auto flex w-full max-w-2xl flex-col gap-1">
      <h1 className="text-lg font-semibold tracking-tight">{t("title")}</h1>
      <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
      <AppSettings
        baseLevel={user.base_level as CefrLevel}
        fdIgnoredTags={user.fd_ignored_tags}
        uiLocale={user.ui_locale}
      />
    </section>
  );
}

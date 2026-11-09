"use client";

import { useTranslations } from "next-intl";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { ContinueWatching } from "@/components/continue-watching";

export function AnimeWatchHistoryPage() {
  const t = useTranslations("anime");
  const tNav = useTranslations("nav");

  return (
    <section className="flex flex-col gap-5">
      <Breadcrumbs
        items={[
          { label: tNav("anime"), href: "/anime" },
          { label: t("watchHistory") },
        ]}
      />
      <div>
        <h1 className="text-xl font-medium tracking-tight">
          {t("watchHistory")}
        </h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {t("continueWatching")}
        </p>
      </div>
      <ContinueWatching />
    </section>
  );
}

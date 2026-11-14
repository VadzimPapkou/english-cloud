"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { CircleHelp, Settings } from "lucide-react";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { cn } from "@/lib/utils";

type Me = { id: number; username: string; base_level: string };

const NAV: {
  href: string;
  labelKey: "anime" | "anki";
  match: (path: string) => boolean;
}[] = [
  {
    href: "/anime",
    labelKey: "anime",
    match: (path) => path === "/anime" || path.startsWith("/anime/"),
  },
  {
    href: "/anki",
    labelKey: "anki",
    match: (path) => path === "/anki" || path.startsWith("/anki/"),
  },
];

export function AppShell({
  user,
  children,
}: {
  user: Me;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const t = useTranslations("nav");
  const tMeta = useTranslations("meta");
  const initial = user.username.slice(0, 1).toUpperCase();
  const profileActive =
    pathname === "/profile" || pathname.startsWith("/profile/");
  const settingsActive =
    pathname === "/settings" || pathname.startsWith("/settings/");
  const guideActive = pathname === "/guide" || pathname.startsWith("/guide/");

  return (
    <div className="flex min-h-full w-full flex-col">
      <header className="fixed inset-x-0 top-0 z-40 grid h-14 grid-cols-[1fr_auto_1fr] items-center gap-2 border-b border-border/50 bg-[color-mix(in_oklab,var(--background)_55%,transparent)] px-3 backdrop-blur-[20px] backdrop-saturate-150 sm:px-6">
        <div className="flex min-w-0 items-center gap-2.5 justify-self-start">
          <Link
            href="/anime"
            className="truncate text-base font-semibold tracking-tight text-foreground sm:text-lg"
          >
            {tMeta("appName")}
          </Link>
        </div>

        <nav aria-label={t("primary")}>
          <SegmentedControl role="tablist" className="justify-center">
            {NAV.map(({ href, labelKey, match }) => {
              const active = match(pathname);
              return (
                <Link
                  key={href}
                  href={href}
                  role="tab"
                  aria-selected={active}
                  data-slot="segmented-control-item"
                  data-selected={active ? "" : undefined}
                  className={cn(
                    "inline-flex h-full min-w-0 flex-1 items-center justify-center rounded-md px-4 text-sm font-medium transition-colors",
                    "outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                    active
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t(labelKey)}
                </Link>
              );
            })}
          </SegmentedControl>
        </nav>

        <div className="flex items-center gap-1 justify-self-end">
          <Link
            href="/guide"
            className={cn(
              "inline-flex size-9 shrink-0 items-center justify-center rounded-full outline-none transition-colors",
              "text-muted-foreground hover:bg-secondary hover:text-foreground",
              "focus-visible:ring-3 focus-visible:ring-ring/50",
              guideActive && "bg-secondary text-foreground",
            )}
            title={t("guide")}
            aria-label={t("guide")}
            aria-current={guideActive ? "page" : undefined}
          >
            <CircleHelp className="size-4" aria-hidden />
          </Link>
          <Link
            href="/profile"
            className={cn(
              "flex h-10 shrink-0 items-center gap-2 rounded-full py-1 pl-3 pr-1 outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
              profileActive && "bg-secondary",
            )}
            title={t("profile")}
            aria-label={t("profileAria", { username: user.username })}
            aria-current={profileActive ? "page" : undefined}
          >
            <span className="hidden whitespace-nowrap text-sm font-medium text-foreground sm:inline">
              {user.username}
            </span>
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-[#065fd4] text-xs font-medium text-white">
              {initial}
            </span>
          </Link>
          <Link
            href="/settings"
            className={cn(
              "inline-flex size-9 shrink-0 items-center justify-center rounded-full outline-none transition-colors",
              "text-muted-foreground hover:bg-secondary hover:text-foreground",
              "focus-visible:ring-3 focus-visible:ring-ring/50",
              settingsActive && "bg-secondary text-foreground",
            )}
            title={t("settings")}
            aria-label={t("settings")}
            aria-current={settingsActive ? "page" : undefined}
          >
            <Settings className="size-4" aria-hidden />
          </Link>
        </div>
      </header>

      <main className="min-w-0 flex-1 overflow-x-hidden pb-6 pt-14">
        <div className="mx-auto w-full max-w-[var(--yt-watch-max)] px-3 pt-3 sm:px-6 sm:pt-4">
          {children}
        </div>
      </main>
    </div>
  );
}

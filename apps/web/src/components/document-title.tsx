"use client";

import { useLayoutEffect } from "react";
import { usePathname } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";

type PageKey =
  | "login"
  | "anki"
  | "upload"
  | "anime"
  | "guide"
  | "history"
  | "profile"
  | "settings"
  | "admin";

function pageKeyForPath(pathname: string): PageKey | null {
  if (pathname === "/login" || pathname.startsWith("/login/")) return "login";
  if (pathname === "/anki" || pathname.startsWith("/anki/")) return "anki";
  if (pathname === "/upload" || pathname.startsWith("/upload/")) return "upload";
  if (pathname === "/guide" || pathname.startsWith("/guide/")) return "guide";
  if (
    pathname === "/anime/history" ||
    pathname.startsWith("/anime/history/")
  ) {
    return "history";
  }
  if (pathname === "/anime" || pathname.startsWith("/anime/")) return "anime";
  if (pathname === "/profile" || pathname.startsWith("/profile/")) {
    return "profile";
  }
  if (pathname === "/settings" || pathname.startsWith("/settings/")) {
    return "settings";
  }
  if (pathname === "/admin" || pathname.startsWith("/admin/")) return "admin";
  return null;
}

/**
 * Next App Router can briefly clear <title> on soft navigations (esp. with
 * loading.tsx + a dynamic layout). The tab then falls back to the path
 * ("/anki"). Re-apply the route title as soon as the pathname commits.
 *
 * Depends on `locale` so switching UI language updates the tab title even
 * when the path stays the same (e.g. settings → refresh).
 */
export function DocumentTitle() {
  const pathname = usePathname();
  const locale = useLocale();
  const tPages = useTranslations("pages");
  const tMeta = useTranslations("meta");
  const app = tMeta("appName");

  useLayoutEffect(() => {
    const key = pageKeyForPath(pathname);
    document.title = key ? `${tPages(key)} · ${app}` : app;
  }, [pathname, locale, tPages, app]);

  return null;
}

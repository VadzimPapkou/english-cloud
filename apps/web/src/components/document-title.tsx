"use client";

import { useLayoutEffect } from "react";
import { usePathname } from "next/navigation";

const APP_TITLE = "English Cloud";

function titleForPath(pathname: string): string {
  if (pathname === "/login" || pathname.startsWith("/login/")) {
    return `Login · ${APP_TITLE}`;
  }
  if (pathname === "/anki" || pathname.startsWith("/anki/")) {
    return `Anki · ${APP_TITLE}`;
  }
  if (pathname === "/upload" || pathname.startsWith("/upload/")) {
    return `Upload · ${APP_TITLE}`;
  }
  if (pathname === "/anime" || pathname.startsWith("/anime/")) {
    return `Anime · ${APP_TITLE}`;
  }
  if (pathname === "/profile" || pathname.startsWith("/profile/")) {
    return `Profile · ${APP_TITLE}`;
  }
  if (pathname === "/settings" || pathname.startsWith("/settings/")) {
    return `Settings · ${APP_TITLE}`;
  }
  return APP_TITLE;
}

/**
 * Next App Router can briefly clear <title> on soft navigations (esp. with
 * loading.tsx + a dynamic layout). The tab then falls back to the path
 * ("/anki"). Re-apply the route title as soon as the pathname commits.
 */
export function DocumentTitle() {
  const pathname = usePathname();

  useLayoutEffect(() => {
    document.title = titleForPath(pathname);
  }, [pathname]);

  return null;
}

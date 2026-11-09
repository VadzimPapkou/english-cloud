import type { AppLocale } from "@/i18n/config";
import { UI_LOCALE_COOKIE } from "@/i18n/config";

const ONE_YEAR_SEC = 60 * 60 * 24 * 365;

/** Cookie attributes for NextResponse / document.cookie. */
export function uiLocaleCookieAttributes(locale: AppLocale): {
  name: string;
  value: string;
  options: {
    path: string;
    maxAge: number;
    sameSite: "lax";
    secure: boolean;
  };
} {
  return {
    name: UI_LOCALE_COOKIE,
    value: locale,
    options: {
      path: "/",
      maxAge: ONE_YEAR_SEC,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
    },
  };
}

/** Client-side cookie write (settings switch). */
export function writeUiLocaleCookie(locale: AppLocale) {
  if (typeof document === "undefined") return;
  const { name, value, options } = uiLocaleCookieAttributes(locale);
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    `path=${options.path}`,
    `max-age=${options.maxAge}`,
    `samesite=${options.sameSite}`,
  ];
  if (options.secure) parts.push("secure");
  document.cookie = parts.join("; ");
}

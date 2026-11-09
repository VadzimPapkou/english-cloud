export const locales = ["en", "ru"] as const;

export type AppLocale = (typeof locales)[number];

export const defaultLocale: AppLocale = "en";

export const UI_LOCALE_COOKIE = "ec_ui_locale";

export function isAppLocale(value: unknown): value is AppLocale {
  return value === "en" || value === "ru";
}

export function normalizeAppLocale(value: unknown): AppLocale {
  return isAppLocale(value) ? value : defaultLocale;
}

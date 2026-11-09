"use client";

import { useEffect } from "react";
import type { AppLocale } from "@/i18n/config";
import { writeUiLocaleCookie } from "@/lib/ui-locale-cookie";

/** Keep NEXT request cookie aligned with the account preference. */
export function SyncUiLocale({ locale }: { locale: AppLocale }) {
  useEffect(() => {
    writeUiLocaleCookie(locale);
  }, [locale]);
  return null;
}

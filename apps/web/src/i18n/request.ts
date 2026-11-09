import { cookies } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import {
  defaultLocale,
  isAppLocale,
  UI_LOCALE_COOKIE,
  type AppLocale,
} from "./config";

async function loadMessages(locale: AppLocale) {
  switch (locale) {
    case "ru":
      return (await import("../messages/ru.json")).default;
    case "en":
    default:
      return (await import("../messages/en.json")).default;
  }
}

async function localeFromSession(): Promise<AppLocale | null> {
  try {
    const { getSession } = await import("@/lib/session");
    const session = await getSession();
    if (!session.userId) return null;
    const { getUser } = await import("@/lib/db/users");
    const user = await getUser(session.userId);
    return user?.ui_locale ?? null;
  } catch {
    return null;
  }
}

export default getRequestConfig(async () => {
  const fromAccount = await localeFromSession();
  if (fromAccount) {
    return {
      locale: fromAccount,
      messages: await loadMessages(fromAccount),
    };
  }

  const store = await cookies();
  const raw = store.get(UI_LOCALE_COOKIE)?.value;
  const locale = isAppLocale(raw) ? raw : defaultLocale;

  return {
    locale,
    messages: await loadMessages(locale),
  };
});

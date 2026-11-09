import type { Metadata } from "next";
import { Google_Sans } from "next/font/google";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages, getTranslations } from "next-intl/server";
import { DocumentScrollVisibility } from "@/components/document-scroll-visibility";
import { DocumentTitle } from "@/components/document-title";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

const sans = Google_Sans({
  variable: "--font-google-sans",
  subsets: ["latin", "cyrillic"],
  weight: ["400", "500", "700"],
  adjustFontFallback: false,
});

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("meta");
  return {
    title: {
      default: t("appName"),
      template: `%s · ${t("appName")}`,
    },
    description: t("description"),
  };
}

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const locale = await getLocale();
  const messages = await getMessages();

  return (
    <html lang={locale} className={`${sans.variable} h-full`}>
      <body className="flex min-h-full flex-col font-sans antialiased">
        <NextIntlClientProvider locale={locale} messages={messages}>
          <DocumentScrollVisibility />
          <DocumentTitle />
          {children}
          <Toaster />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}

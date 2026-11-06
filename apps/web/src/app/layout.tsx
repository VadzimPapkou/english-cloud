import type { Metadata } from "next";
import { Google_Sans } from "next/font/google";
import { DocumentTitle } from "@/components/document-title";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

const sans = Google_Sans({
  variable: "--font-google-sans",
  subsets: ["latin", "cyrillic"],
  weight: ["400", "500", "700"],
  adjustFontFallback: false,
});

export const metadata: Metadata = {
  title: {
    default: "English Cloud",
    template: "%s · English Cloud",
  },
  description: "Cloud vocab + video + AnkiConnect MVP",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${sans.variable} h-full`}>
      <body className="flex min-h-full flex-col font-sans antialiased">
        <DocumentTitle />
        {children}
        <Toaster />
      </body>
    </html>
  );
}

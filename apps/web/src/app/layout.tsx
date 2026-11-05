import type { Metadata } from "next";
import { Google_Sans } from "next/font/google";
import { ColorSchemeSync } from "@/components/color-scheme";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

const sans = Google_Sans({
  variable: "--font-google-sans",
  subsets: ["latin", "cyrillic"],
  weight: ["400", "500", "700"],
  adjustFontFallback: false,
});

export const metadata: Metadata = {
  title: "English Cloud",
  description: "Cloud vocab + video + Anki sync MVP",
};

const themeBoot = `(function(){try{if(window.matchMedia('(prefers-color-scheme: dark)').matches)document.documentElement.classList.add('dark')}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${sans.variable} h-full`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBoot }} />
      </head>
      <body className="flex min-h-full flex-col font-sans antialiased">
        <ColorSchemeSync />
        {children}
        <Toaster />
      </body>
    </html>
  );
}

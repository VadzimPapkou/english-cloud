"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cefrLevelColor } from "@/lib/cefr";
import { cn } from "@/lib/utils";

type Me = { id: number; username: string; base_level: string };

const NAV: { href: string; label: string; match: (path: string) => boolean }[] =
  [
    {
      href: "/videos",
      label: "Videos",
      match: (path) => path === "/videos" || path.startsWith("/videos/"),
    },
    {
      href: "/anki",
      label: "Anki sync",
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
  const router = useRouter();
  const pathname = usePathname();

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
    router.refresh();
  }

  const initial = user.username.slice(0, 1).toUpperCase();

  return (
    <div className="flex min-h-full w-full flex-col">
      <header className="fixed inset-x-0 top-0 z-40 grid h-14 grid-cols-[1fr_auto_1fr] items-center gap-2 border-b border-border/50 bg-[color-mix(in_oklab,var(--background)_55%,transparent)] px-3 backdrop-blur-[20px] backdrop-saturate-150 sm:px-6">
        <div className="flex min-w-0 items-center gap-2.5 justify-self-start">
          <Link
            href="/videos"
            className="truncate text-base font-semibold tracking-tight text-foreground sm:text-lg"
          >
            English Cloud
          </Link>
          <span
            className="flex size-7 shrink-0 items-center justify-center rounded-full bg-[#065fd4] text-xs font-medium text-white"
            title={user.username}
            aria-label={user.username}
          >
            {initial}
          </span>
          <div className="hidden min-w-0 text-xs leading-tight text-muted-foreground sm:block">
            <div className="truncate font-medium text-foreground">
              {user.username}
            </div>
            <div className="mt-0.5 flex items-center gap-1">
              <span>Level</span>
              <span
                className={
                  cefrLevelColor(user.base_level)?.badge ?? "cefr-badge"
                }
              >
                {user.base_level}
              </span>
            </div>
          </div>
        </div>

        <nav className="flex items-center justify-center gap-1 rounded-full bg-secondary p-1">
          {NAV.map(({ href, label, match }) => {
            const active = match(pathname);
            return (
              <Link
                key={href}
                href={href}
                className={cn(
                  "rounded-full px-4 py-1.5 text-sm transition-colors",
                  active
                    ? "bg-background font-medium text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </Link>
            );
          })}
        </nav>

        <div className="justify-self-end">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-10 rounded-full"
            aria-label="Log out"
            onClick={logout}
            title="Log out"
          >
            <LogOut className="size-5" />
          </Button>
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

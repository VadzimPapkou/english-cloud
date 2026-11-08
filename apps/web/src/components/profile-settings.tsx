"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { LogOut, Settings, Shield } from "lucide-react";
import { toast } from "sonner";
import { ProfileWordsTable } from "@/components/profile-words-table";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { cefrLevelColor, type CefrLevel } from "@/lib/cefr";
import { cn } from "@/lib/utils";

type Me = {
  id: number;
  username: string;
  base_level: CefrLevel;
  permissions?: string[];
};

export function ProfileSettings({
  user,
  canAccessAdmin = false,
}: {
  user: Me;
  canAccessAdmin?: boolean;
}) {
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);

  async function logout() {
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
      router.replace("/login");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
      setLoggingOut(false);
    }
  }

  const initial = user.username.slice(0, 1).toUpperCase();

  return (
    <div className="mt-4 flex flex-col gap-6">
      <div className="flex items-center gap-3 rounded-xl bg-secondary/60 p-5">
        <span
          className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#065fd4] text-lg font-medium text-white"
          aria-hidden
        >
          {initial}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg font-medium tracking-tight">
            {user.username}
          </p>
          <p className="mt-0.5 flex items-center gap-1.5 text-sm text-muted-foreground">
            <span>Current level</span>
            <span
              className={cefrLevelColor(user.base_level)?.badge ?? "cefr-badge"}
            >
              {user.base_level}
            </span>
          </p>
        </div>
        <Link
          href="/settings"
          className={cn(
            "inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-full border border-border bg-background px-2.5 text-sm font-medium transition-colors",
            "hover:bg-muted hover:text-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
          )}
        >
          <Settings className="size-4" />
          Settings
        </Link>
      </div>

      <ProfileWordsTable />

      {canAccessAdmin ? (
        <div className="flex flex-col gap-3 rounded-xl bg-secondary/60 p-5">
          <div className="flex flex-col gap-1">
            <Label>Admin</Label>
            <p className="text-sm text-muted-foreground">
              Operator tools: vocabulary seed and related actions.
            </p>
          </div>
          <Link
            href="/admin"
            className={cn(
              "inline-flex h-8 w-fit items-center justify-center gap-1.5 rounded-full border border-border bg-background px-2.5 text-sm font-medium transition-colors",
              "hover:bg-muted hover:text-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
            )}
          >
            <Shield className="size-4" />
            Open admin
          </Link>
        </div>
      ) : null}

      <div className="flex flex-col gap-3 rounded-xl bg-secondary/60 p-5">
        <div className="flex flex-col gap-1">
          <Label>Account</Label>
          <p className="text-sm text-muted-foreground">
            Sign out on this device. You can sign back in anytime.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          className="w-fit rounded-full"
          disabled={loggingOut}
          onClick={() => void logout()}
        >
          <LogOut className="size-4" />
          {loggingOut ? "Signing out…" : "Sign out"}
        </Button>
      </div>
    </div>
  );
}

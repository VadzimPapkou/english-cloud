import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AdminPanel } from "@/components/admin-panel";
import { requireUserWithPermissions } from "@/lib/auth";
import { Permission } from "@/lib/permissions";

export const metadata: Metadata = { title: "Admin" };

export default async function AdminPage() {
  const user = await requireUserWithPermissions();
  if (!user) redirect("/login");
  if (!user.permissions.includes(Permission.AdminAccess)) {
    redirect("/profile");
  }

  const canSeed = user.permissions.includes(Permission.WordsSeed);

  return (
    <section className="mx-auto flex w-full max-w-2xl flex-col gap-1">
      <div className="flex items-baseline justify-between gap-3">
        <h1 className="text-xl font-semibold tracking-tight">Admin</h1>
        <Link
          href="/profile"
          className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          Back to profile
        </Link>
      </div>
      <p className="text-sm text-muted-foreground">
        Tools for operators. Access is granted via permissions.
      </p>
      <AdminPanel canSeed={canSeed} />
    </section>
  );
}

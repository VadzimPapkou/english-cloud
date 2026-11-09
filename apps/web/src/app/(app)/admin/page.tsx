import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AdminPanel } from "@/components/admin-panel";
import { requireUserWithPermissions } from "@/lib/auth";
import { Permission } from "@/lib/permissions";

export async function generateMetadata() {
  const t = await getTranslations("pages");
  return { title: t("admin") };
}

export default async function AdminPage() {
  const user = await requireUserWithPermissions();
  if (!user) redirect("/login");
  if (!user.permissions.includes(Permission.AdminAccess)) {
    redirect("/profile");
  }

  const canSeed = user.permissions.includes(Permission.WordsSeed);
  const t = await getTranslations("admin");
  const tCommon = await getTranslations("common");

  return (
    <section className="mx-auto flex w-full max-w-2xl flex-col gap-1">
      <div className="flex items-baseline justify-between gap-3">
        <h1 className="text-xl font-semibold tracking-tight">{t("title")}</h1>
        <Link
          href="/profile"
          className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          {tCommon("back")}
        </Link>
      </div>
      <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
      <AdminPanel canSeed={canSeed} />
    </section>
  );
}

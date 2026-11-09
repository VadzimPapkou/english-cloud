import { getTranslations } from "next-intl/server";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { AnimeCatalogGridSkeleton } from "@/components/page-skeletons";
import { Skeleton } from "@/components/ui/skeleton";

export default async function Loading() {
  const t = await getTranslations("anime");
  const tNav = await getTranslations("nav");
  const tCommon = await getTranslations("common");

  return (
    <section
      className="flex flex-col gap-5"
      aria-busy
      aria-label={tCommon("loading")}
    >
      <Breadcrumbs
        items={[
          { label: tNav("anime"), href: "/anime" },
          { label: t("watchHistory") },
        ]}
      />
      <div className="space-y-2">
        <Skeleton className="h-6 w-36" />
        <Skeleton className="h-3.5 w-48" />
      </div>
      <AnimeCatalogGridSkeleton count={18} />
    </section>
  );
}

import { Breadcrumbs } from "@/components/breadcrumbs";
import { AnimeCatalogGridSkeleton } from "@/components/page-skeletons";
import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <section className="flex flex-col gap-5" aria-busy aria-label="Loading">
      <Breadcrumbs
        items={[
          { label: "Anime", href: "/anime" },
          { label: "Watch history" },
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

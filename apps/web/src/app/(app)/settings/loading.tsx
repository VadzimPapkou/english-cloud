import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <section className="mx-auto flex w-full max-w-2xl flex-col gap-6 pt-1">
      <div className="space-y-2">
        <Skeleton className="h-6 w-28" />
        <Skeleton className="h-3.5 w-72 max-w-full" />
      </div>
      <div className="flex flex-col gap-3 rounded-xl bg-secondary/60 p-5">
        <Skeleton className="h-4 w-40" />
        <Skeleton className="h-3.5 w-full max-w-md" />
        <div className="grid grid-cols-3 gap-1 sm:grid-cols-6">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-10 rounded-lg" />
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-3 rounded-xl bg-secondary/60 p-5">
        <Skeleton className="h-4 w-52" />
        <Skeleton className="h-3.5 w-full max-w-lg" />
        <div className="flex flex-wrap gap-2">
          {Array.from({ length: 12 }, (_, i) => (
            <Skeleton key={i} className="h-8 w-20 rounded-full" />
          ))}
        </div>
      </div>
    </section>
  );
}

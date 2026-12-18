import { Skeleton } from "@/components/ui/skeleton";
import { RouteLoadingSignal } from "@/components/feedback/RouteLoadingSignal";

/**
 * Products listing loading placeholder: filter column + product card grid,
 * shaped like the real page so content does not jump when it arrives.
 */
export function ProductsGridSkeleton() {
  return (
    <div className="container mx-auto px-4 py-8" aria-busy="true" aria-live="polite">
      <RouteLoadingSignal />
      <span className="sr-only">Loading products…</span>
      <div className="flex flex-col gap-8 md:flex-row">
        <aside className="hidden w-72 shrink-0 space-y-6 pl-6 pr-2 md:block">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="space-y-3">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-3 w-40" />
              <Skeleton className="h-3 w-32" />
              <Skeleton className="h-3 w-36" />
            </div>
          ))}
        </aside>
        <div className="min-w-0 flex-1 space-y-6">
          <div className="flex items-center justify-between">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-9 w-40" />
          </div>
          {/* Same columns, gaps and 4:5 image box as ProductGrid / ProductCard. */}
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:gap-6 lg:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="flex flex-col gap-1.5">
                <Skeleton className="aspect-[4/5] w-full rounded-xl" />
                <Skeleton className="h-2.5 w-1/3" />
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-5 w-1/4" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

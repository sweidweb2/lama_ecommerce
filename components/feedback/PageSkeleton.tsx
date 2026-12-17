import { Skeleton } from "@/components/ui/skeleton";
import { RouteLoadingSignal } from "@/components/feedback/RouteLoadingSignal";

/**
 * Light, generic storefront loading placeholder (root loading.tsx).
 * Keeps the navbar and footer in place and the top progress bar running,
 * instead of swapping the page for a full-screen spinner.
 */
export function PageSkeleton() {
  return (
    <div
      className="container mx-auto w-full flex-1 px-4 py-8 sm:px-6 lg:px-8"
      aria-busy="true"
      aria-live="polite"
    >
      <RouteLoadingSignal />
      <span className="sr-only">Loading…</span>
      <div className="space-y-6">
        <Skeleton className="h-8 w-1/3 max-w-xs" />
        <Skeleton className="h-4 w-2/3 max-w-xl" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-40 w-full rounded-xl" />
          ))}
        </div>
      </div>
    </div>
  );
}

"use client"

import dynamic from "next/dynamic"
import { Skeleton } from "@/components/ui/skeleton"

/**
 * Charts pull in recharts (~100 KB gzip). Load them after the page shell so
 * the stats cards and date controls paint first. recharts measures its
 * container in the browser, so there is nothing useful to render on the server.
 */
export const AnalyticsCharts = dynamic(
  () => import("./AnalyticsCharts").then((mod) => mod.AnalyticsCharts),
  {
    ssr: false,
    loading: () => (
      <div className="grid gap-6 grid-cols-1 lg:grid-cols-2" aria-hidden="true">
        <Skeleton className="h-[350px] w-full rounded-xl" />
        <Skeleton className="h-[350px] w-full rounded-xl" />
        <Skeleton className="h-[350px] w-full rounded-xl" />
        <Skeleton className="h-[350px] w-full rounded-xl" />
      </div>
    ),
  },
)

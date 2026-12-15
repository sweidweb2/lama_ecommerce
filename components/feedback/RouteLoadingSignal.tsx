"use client";

import { useEffect } from "react";
import { beginRouteLoading } from "@/lib/navigation/route-loading-store";

/**
 * Render inside a loading.tsx. While the skeleton is on screen the top
 * navigation loader keeps running; it completes when the page replaces it.
 */
export function RouteLoadingSignal() {
  useEffect(() => beginRouteLoading(), []);
  return null;
}

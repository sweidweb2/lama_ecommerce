"use client";

import dynamic from "next/dynamic";

/** Props used in this app (react-color ships no types here). */
type ChromePickerProps = {
  color: string;
  disableAlpha?: boolean;
  onChange?: (color: { hex: string }) => void;
  onChangeComplete?: (color: { hex: string }) => void;
};

/**
 * `react-color`'s ChromePicker (~55 KB gzip), loaded only when a picker is
 * actually opened instead of with every admin product page.
 */
export const ChromePicker = dynamic<ChromePickerProps>(
  () => import("react-color").then((mod) => mod.ChromePicker),
  {
    ssr: false,
    loading: () => (
      <div
        className="h-[242px] w-[225px] animate-pulse rounded-sm bg-muted"
        aria-hidden="true"
      />
    ),
  },
);

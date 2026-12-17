import { getColorDisplayName } from "@/lib/colors/color-match";

/**
 * Human-readable variant label: "Original · Red / M / Leather".
 * Any part may be missing; returns "" when nothing is set.
 */
export function formatVariantLabel(parts: {
  edition?: string | null;
  color?: string | null;
  size?: string | null;
  material?: string | null;
}): string {
  const attrs = [parts.color, parts.size, parts.material]
    .map((value) => (typeof value === "string" ? value.trim() : ""))
    .filter(Boolean)
    .join(" / ");
  const edition = parts.edition?.trim() ?? "";
  if (edition && attrs) return `${edition} · ${attrs}`;
  return edition || attrs;
}

/** Color as shoppers read it: a dictionary name for HEX values ("#EF4444" -> "Red"). */
export function displayColorName(color: string | null | undefined): string | null {
  const trimmed = typeof color === "string" ? color.trim() : "";
  return trimmed ? getColorDisplayName(trimmed) : null;
}

/**
 * Shopper-facing variant label: like formatVariantLabel, but the color is
 * shown by name, e.g. "Original · Red / M / Cotton".
 */
export function formatVariantDisplayLabel(parts: {
  edition?: string | null;
  color?: string | null;
  size?: string | null;
  material?: string | null;
}): string {
  return formatVariantLabel({ ...parts, color: displayColorName(parts.color) });
}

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

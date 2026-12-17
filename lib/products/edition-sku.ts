/**
 * Short SKU code for an edition name: "Copy A" -> "COPY-A", "Original" -> "ORIGINAL".
 * Falls back to "ED" when the name has no letters or digits.
 */
export function editionSkuCode(editionName: string): string {
  const code = editionName
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 20)
    .replace(/-+$/g, "");
  return code || "ED";
}

/**
 * SKU for a variant created for several editions at once: each copy gets the
 * edition code as a suffix so SKUs stay unique. A single edition keeps the
 * SKU exactly as typed. Max length matches the variant validator (255).
 */
export function skuForEdition(
  baseSku: string | null | undefined,
  editionName: string,
  editionCount: number,
): string | null {
  const sku = baseSku?.trim() ?? "";
  if (!sku) return null;
  if (editionCount <= 1) return sku;
  const suffix = `-${editionSkuCode(editionName)}`;
  return `${sku.slice(0, 255 - suffix.length)}${suffix}`;
}

import { editionSkuCodes } from "@/lib/products/edition-sku";
import { MAIN_EDITION_KEY } from "@/lib/products/main-edition";

/**
 * SKU to suggest when a variant moves to another choice (main product or
 * edition), following the suffix rule used when variants are created for
 * several choices at once:
 *
 *   "TS-RED-COPY-A" (Copy A) -> Original (main): "TS-RED"
 *   "TS-RED"        (main)   -> Copy A:          "TS-RED-COPY-A"
 *   "TS-RED-COPY-A" (Copy A) -> Copy B:          "TS-RED-COPY-B"
 *
 * Returns null when there is nothing to suggest (no SKU, same choice, or the
 * suggestion equals the current SKU). Max length matches the validator (255).
 */
export function suggestSkuForMove(
  sku: string | null | undefined,
  fromKey: string,
  toKey: string,
  editions: ReadonlyArray<{ id: string; name: string }>,
): string | null {
  const current = sku?.trim() ?? "";
  if (!current || fromKey === toKey) return null;

  const codes = editionSkuCodes(editions);
  const fromCode = fromKey === MAIN_EDITION_KEY ? null : codes.get(fromKey) ?? null;
  const toCode = toKey === MAIN_EDITION_KEY ? null : codes.get(toKey) ?? null;

  let base = current;
  if (fromCode) {
    const suffix = `-${fromCode}`;
    if (current.toUpperCase().endsWith(suffix) && current.length > suffix.length) {
      base = current.slice(0, -suffix.length);
    } else if (!toCode) {
      // Not our suffix and moving to the main product: nothing to strip.
      return null;
    }
  }

  const suggestion = toCode
    ? `${base.slice(0, 255 - toCode.length - 1)}-${toCode}`
    : base;
  return suggestion === current ? null : suggestion;
}

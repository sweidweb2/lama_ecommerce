import { editionSkuCodes } from "@/lib/products/edition-sku";

/**
 * SKU to suggest when a variant moves (or is copied) to another edition,
 * following the suffix rule used when variants are created for several
 * editions at once:
 *
 *   "TS-RED-COPY-A" (Copy A) -> Copy B:   "TS-RED-COPY-B"
 *   "TS-RED"        (Original) -> Copy A: "TS-RED-COPY-A"
 *
 * Returns null when there is nothing to suggest (no SKU, same edition, or the
 * suggestion equals the current SKU). Max length matches the validator (255).
 */
export function suggestSkuForMove(
  sku: string | null | undefined,
  fromEditionId: string | null,
  toEditionId: string,
  editions: ReadonlyArray<{ id: string; name: string }>,
): string | null {
  const current = sku?.trim() ?? "";
  if (!current || fromEditionId === toEditionId) return null;

  const codes = editionSkuCodes(editions);
  const fromCode = fromEditionId ? codes.get(fromEditionId) ?? null : null;
  const toCode = codes.get(toEditionId) ?? null;
  if (!toCode) return null;

  let base = current;
  if (fromCode) {
    const suffix = `-${fromCode}`;
    if (current.toUpperCase().endsWith(suffix) && current.length > suffix.length) {
      base = current.slice(0, -suffix.length);
    }
  }

  const suggestion = `${base.slice(0, 255 - toCode.length - 1)}-${toCode}`;
  return suggestion === current ? null : suggestion;
}

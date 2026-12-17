/**
 * Unit price of a variant, same rule as the `process_checkout` RPC and
 * `refresh_product_effective_prices`:
 *
 *   variant price_override -> edition price -> product base price
 *
 * Values may arrive as numeric strings from PostgREST (numeric columns).
 */
export type PriceInput = number | string | null | undefined;

function toPrice(value: PriceInput): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = typeof value === "number" ? value : parseFloat(String(value));
  return Number.isFinite(parsed) ? parsed : null;
}

export function resolveVariantUnitPrice(input: {
  priceOverride?: PriceInput;
  editionPrice?: PriceInput;
  basePrice: PriceInput;
}): number {
  return (
    toPrice(input.priceOverride) ??
    toPrice(input.editionPrice) ??
    toPrice(input.basePrice) ??
    0
  );
}

/** Edition price with fallback to the product base price. */
export function resolveEditionPrice(
  editionPrice: PriceInput,
  basePrice: PriceInput,
): number {
  return toPrice(editionPrice) ?? toPrice(basePrice) ?? 0;
}

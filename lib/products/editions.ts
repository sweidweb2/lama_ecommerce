/**
 * Editions are one option of a product (e.g. "Original" / "Copy A"), like
 * color or size: a name and an optional price. A product either has no
 * editions, or every one of its variants belongs to one edition.
 */

/**
 * Storefront editions and variants of a product page: every edition that is
 * not hidden, and the variants that can be bought (variants of hidden
 * editions are left out). An edition with no variants is still shown, with its
 * price, marked unavailable by the picker.
 */
export function buildStorefrontChoices<
  E extends { id: string; is_hidden?: boolean },
  V extends { edition_id?: string | null },
>(editions: E[], variants: V[]): { choices: E[]; variants: V[] } {
  const hiddenIds = new Set(
    editions.filter((edition) => edition.is_hidden).map((edition) => edition.id),
  );
  return {
    choices: editions.filter((edition) => !edition.is_hidden),
    variants:
      hiddenIds.size === 0
        ? variants
        : variants.filter(
            (variant) => !variant.edition_id || !hiddenIds.has(variant.edition_id),
          ),
  };
}

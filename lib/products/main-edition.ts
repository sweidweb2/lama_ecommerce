/**
 * The main product is a choice of its own beside its editions.
 * Variants with no edition (edition_id NULL) belong to it and are sold at the
 * product price. Forms and the storefront use MAIN_EDITION_KEY as its id.
 */
export const MAIN_EDITION_KEY = "main";

export const DEFAULT_MAIN_EDITION_LABEL = "Standard";

export const MAIN_EDITION_LABEL_MAX = 60;

export function isMainEditionKey(value: unknown): boolean {
  return value === MAIN_EDITION_KEY;
}

/** Name shown for the main choice ("Standard" when the product has none). */
export function mainEditionLabel(label?: string | null): string {
  const trimmed = label?.trim();
  return trimmed ? trimmed : DEFAULT_MAIN_EDITION_LABEL;
}

/** Edition key of a variant: its edition id, or MAIN_EDITION_KEY. */
export function variantEditionKey(variant: { edition_id?: string | null }): string {
  return variant.edition_id ?? MAIN_EDITION_KEY;
}

/**
 * Choice name to show for a variant in carts, wishlists and orders: its
 * edition name, or the main product name when the product has editions,
 * or null for products without editions.
 */
export function variantChoiceName(
  editionName: string | null | undefined,
  product: {
    main_edition_label?: string | null;
    editions?: ReadonlyArray<unknown> | null;
  } | null | undefined,
): string | null {
  if (editionName) return editionName;
  if (product?.editions && product.editions.length > 0) {
    return mainEditionLabel(product.main_edition_label);
  }
  return null;
}

/**
 * Storefront choices for a product page: the main product (when it has
 * variants) followed by every edition that is not hidden. An edition with no
 * variants is still shown, with its price, like a product with no variants:
 * the picker marks it unavailable and it cannot be bought. Hidden editions
 * and their variants are left out. Variants
 * of the main product get MAIN_EDITION_KEY as edition_id so the picker, prices
 * and gallery treat the main product like any other choice. When no edition is
 * left, the product is shown like one without editions (no picker).
 */
export function buildStorefrontChoices<
  E extends {
    id: string;
    product_id: string;
    name: string;
    description: string | null;
    price: number | null;
    sort_order: number;
    is_hidden?: boolean;
    created_at: string;
    updated_at: string;
  },
  V extends { edition_id?: string | null },
>(
  product: {
    id: string;
    price: number;
    main_edition_label?: string | null;
    created_at: string;
    updated_at: string;
  },
  editions: E[],
  variants: V[],
): { choices: E[]; variants: V[] } {
  const hiddenIds = new Set(
    editions.filter((edition) => edition.is_hidden).map((edition) => edition.id),
  );
  const buyableVariants =
    hiddenIds.size === 0
      ? variants
      : variants.filter(
          (variant) => !variant.edition_id || !hiddenIds.has(variant.edition_id),
        );
  const visibleEditions = editions.filter((edition) => !edition.is_hidden);

  if (visibleEditions.length === 0) {
    return { choices: [], variants: buyableVariants };
  }

  const hasMainVariants = buyableVariants.some((variant) => !variant.edition_id);
  const mainChoice = {
    id: MAIN_EDITION_KEY,
    product_id: product.id,
    name: mainEditionLabel(product.main_edition_label),
    description: null,
    price: product.price,
    sort_order: -1,
    is_hidden: false,
    created_at: product.created_at,
    updated_at: product.updated_at,
  } as E;

  return {
    choices: hasMainVariants ? [mainChoice, ...visibleEditions] : visibleEditions,
    variants: buyableVariants.map((variant) =>
      variant.edition_id ? variant : { ...variant, edition_id: MAIN_EDITION_KEY },
    ),
  };
}

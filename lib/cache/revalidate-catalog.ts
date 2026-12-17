import { revalidateTag } from "next/cache";
import { STOREFRONT_CATALOG_TAG } from "@/lib/constants/cache";

/**
 * Expire cached storefront catalog data right away, so the next storefront
 * request reads fresh categories, price bounds and filter facets.
 * Call after any admin change to products, variants, editions or categories.
 */
export function revalidateStorefrontCatalog(): void {
  try {
    revalidateTag(STOREFRONT_CATALOG_TAG, { expire: 0 });
  } catch (error) {
    // Never fail an admin mutation because cache invalidation failed;
    // cached data still expires on its own within the revalidate window.
    console.error("Failed to revalidate storefront catalog cache:", error);
  }
}

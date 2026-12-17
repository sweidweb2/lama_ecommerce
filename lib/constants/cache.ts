/**
 * Cache tag for public storefront catalog data (categories, price bounds,
 * color/size facets). Invalidated by admin catalog mutations.
 */
export const STOREFRONT_CATALOG_TAG = "storefront-catalog";

/** Seconds public catalog data may be served from cache before a refresh. */
export const STOREFRONT_CATALOG_REVALIDATE_SECONDS = 60;

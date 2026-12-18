import { cache } from "react";
import { unstable_cache } from "next/cache";
import {
  createSupabaseServerActionClient,
  createSupabaseServerComponentClient,
} from "@/lib/supabase/server";
import { createSupabasePublicClient } from "@/lib/supabase/public";
import {
  STOREFRONT_CATALOG_REVALIDATE_SECONDS,
  STOREFRONT_CATALOG_TAG,
} from "@/lib/constants/cache";
import { expandColorFilterValues } from "@/lib/constants/color-palette";
import { POSTGREST_MAX_ROWS } from "@/lib/constants/supabase";
import {
  LOW_STOCK_MAX,
  LOW_STOCK_MIN,
} from "@/lib/admin/metric-definitions";
import type { Product, ProductWithRelations } from "@/types/product";

export interface GetProductsRepoParams {
  categoryId?: string | null;
  /** Prefer `field-order` strings; arrays are coerced (duplicate query keys). */
  sort?: string | string[];
  page?: number;
  pageSize?: number;
  search?: string;
  minPrice?: number;
  maxPrice?: number;
  excludeId?: string;
  brandId?: string | null;
  isFeatured?: boolean;
  isTrending?: boolean;
  colors?: string[];
  sizes?: string[];
  /** Exact total for pagination; skip it when only the rows are needed. */
  includeCount?: boolean;
}

export type AdminProductStockFilter = "all" | "low" | "out";

export interface GetAdminProductsPageParams {
  page?: number;
  pageSize?: number;
  categoryId?: string | null;
  brandId?: string | null;
  isFeatured?: boolean | null;
  isTrending?: boolean | null;
  isActive?: boolean | null;
  stock?: AdminProductStockFilter;
}

export interface AdminProductsPageResult {
  products: ProductWithRelations[];
  totalCount: number;
  page: number;
  pageSize: number;
}

export interface AdminProductCatalogStats {
  total: number;
  active: number;
  featured: number;
  trending: number;
}

export interface ProductVariantFacets {
  colors: string[];
  sizes: string[];
}

/** Full graph for product detail and rich admin/catalog rows. */
const PRODUCT_DETAIL_SELECT =
  "*, brand:brands(*), category:categories(*), images:product_images(*), stats:product_stats(*)";

/**
 * Leaner list shape: core product columns + nested relations needed for cards.
 * Prefer this over PRODUCT_DETAIL_SELECT for paginated catalogs.
 */
const PRODUCT_LIST_SELECT =
  "id, name, slug, description, price, sku, brand_id, category_id, is_active, is_featured, is_trending, created_at, updated_at, brand:brands(id, name, slug), category:categories(id, name, slug), images:product_images(id, url_image, is_primary), stats:product_stats(views_count, add_to_cart_count, purchase_count)";

/**
 * Storefront card shape: only what ProductCard / ProductRelated render
 * (no description, brand, stats or timestamps beyond created_at).
 */
const STOREFRONT_CARD_SELECT =
  "id, name, slug, price, brand_id, category_id, is_active, is_featured, is_trending, created_at, category:categories(id, name, slug), images:product_images(id, url_image, is_primary)";

/**
 * Computed columns (SQL functions on products, see the business-rules migration):
 * - is_sellable: product active and its category (if any) active
 * - has_out_of_stock: no variants, or a variant at 0
 * - has_low_stock: a variant within LOW_STOCK_MIN..LOW_STOCK_MAX
 */
// Typed as a boolean column: the generated DB types don't list computed columns.
const SELLABLE_COLUMN = "is_sellable" as "is_active";
const OUT_OF_STOCK_COLUMN = "has_out_of_stock" as "is_active";
const LOW_STOCK_COLUMN = "has_low_stock" as "is_active";

/** Minimal options for admin dropdowns (reviews, Q&A, etc.). */
const PRODUCT_OPTION_SELECT = "id, name";

/** @deprecated Prefer PRODUCT_LIST_SELECT / PRODUCT_DETAIL_SELECT */
const PRODUCT_SELECT = PRODUCT_DETAIL_SELECT;

function expandCaseVariants(values: string[]): string[] {
  const set = new Set<string>();
  for (const raw of values) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    set.add(trimmed);
    set.add(trimmed.toUpperCase());
    set.add(trimmed.toLowerCase());
  }
  return [...set];
}

/** Strip LIKE wildcards so user input is a literal substring match. */
function sanitizeSearchTerm(term: string): string {
  return term.replace(/[%_\\]/g, "").trim();
}

/** Quote a value for safe use inside a PostgREST `.or()` filter. */
function quotePostgrestValue(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

export interface CreateProductRepoInput {
  name: string;
  description: string | null;
  slug: string;
  brand_id: string | null;
  category_id: string | null;
  sku: string | null;
  price: number;
  is_featured?: boolean;
  is_trending?: boolean;
  is_active?: boolean;
  owner_id: string;
}

export interface UpdateProductRepoInput {
  name?: string;
  description?: string | null;
  slug?: string;
  brand_id?: string | null;
  category_id?: string | null;
  sku?: string | null;
  price?: number;
  is_featured?: boolean;
  is_trending?: boolean;
  is_active?: boolean;
}

/**
 * Fetch all products for admin (no `is_active` filter), including images and relations.
 * Prefer getAdminProductOptions / getAdminProductsPage for list UIs.
 */
export async function getAdminProducts(): Promise<ProductWithRelations[]> {
  try {
    const supabase = await createSupabaseServerComponentClient();

    const { data, error } = await supabase
      .from("products")
      .select(PRODUCT_DETAIL_SELECT)
      .order("created_at", { ascending: false });

    if (error) {
      console.error("Error fetching admin products:", error);
      return [];
    }

    return (data ?? []) as ProductWithRelations[];
  } catch (error) {
    console.error("Unexpected error in getAdminProducts:", error);
    return [];
  }
}

export type AdminProductOption = { id: string; name: string };

/** Max results for admin product look-ups (searchable dropdowns). */
const ADMIN_PRODUCT_SEARCH_LIMIT = 20;

/**
 * Products whose name matches `query` (all when empty), first
 * ADMIN_PRODUCT_SEARCH_LIMIT by name. Backs searchable admin dropdowns so a
 * page never has to load every product up front.
 */
export async function searchAdminProductOptions(
  query: string,
): Promise<AdminProductOption[]> {
  try {
    const supabase = await createSupabaseServerComponentClient();
    let request = supabase
      .from("products")
      .select(PRODUCT_OPTION_SELECT)
      .order("name", { ascending: true })
      .order("id", { ascending: true })
      .limit(ADMIN_PRODUCT_SEARCH_LIMIT);

    const term = sanitizeSearchTerm(query);
    if (term) request = request.ilike("name", `%${term}%`);

    const { data, error } = await request;
    if (error) {
      console.error("Error searching admin product options:", error);
      return [];
    }
    return (data ?? []) as AdminProductOption[];
  } catch (error) {
    console.error("Unexpected error in searchAdminProductOptions:", error);
    return [];
  }
}

/**
 * Lightweight product id/name list for admin selects (reviews, Q&A, etc.).
 */
export async function getAdminProductOptions(): Promise<AdminProductOption[]> {
  try {
    const supabase = await createSupabaseServerComponentClient();

    // The API caps each response at POSTGREST_MAX_ROWS, so page through all
    // products instead of silently dropping everything past the cap.
    const all: AdminProductOption[] = [];
    for (let from = 0; ; from += POSTGREST_MAX_ROWS) {
      const { data, error } = await supabase
        .from("products")
        .select(PRODUCT_OPTION_SELECT)
        .order("name", { ascending: true })
        .order("id", { ascending: true })
        .range(from, from + POSTGREST_MAX_ROWS - 1);

      if (error) {
        // Same result whether the first or a later page fails: no partial list.
        console.error("Error fetching admin product options:", error);
        return [];
      }

      const page = (data ?? []) as AdminProductOption[];
      all.push(...page);
      if (page.length < POSTGREST_MAX_ROWS) break;
    }

    return all;
  } catch (error) {
    console.error("Unexpected error in getAdminProductOptions:", error);
    return [];
  }
}

/**
 * Paginated admin products with column + stock filters (exact count).
 */
export async function getAdminProductsPage(
  params: GetAdminProductsPageParams = {},
): Promise<AdminProductsPageResult> {
  const pageSize = Math.min(Math.max(params.pageSize ?? 25, 1), 48);
  let page = Math.max(params.page ?? 1, 1);
  const stock = params.stock ?? "all";

  const empty: AdminProductsPageResult = {
    products: [],
    totalCount: 0,
    page: 1,
    pageSize,
  };

  try {
    const supabase = await createSupabaseServerComponentClient();

    // Stock filter via computed columns, so products with no variants count
    // as out of stock and no id list is sent back.
    const stockFilter = stock === "low" || stock === "out" ? stock : null;
    const listSelect = PRODUCT_LIST_SELECT;

    const buildQuery = () => {
      let query = supabase
        .from("products")
        .select(listSelect, { count: "exact" })
        .order("created_at", { ascending: false });

      if (params.categoryId) {
        query = query.eq("category_id", params.categoryId);
      }
      if (params.brandId) {
        query = query.eq("brand_id", params.brandId);
      }
      if (params.isFeatured !== null && params.isFeatured !== undefined) {
        query = query.eq("is_featured", params.isFeatured);
      }
      if (params.isTrending !== null && params.isTrending !== undefined) {
        query = query.eq("is_trending", params.isTrending);
      }
      if (params.isActive !== null && params.isActive !== undefined) {
        query = query.eq("is_active", params.isActive);
      }
      if (stockFilter === "out") {
        query = query.eq(OUT_OF_STOCK_COLUMN, true);
      } else if (stockFilter === "low") {
        query = query.eq(LOW_STOCK_COLUMN, true);
      }
      return query;
    };

    let from = (page - 1) * pageSize;
    let to = from + pageSize - 1;
    const firstPage = await buildQuery().range(from, to);
    const { error, count } = firstPage;
    let { data } = firstPage;

    if (error) {
      console.error("Error fetching admin products page:", error);
      return empty;
    }

    const totalCount = count ?? 0;
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize) || 1);
    if (page > totalPages && totalCount > 0) {
      page = totalPages;
      from = (page - 1) * pageSize;
      to = from + pageSize - 1;
      const retry = await buildQuery().range(from, to);
      if (retry.error) {
        console.error("Error refetching admin products page:", retry.error);
        return empty;
      }
      data = retry.data;
    }

    return {
      products: (data ?? []) as unknown as ProductWithRelations[],
      totalCount,
      page,
      pageSize,
    };
  } catch (error) {
    console.error("Unexpected error in getAdminProductsPage:", error);
    return empty;
  }
}

/**
 * Catalog KPI counts for admin products pages (exact head counts).
 */
export async function getAdminProductCatalogStats(): Promise<AdminProductCatalogStats> {
  const empty: AdminProductCatalogStats = {
    total: 0,
    active: 0,
    featured: 0,
    trending: 0,
  };

  try {
    const supabase = await createSupabaseServerComponentClient();
    const [totalRes, activeRes, featuredRes, trendingRes] = await Promise.all([
      supabase.from("products").select("id", { count: "exact", head: true }),
      supabase
        .from("products")
        .select("id", { count: "exact", head: true })
        .eq("is_active", true),
      supabase
        .from("products")
        .select("id", { count: "exact", head: true })
        .eq("is_featured", true),
      supabase
        .from("products")
        .select("id", { count: "exact", head: true })
        .eq("is_trending", true),
    ]);

    return {
      total: totalRes.count || 0,
      active: activeRes.count || 0,
      featured: featuredRes.count || 0,
      trending: trendingRes.count || 0,
    };
  } catch (error) {
    console.error("Unexpected error in getAdminProductCatalogStats:", error);
    return empty;
  }
}

/**
 * Fetch products with filters, sorting, and pagination.
 */
type StorefrontClient = ReturnType<typeof createSupabasePublicClient>;

/** Product ids that have a variant in the given colors / sizes (null = no filter). */
async function findProductIdsByVariantFilter(
  supabase: StorefrontClient,
  colors: string[] | undefined,
  sizes: string[] | undefined,
): Promise<string[] | null> {
  const hasColorFilter = (colors?.length ?? 0) > 0;
  const hasSizeFilter = (sizes?.length ?? 0) > 0;
  if (!hasColorFilter && !hasSizeFilter) return null;

  let variantQuery = supabase.from("customised_products").select("product_id");
  if (hasColorFilter) {
    variantQuery = variantQuery.in("color", expandColorFilterValues(colors!));
  }
  if (hasSizeFilter) {
    variantQuery = variantQuery.in("size", expandCaseVariants(sizes!));
  }

  const { data: variantRows, error: variantError } = await variantQuery;
  if (variantError) {
    console.error("Error filtering products by variants:", variantError);
    throw new Error("Failed to load products.");
  }

  return [
    ...new Set(
      (variantRows ?? [])
        .map((row) => (row as { product_id: string }).product_id)
        .filter(Boolean),
    ),
  ];
}

/** Brand ids whose name matches the search pattern. */
async function findBrandIdsByName(
  supabase: StorefrontClient,
  pattern: string,
): Promise<string[]> {
  const { data: brandRows, error: brandError } = await supabase
    .from("brands")
    .select("id")
    .ilike("name", pattern);

  if (brandError) {
    console.error("Error searching brands for product filter:", brandError);
    throw new Error("Failed to load products.");
  }

  return (brandRows ?? [])
    .map((row) => (row as { id: string }).id)
    .filter(Boolean);
}

/**
 * Storefront listing query. Uses the cookie-less public client: the result is
 * the same for every visitor (public RLS, active + sellable products only),
 * so it can be cached across requests. Throws on error so a failure is never
 * cached.
 */
async function fetchStorefrontProducts(
  params: GetProductsRepoParams,
): Promise<{ data: ProductWithRelations[]; count: number }> {
  const {
    categoryId,
    sort,
    page = 1,
    pageSize: rawPageSize = 12,
    search,
    minPrice,
    maxPrice,
    excludeId,
    brandId,
    isFeatured,
    isTrending,
    colors,
    sizes,
    includeCount = true,
  } = params;

  const pageSize = Math.min(Math.max(1, rawPageSize), 48);
  const supabase = createSupabasePublicClient();

  const term = search ? sanitizeSearchTerm(search) : "";
  const pattern = term ? `%${term}%` : null;

  // The two look-ups are independent: run them together, not one after the other.
  const [matchingProductIds, searchBrandIds] = await Promise.all([
    findProductIdsByVariantFilter(supabase, colors, sizes),
    pattern ? findBrandIdsByName(supabase, pattern) : Promise.resolve([]),
  ]);

  if (matchingProductIds && matchingProductIds.length === 0) {
    return { data: [], count: 0 };
  }

  let query = supabase
    .from("products")
    .select(
      STOREFRONT_CARD_SELECT,
      includeCount ? { count: "exact" } : undefined,
    )
    .eq("is_active", true)
    // Hide products whose category is inactive (computed column, see migration).
    .eq(SELLABLE_COLUMN, true);

  if (matchingProductIds) {
    query = query.in("id", matchingProductIds);
  }

  if (categoryId) {
    query = query.eq("category_id", categoryId);
  }

  if (brandId) {
    query = query.eq("brand_id", brandId);
  }

  if (excludeId) {
    query = query.neq("id", excludeId);
  }

  if (isFeatured === true) {
    query = query.eq("is_featured", true);
  }

  if (isTrending === true) {
    query = query.eq("is_trending", true);
  }

  if (pattern) {
    const quotedPattern = quotePostgrestValue(pattern);
    const orParts = [
      `name.ilike.${quotedPattern}`,
      `description.ilike.${quotedPattern}`,
      `sku.ilike.${quotedPattern}`,
    ];
    if (searchBrandIds.length > 0) {
      orParts.push(`brand_id.in.(${searchBrandIds.join(",")})`);
    }
    query = query.or(orParts.join(","));
  }

  // Range overlap with variant-aware [min_effective_price, max_effective_price]
  if (minPrice !== undefined && !Number.isNaN(minPrice)) {
    query = query.gte("max_effective_price", minPrice);
  }

  if (maxPrice !== undefined && !Number.isNaN(maxPrice)) {
    query = query.lte("min_effective_price", maxPrice);
  }

  // Next can surface duplicate ?sort= as string[]; coerce before split.
  const sortValue = Array.isArray(sort)
    ? sort.find((v): v is string => typeof v === "string")
    : typeof sort === "string"
      ? sort
      : undefined;

  if (sortValue) {
    const [field, order] = sortValue.split("-");
    // Only allow known sortable columns; price → min_effective_price
    const column =
      field === "price"
        ? "min_effective_price"
        : field === "created_at" || field === "name"
          ? field
          : null;
    if (column) {
      query = query.order(column, { ascending: order === "asc" });
    } else {
      query = query.order("created_at", { ascending: false });
    }
  } else {
    query = query.order("created_at", { ascending: false });
  }

  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;
  query = query.range(from, to);

  const { data, error, count } = await query;

  if (error) {
    console.error("Error fetching products:", error);
    throw new Error("Failed to load products.");
  }

  const products = (data ?? []) as unknown as ProductWithRelations[];
  return {
    data: await attachOutOfStockFlags(supabase, products),
    count: count ?? products.length,
  };
}

/** Stable cache key: same filters in any property order share one entry. */
function storefrontProductsCacheKey(params: GetProductsRepoParams): string {
  const sorted = Object.keys(params)
    .sort()
    .reduce<Record<string, unknown>>((acc, key) => {
      const value = params[key as keyof GetProductsRepoParams];
      if (value !== undefined && value !== null) acc[key] = value;
      return acc;
    }, {});
  return JSON.stringify(sorted);
}

/**
 * Storefront product listing (catalog, search, related products).
 * Shared across visitors and cached briefly (STOREFRONT_CATALOG_REVALIDATE_SECONDS),
 * and dropped at once when admins change the catalog (STOREFRONT_CATALOG_TAG).
 * Stock badges can therefore lag a checkout by up to that many seconds;
 * the product page itself always reads live stock.
 */
export async function getProducts(
  params: GetProductsRepoParams = {},
): Promise<{ data: ProductWithRelations[]; count: number }> {
  return unstable_cache(
    () => fetchStorefrontProducts(params),
    ["storefront-products", storefrontProductsCacheKey(params)],
    {
      tags: [STOREFRONT_CATALOG_TAG],
      revalidate: STOREFRONT_CATALOG_REVALIDATE_SECONDS,
    },
  )();
}

/**
 * Marks each product with is_out_of_stock when no variant that can be bought
 * (not in a hidden edition) has quantity_stock > 0.
 */
async function attachOutOfStockFlags(
  supabase: StorefrontClient,
  products: ProductWithRelations[],
): Promise<ProductWithRelations[]> {
  if (products.length === 0) return products;

  const productIds = products.map((p) => p.id);
  const { data: variantRows, error } = await supabase
    .from("customised_products")
    .select(
      "product_id, quantity_stock, edition:product_editions!customised_products_edition_fk(is_hidden)",
    )
    .in("product_id", productIds);

  if (error) {
    console.error("Error fetching variant stock for listing:", error);
    return products;
  }

  const inStockIds = new Set<string>();
  for (const row of variantRows ?? []) {
    const { product_id, quantity_stock, edition } = row as unknown as {
      product_id: string;
      quantity_stock: number;
      edition: { is_hidden: boolean } | null;
    };
    if (quantity_stock > 0 && !edition?.is_hidden) {
      inStockIds.add(product_id);
    }
  }

  return products.map((p) => ({
    ...p,
    is_out_of_stock: !inStockIds.has(p.id),
  }));
}

export type AdminProductStockFlags = {
  hasLowStock: boolean;
  hasOutOfStock: boolean;
};

/**
 * Per-product stock flags for admin list filters.
 * Low = any variant with quantity 1–10; out = any variant at 0 (dashboard definitions).
 */
export async function getAdminProductStockFlags(
  productIds: string[],
): Promise<Record<string, AdminProductStockFlags>> {
  const result: Record<string, AdminProductStockFlags> = {};
  for (const id of productIds) {
    result[id] = { hasLowStock: false, hasOutOfStock: false };
  }
  if (productIds.length === 0) return result;

  try {
    const supabase = await createSupabaseServerComponentClient();
    const { data: variantRows, error } = await supabase
      .from("customised_products")
      .select("product_id, quantity_stock")
      .in("product_id", productIds);

    if (error) {
      console.error("Error fetching admin product stock flags:", error);
      return result;
    }

    const withVariants = new Set<string>();
    for (const row of variantRows ?? []) {
      const { product_id, quantity_stock } = row as {
        product_id: string;
        quantity_stock: number;
      };
      const flags = result[product_id];
      if (!flags) continue;
      withVariants.add(product_id);
      if (quantity_stock <= 0) flags.hasOutOfStock = true;
      if (
        quantity_stock >= LOW_STOCK_MIN &&
        quantity_stock <= LOW_STOCK_MAX
      ) {
        flags.hasLowStock = true;
      }
    }

    // Same rule as has_out_of_stock(): nothing to sell means out of stock.
    for (const id of productIds) {
      if (!withVariants.has(id)) result[id].hasOutOfStock = true;
    }

    return result;
  } catch (error) {
    console.error("Unexpected error in getAdminProductStockFlags:", error);
    return result;
  }
}

/**
 * Distinct color / size values from variants of active products (storefront facets).
 * Throws on query error so a failure is never cached.
 */
const sortColors = (values: string[]) =>
  [...values].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
const sortSizes = (values: string[]) =>
  [...values].sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: "base", numeric: true }),
  );

async function fetchProductVariantFacets(): Promise<ProductVariantFacets> {
  const supabase = createSupabasePublicClient();

  // Distinct values computed in SQL (migration 20261218120000), one small
  // response however many variants exist. Falls back to paging through the
  // variants while the function is not deployed yet (migrations apply on
  // merge to main).
  const { data, error } = await (supabase as any).rpc("storefront_variant_facets");
  if (!error && data && Array.isArray(data.colors) && Array.isArray(data.sizes)) {
    return {
      colors: sortColors((data.colors as unknown[]).filter((v): v is string => typeof v === "string")),
      sizes: sortSizes((data.sizes as unknown[]).filter((v): v is string => typeof v === "string")),
    };
  }
  if (error) {
    console.warn("storefront_variant_facets RPC unavailable, using fallback:", error.message);
  }
  return fetchProductVariantFacetsByPaging(supabase);
}

async function fetchProductVariantFacetsByPaging(
  supabase: StorefrontClient,
): Promise<ProductVariantFacets> {
  // Public RLS already limits reads to variants of active products.
  // The API caps each response at POSTGREST_MAX_ROWS, so page through all
  // variants; otherwise colors and sizes past the cap vanish from the filter.
  const data: Array<{ color: string | null; size: string | null }> = [];
  for (let from = 0; ; from += POSTGREST_MAX_ROWS) {
    const { data: page, error } = await supabase
      .from("customised_products")
      .select("color, size")
      .order("id", { ascending: true })
      .range(from, from + POSTGREST_MAX_ROWS - 1);

    if (error) {
      throw new Error(`Failed to load variant facets: ${error.message}`);
    }
    data.push(...(page ?? []));
    if ((page ?? []).length < POSTGREST_MAX_ROWS) break;
  }

  const colorSet = new Map<string, string>();
  const sizeSet = new Map<string, string>();

  for (const row of data) {
    const color = row.color?.trim();
    if (color) {
      const key = color.toUpperCase();
      if (!colorSet.has(key)) colorSet.set(key, color);
    }
    const size = row.size?.trim();
    if (size) {
      const key = size.toUpperCase();
      if (!sizeSet.has(key)) sizeSet.set(key, size);
    }
  }

  return {
    colors: sortColors([...colorSet.values()]),
    sizes: sortSizes([...sizeSet.values()]),
  };
}

// Built per call (cheap; keyed by the key parts) so modules that mock
// next/cache in tests can still import this file.
function getCachedProductVariantFacets() {
  return unstable_cache(
    fetchProductVariantFacets,
    ["storefront-product-variant-facets"],
    {
      tags: [STOREFRONT_CATALOG_TAG],
      revalidate: STOREFRONT_CATALOG_REVALIDATE_SECONDS,
    },
  )();
}

/**
 * Storefront color / size facets, shared across visitors and cached briefly.
 */
export async function getProductVariantFacets(): Promise<ProductVariantFacets> {
  try {
    return await getCachedProductVariantFacets();
  } catch (error) {
    console.error("Error fetching variant facets:", error);
    return { colors: [], sizes: [] };
  }
}

/**
 * Min/max active product effective prices for the storefront price slider.
 * Throws on query error so a failure is never cached.
 */
async function fetchProductPriceBounds(): Promise<{
  minPrice: number;
  maxPrice: number;
}> {
  const supabase = createSupabasePublicClient();

  const [minResult, maxResult] = await Promise.all([
    supabase
      .from("products")
      .select("min_effective_price")
      .eq("is_active", true)
      .eq(SELLABLE_COLUMN, true)
      .order("min_effective_price", { ascending: true })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("products")
      .select("max_effective_price")
      .eq("is_active", true)
      .eq(SELLABLE_COLUMN, true)
      .order("max_effective_price", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  if (minResult.error || maxResult.error) {
    throw new Error("Failed to load price bounds.");
  }

  const minRow = minResult.data;
  const maxRow = maxResult.data;

  const minPrice =
    minRow?.min_effective_price != null
      ? Math.floor(Number(minRow.min_effective_price))
      : 0;
  const maxPrice =
    maxRow?.max_effective_price != null
      ? Math.ceil(Number(maxRow.max_effective_price))
      : 1000;

  return {
    minPrice,
    maxPrice: Math.max(maxPrice, minPrice),
  };
}

// Built per call (cheap; keyed by the key parts) so modules that mock
// next/cache in tests can still import this file.
function getCachedProductPriceBounds() {
  return unstable_cache(
    fetchProductPriceBounds,
    ["storefront-product-price-bounds"],
    {
      tags: [STOREFRONT_CATALOG_TAG],
      revalidate: STOREFRONT_CATALOG_REVALIDATE_SECONDS,
    },
  )();
}

/**
 * Storefront price slider bounds, shared across visitors and cached briefly.
 */
export async function getProductPriceBounds(): Promise<{
  minPrice: number;
  maxPrice: number;
}> {
  try {
    return await getCachedProductPriceBounds();
  } catch {
    return { minPrice: 0, maxPrice: 1000 };
  }
}

/**
 * Related products via tiered bounded queries (no full-catalog fetch).
 */
export async function getRelatedProducts(
  product: {
    id: string;
    brand_id: string | null;
    category_id: string | null;
  },
  limit = 12,
): Promise<ProductWithRelations[]> {
  const results: ProductWithRelations[] = [];
  const usedIds = new Set<string>([product.id]);

  const append = (rows: ProductWithRelations[]) => {
    for (const row of rows) {
      if (usedIds.has(row.id)) continue;
      usedIds.add(row.id);
      results.push(row);
      if (results.length >= limit) return;
    }
  };

  const safeGetProducts = async (params: GetProductsRepoParams) => {
    try {
      return await getProducts(params);
    } catch (error) {
      console.error("Error fetching related products:", error);
      return { data: [] as ProductWithRelations[], count: 0 };
    }
  };

  const baseParams: GetProductsRepoParams = {
    excludeId: product.id,
    page: 1,
    pageSize: limit,
    sort: "created_at-desc",
    // Only rows are used here; an exact count would cost a full scan per tier.
    includeCount: false,
  };

  // Tiers in priority order. They run in parallel (one round trip instead of
  // up to four) and are merged in the same order, so the result matches the
  // old sequential fill: brand+category, then brand, then category, then rest.
  const tiers: GetProductsRepoParams[] = [];
  if (product.brand_id && product.category_id) {
    tiers.push({
      ...baseParams,
      brandId: product.brand_id,
      categoryId: product.category_id,
    });
  }
  if (product.brand_id) {
    tiers.push({ ...baseParams, brandId: product.brand_id });
  }
  if (product.category_id) {
    tiers.push({ ...baseParams, categoryId: product.category_id });
  }
  tiers.push(baseParams);

  const tierResults = await Promise.all(tiers.map(safeGetProducts));
  for (const { data } of tierResults) {
    if (results.length >= limit) break;
    append(data);
  }

  return results;
}

/**
 * Fetch a single product by slug with relations.
 * Wrapped in React `cache` so generateMetadata and the page share one query
 * per request.
 */
export const getProductBySlug = cache(async function getProductBySlug(
  slug: string,
): Promise<ProductWithRelations | null> {
  try {
    const supabase = await createSupabaseServerComponentClient();
    const { data, error } = await supabase
      .from("products")
      .select(PRODUCT_DETAIL_SELECT)
      .eq("slug", slug)
      .eq("is_active", true)
      .eq(SELLABLE_COLUMN, true)
      .single();

    if (error) {
      console.error("Error fetching product by slug:", error);
      return null;
    }

    return data as ProductWithRelations;
  } catch (error) {
    console.error("Unexpected error in getProductBySlug:", error);
    return null;
  }
});

/**
 * Fetch a single product by id with relations.
 */
export async function getProductById(
  id: string,
): Promise<ProductWithRelations | null> {
  try {
    const supabase = await createSupabaseServerComponentClient();
    const { data, error } = await supabase
      .from("products")
      .select(PRODUCT_DETAIL_SELECT)
      .eq("id", id)
      .single();

    if (error) {
      console.error("Error fetching product by id:", error);
      return null;
    }

    return data as ProductWithRelations;
  } catch (error) {
    console.error("Unexpected error in getProductById:", error);
    return null;
  }
}

/**
 * Create a new product (admin-only, called from server actions).
 */
export async function createProduct(
  input: CreateProductRepoInput,
): Promise<Product | null> {
  try {
    const supabase = await createSupabaseServerActionClient();

    const { data, error } = await supabase
      .from("products")
      .insert({
        name: input.name,
        description: input.description ?? undefined,
        slug: input.slug,
        brand_id: input.brand_id ?? undefined,
        category_id: input.category_id ?? undefined,
        sku: input.sku ?? undefined,
        price: input.price,
        is_featured: input.is_featured ?? false,
        is_trending: input.is_trending ?? false,
        is_active: input.is_active ?? true,
        owner_id: input.owner_id,
      })
      .select("*")
      .single();

    if (error) {
      console.error("Error creating product:", error);
      return null;
    }

    return (data ?? null) as Product | null;
  } catch (error) {
    console.error("Unexpected error in createProduct:", error);
    return null;
  }
}

/**
 * Update an existing product by id (admin-only, called from services).
 */
export async function updateProduct(
  id: string,
  input: UpdateProductRepoInput,
): Promise<Product | null> {
  try {
    const supabase = await createSupabaseServerActionClient();

    const patch: Partial<Product> = {};

    if (input.name !== undefined) patch.name = input.name;
    if (input.description !== undefined) patch.description = input.description;
    if (input.slug !== undefined) patch.slug = input.slug;
    if (input.brand_id !== undefined) patch.brand_id = input.brand_id;
    if (input.category_id !== undefined) patch.category_id = input.category_id;
    if (input.sku !== undefined) patch.sku = input.sku;
    if (input.price !== undefined) patch.price = input.price;
    if (input.is_featured !== undefined)
      patch.is_featured = input.is_featured;
    if (input.is_trending !== undefined)
      patch.is_trending = input.is_trending;
    if (input.is_active !== undefined) patch.is_active = input.is_active;

    if (Object.keys(patch).length === 0) {
      return null;
    }

    const { data, error } = await supabase
      .from("products")
      .update([patch] as never)
      .eq("id", id)
      .select("*")
      .single();

    if (error) {
      console.error("Error updating product:", error);
      return null;
    }

    return (data ?? null) as Product | null;
  } catch (error) {
    console.error("Unexpected error in updateProduct:", error);
    return null;
  }
}

/**
 * Hard-delete a product.
 * Clears product_views and product_stats before delete.
 * Blocks when product_questions exist, or wishlists/cart_items/order_items
 * reference the product's variants. Images, variants, and reviews cascade via FK.
 */
export async function hardDeleteProduct(id: string): Promise<boolean> {
  try {
    const supabase = await createSupabaseServerActionClient();

    const { count: questionsCount, error: questionsError } = await supabase
      .from("product_questions")
      .select("*", { count: "exact", head: true })
      .eq("product_id", id);

    if (questionsError) {
      console.error(
        "Error checking product_questions before product delete:",
        questionsError,
      );
      return false;
    }
    if ((questionsCount ?? 0) > 0) {
      throw new Error(
        "Cannot delete product: product questions still exist. Remove them first.",
      );
    }

    const { data: variants, error: variantsError } = await supabase
      .from("customised_products")
      .select("id")
      .eq("product_id", id);

    if (variantsError) {
      console.error("Error fetching variants before product delete:", variantsError);
      return false;
    }

    const variantIds = ((variants ?? []) as { id: string }[]).map((v) => v.id);

    if (variantIds.length > 0) {
      const { count: wishlistCount, error: wishlistError } = await supabase
        .from("wishlists")
        .select("*", { count: "exact", head: true })
        .in("customised_product_id", variantIds);

      if (wishlistError) {
        console.error("Error checking wishlists before product delete:", wishlistError);
        return false;
      }
      if ((wishlistCount ?? 0) > 0) {
        throw new Error(
          "Cannot delete product: wishlist items still reference its variants. Remove them first.",
        );
      }

      const { count: cartItemCount, error: cartItemError } = await supabase
        .from("cart_items")
        .select("*", { count: "exact", head: true })
        .in("customised_product_id", variantIds);

      if (cartItemError) {
        console.error("Error checking cart_items before product delete:", cartItemError);
        return false;
      }
      if ((cartItemCount ?? 0) > 0) {
        throw new Error(
          "Cannot delete product: cart items still reference its variants. Remove them first.",
        );
      }

      const { count: orderItemCount, error: orderItemError } = await supabase
        .from("order_items")
        .select("*", { count: "exact", head: true })
        .in("customised_product_id", variantIds);

      if (orderItemError) {
        console.error("Error checking order_items before product delete:", orderItemError);
        return false;
      }
      if ((orderItemCount ?? 0) > 0) {
        throw new Error(
          "Cannot delete product: order history still references its variants.",
        );
      }
    }

    const { error: viewsDeleteError } = await supabase
      .from("product_views")
      .delete()
      .eq("product_id", id);
    if (viewsDeleteError) {
      console.error("Error clearing product_views before product delete:", viewsDeleteError);
      throw new Error(
        "Cannot delete product: failed to clear product views.",
      );
    }

    const { error: statsDeleteError } = await supabase
      .from("product_stats")
      .delete()
      .eq("product_id", id);
    if (statsDeleteError) {
      console.error("Error clearing product_stats before product delete:", statsDeleteError);
      throw new Error(
        "Cannot delete product: failed to clear product stats.",
      );
    }

    const { error } = await supabase.from("products").delete().eq("id", id);
    if (error) {
      if (error.code === "23503") {
        throw new Error(
          "Cannot delete product: related records still exist. Remove them first.",
        );
      }
      console.error("Error hard-deleting product:", error);
      return false;
    }

    return true;
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.startsWith("Cannot delete product:")
    ) {
      throw error;
    }
    console.error("Unexpected error in hardDeleteProduct:", error);
    return false;
  }
}

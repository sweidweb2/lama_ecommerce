import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Related products run their tiers in parallel but must keep the same
 * priority order: brand+category, then brand, then category, then the rest.
 * Category slugs resolve from the cached active-category list.
 */
type Row = { id: string };
type Filters = Record<string, unknown>;

const productQueries: Filters[] = [];

function rowsFor(filters: Filters): Row[] {
  const brand = filters.brand_id;
  const category = filters.category_id;
  if (brand && category) return [{ id: "bc1" }, { id: "bc2" }];
  if (brand) return [{ id: "bc1" }, { id: "b1" }];
  if (category) return [{ id: "c1" }, { id: "bc2" }];
  return [{ id: "r1" }, { id: "r2" }, { id: "c1" }];
}

function makeBuilder(table: string) {
  const filters: Filters = {};
  const builder: Record<string, unknown> = {};
  for (const method of ["select", "order", "range", "neq", "gte", "lte", "in", "or", "ilike"]) {
    builder[method] = () => builder;
  }
  builder.eq = (column: string, value: unknown) => {
    filters[column] = value;
    return builder;
  };
  builder.then = (resolve: (v: unknown) => void) => {
    if (table === "products") {
      productQueries.push(filters);
      const data = rowsFor(filters);
      return resolve({ data, error: null, count: data.length });
    }
    return resolve({ data: [], error: null, count: 0 });
  };
  return builder;
}

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerComponentClient: async () => ({
    from: (table: string) => makeBuilder(table),
  }),
  createSupabaseServerActionClient: async () => ({
    from: (table: string) => makeBuilder(table),
  }),
}));

const publicCategories = [
  { id: "cat-1", slug: "bags" },
  { id: "cat-2", slug: "shoes" },
];

// Storefront product lists use the cookie-less public client too.
vi.mock("@/lib/supabase/public", () => ({
  createSupabasePublicClient: () => ({
    from: (table: string) => {
      if (table !== "categories") return makeBuilder(table);
      const builder: Record<string, unknown> = {};
      for (const method of ["select", "eq", "order"]) {
        builder[method] = () => builder;
      }
      builder.then = (resolve: (v: unknown) => void) =>
        resolve({ data: publicCategories, error: null });
      return builder;
    },
  }),
}));

// Run the cached function directly (no Next.js data cache in unit tests).
vi.mock("next/cache", () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));

describe("storefront catalog performance helpers", () => {
  beforeEach(() => {
    productQueries.length = 0;
    vi.resetModules();
  });

  it("getRelatedProducts merges parallel tiers in priority order without duplicates", async () => {
    const { getRelatedProducts } = await import("@/repositories/product.repository");
    const result = await getRelatedProducts(
      { id: "self", brand_id: "brand-1", category_id: "cat-1" },
      5,
    );

    expect(result.map((p) => p.id)).toEqual(["bc1", "bc2", "b1", "c1", "r1"]);
    // All four tiers were requested (in parallel), none sequentially skipped.
    expect(productQueries).toHaveLength(4);
  });

  it("getRelatedProducts stops at the limit", async () => {
    const { getRelatedProducts } = await import("@/repositories/product.repository");
    const result = await getRelatedProducts(
      { id: "self", brand_id: "brand-1", category_id: "cat-1" },
      2,
    );
    expect(result.map((p) => p.id)).toEqual(["bc1", "bc2"]);
  });

  it("getCategoryIdBySlug resolves from the active category list", async () => {
    const { getCategoryIdBySlug } = await import("@/repositories/categories.repository");
    await expect(getCategoryIdBySlug("shoes")).resolves.toBe("cat-2");
    await expect(getCategoryIdBySlug("missing")).resolves.toBeNull();
  });
});

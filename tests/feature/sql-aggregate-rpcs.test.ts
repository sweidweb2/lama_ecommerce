import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Review stats and variant facets come from one SQL function each, with the
 * previous row-paging queries kept as a fallback until the migration is
 * deployed.
 */
type Result = { data: unknown; error: unknown; count?: number | null };
const rpcResults = new Map<string, Result>();
const tableQueue: Result[] = [];
const rpcCalls: string[] = [];
const tableCalls: string[] = [];

function makeBuilder(table: string) {
  tableCalls.push(table);
  const builder: Record<string, unknown> = {};
  for (const method of ["select", "order", "range", "eq", "in"]) {
    builder[method] = () => builder;
  }
  builder.then = (resolve: (v: unknown) => void) =>
    resolve(tableQueue.shift() ?? { data: [], error: null, count: 0 });
  return builder;
}

const client = {
  from: (table: string) => makeBuilder(table),
  rpc: async (name: string) => {
    rpcCalls.push(name);
    return (
      rpcResults.get(name) ?? {
        data: null,
        error: { code: "PGRST202", message: `Could not find the function public.${name}` },
      }
    );
  },
};

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerComponentClient: async () => client,
  createSupabaseServerActionClient: async () => client,
}));
vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: () => client,
}));
vi.mock("@/lib/supabase/public", () => ({
  createSupabasePublicClient: () => client,
}));
vi.mock("next/cache", () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));

describe("SQL aggregate RPCs", () => {
  beforeEach(() => {
    rpcResults.clear();
    tableQueue.length = 0;
    rpcCalls.length = 0;
    tableCalls.length = 0;
    vi.resetModules();
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  it("admin review stats come from one RPC", async () => {
    rpcResults.set("admin_review_stats", {
      data: [{ total: 5, pending: 1, approved: 3, rejected: 1, avg_approved_rating: "4.0000" }],
      error: null,
    });
    const { getAdminReviewStats } = await import("@/repositories/review.repository");

    await expect(getAdminReviewStats()).resolves.toEqual({
      total: 5,
      pending: 1,
      approved: 3,
      rejected: 1,
      avgRating: "4.0",
    });
    expect(tableCalls).toHaveLength(0);
  });

  it("admin review stats show 0.0 when nothing is approved", async () => {
    rpcResults.set("admin_review_stats", {
      data: [{ total: 1, pending: 1, approved: 0, rejected: 0, avg_approved_rating: null }],
      error: null,
    });
    const { getAdminReviewStats } = await import("@/repositories/review.repository");
    await expect(getAdminReviewStats()).resolves.toMatchObject({ avgRating: "0.0" });
  });

  it("admin review stats fall back to the old queries without the RPC", async () => {
    // 4 counts, then one page of approved ratings.
    tableQueue.push(
      { data: null, error: null, count: 5 },
      { data: null, error: null, count: 1 },
      { data: null, error: null, count: 3 },
      { data: null, error: null, count: 1 },
      { data: [{ rating: 5 }, { rating: 4 }, { rating: 3 }], error: null },
    );
    const { getAdminReviewStats } = await import("@/repositories/review.repository");

    await expect(getAdminReviewStats()).resolves.toEqual({
      total: 5,
      pending: 1,
      approved: 3,
      rejected: 1,
      avgRating: "4.0",
    });
    expect(rpcCalls).toEqual(["admin_review_stats"]);
  });

  it("variant facets come from one RPC, sorted for the filters", async () => {
    rpcResults.set("storefront_variant_facets", {
      data: { colors: ["White", "navy"], sizes: ["XL", "10", "2", "m"] },
      error: null,
    });
    const { getProductVariantFacets } = await import("@/repositories/product.repository");

    await expect(getProductVariantFacets()).resolves.toEqual({
      colors: ["navy", "White"],
      sizes: ["2", "10", "m", "XL"],
    });
    expect(tableCalls).toHaveLength(0);
  });

  it("variant facets fall back to paging variants without the RPC", async () => {
    tableQueue.push({
      data: [
        { color: "Navy", size: "m" },
        { color: " navy ", size: "M" },
        { color: "White", size: null },
      ],
      error: null,
    });
    const { getProductVariantFacets } = await import("@/repositories/product.repository");

    await expect(getProductVariantFacets()).resolves.toEqual({
      colors: ["Navy", "White"],
      sizes: ["m"],
    });
    expect(tableCalls).toEqual(["customised_products"]);
  });
});

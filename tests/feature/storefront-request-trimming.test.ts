import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Lean storefront queries: the cart badge reads only quantities and prices,
 * PDP Q&A loads answers in the same request, and related-product tiers skip
 * the exact count.
 */
type Call = { method: string; args: unknown[] };
const calls: Array<{ table: string; log: Call[] }> = [];
const responses: Array<{ data: unknown; error: unknown; count?: number }> = [];

function makeBuilder(table: string) {
  const log: Call[] = [];
  calls.push({ table, log });
  const builder: Record<string, unknown> = {};
  for (const method of ["select", "order", "range", "eq", "neq", "gte", "lte", "in", "or", "ilike"]) {
    builder[method] = (...args: unknown[]) => {
      log.push({ method, args });
      return builder;
    };
  }
  builder.then = (resolve: (v: unknown) => void) =>
    resolve(responses.shift() ?? { data: [], error: null, count: 0 });
  return builder;
}

const client = { from: (table: string) => makeBuilder(table) };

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

describe("storefront request trimming", () => {
  beforeEach(() => {
    calls.length = 0;
    responses.length = 0;
    vi.resetModules();
  });

  it("cart summary totals quantity x effective price without product details", async () => {
    responses.push({
      data: [
        // price_override wins
        { quantity: 2, customised_products: { price_override: "15", edition: { price: 99 }, products: { price: 10 } } },
        // edition price wins over base price
        { quantity: 1, customised_products: { price_override: null, edition: { price: "12.5" }, products: { price: 10 } } },
        // base price
        { quantity: 3, customised_products: { price_override: null, edition: null, products: { price: 4 } } },
        // product not readable: skipped, like the full cart
        { quantity: 5, customised_products: { price_override: null, edition: null, products: null } },
      ],
      error: null,
    });

    const { getCartSummaryByCartId } = await import("@/repositories/cart_item.repository");
    await expect(getCartSummaryByCartId("cart-1")).resolves.toEqual({
      itemCount: 6,
      total: 2 * 15 + 12.5 + 3 * 4,
    });

    const select = calls[0].log.find((c) => c.method === "select")!.args[0] as string;
    expect(select).not.toMatch(/description|product_images|brands|categories/);
  });

  it("PDP Q&A embeds answers and keeps the latest one", async () => {
    responses.push({
      data: [
        {
          id: "q1",
          product_id: "p1",
          question: "Fits big?",
          created_at: "2026-12-01T00:00:00+00:00",
          product_answers: [
            { answer: "Old", created_at: "2026-12-02T00:00:00+00:00" },
            { answer: "New", created_at: "2026-12-03T00:00:00+00:00" },
          ],
        },
        { id: "q2", product_id: "p1", question: "Cotton?", created_at: "2026-11-01T00:00:00+00:00", product_answers: [] },
      ],
      error: null,
    });

    const { getApprovedQuestionsWithAnswersByProductId } = await import(
      "@/repositories/product_question.repository"
    );
    const rows = await getApprovedQuestionsWithAnswersByProductId("p1");

    expect(rows.map((r) => r.answer)).toEqual(["New", null]);
    expect(calls).toHaveLength(1);
  });

  it("related products skip the exact count; the catalog page keeps it", async () => {
    const { getRelatedProducts, getProducts } = await import("@/repositories/product.repository");

    await getRelatedProducts({ id: "self", brand_id: null, category_id: null }, 4);
    const relatedSelect = calls.find((c) => c.table === "products")!.log.find((c) => c.method === "select")!;
    expect(relatedSelect.args[1]).toBeUndefined();

    calls.length = 0;
    await getProducts({ page: 1, pageSize: 12 });
    const listSelect = calls.find((c) => c.table === "products")!.log.find((c) => c.method === "select")!;
    expect(listSelect.args[1]).toEqual({ count: "exact" });
    expect(listSelect.args[0]).not.toMatch(/description|stats/);
  });
});

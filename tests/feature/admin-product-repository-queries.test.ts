import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Chainable fake of the Supabase query builder. Records every call and
 * resolves with the next queued response when awaited.
 */
type Call = { method: string; args: unknown[] };
const calls: Call[][] = [];
const responses: Array<{ data: unknown; error: unknown; count?: number }> = [];

function makeBuilder() {
  const log: Call[] = [];
  calls.push(log);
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

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerComponentClient: async () => ({
    from: () => makeBuilder(),
  }),
  createSupabaseServerActionClient: async () => ({
    from: () => makeBuilder(),
  }),
}));

// The storefront list uses the cookie-less public client (shared cache).
vi.mock("@/lib/supabase/public", () => ({
  createSupabasePublicClient: () => ({
    from: () => makeBuilder(),
  }),
}));

// Run the cached function directly (no Next.js data cache in unit tests).
vi.mock("next/cache", () => ({
  unstable_cache: (fn: () => unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}));

describe("admin product repository queries", () => {
  beforeEach(() => {
    calls.length = 0;
    responses.length = 0;
    vi.resetModules();
  });

  it("getAdminProductOptions pages past the 1000-row cap", async () => {
    const page1 = Array.from({ length: 1000 }, (_, i) => ({ id: `p${i}`, name: `P${i}` }));
    const page2 = [{ id: "p1000", name: "Last" }];
    responses.push({ data: page1, error: null }, { data: page2, error: null });

    const { getAdminProductOptions } = await import("@/repositories/product.repository");
    const options = await getAdminProductOptions();

    expect(options).toHaveLength(1001);
    expect(calls).toHaveLength(2);
    expect(calls[0].find((c) => c.method === "range")?.args).toEqual([0, 999]);
    expect(calls[1].find((c) => c.method === "range")?.args).toEqual([1000, 1999]);
  });

  it("out-of-stock filter uses the has_out_of_stock computed column", async () => {
    responses.push({ data: [{ id: "a", name: "A" }], error: null, count: 1 });

    const { getAdminProductsPage } = await import("@/repositories/product.repository");
    const result = await getAdminProductsPage({ stock: "out" });

    const log = calls[0];
    expect(log).toContainEqual({ method: "eq", args: ["has_out_of_stock", true] });
    expect(log.some((c) => c.method === "in")).toBe(false);
    expect(result.totalCount).toBe(1);
  });

  it("low-stock filter uses the has_low_stock computed column", async () => {
    responses.push({ data: [], error: null, count: 0 });

    const { getAdminProductsPage } = await import("@/repositories/product.repository");
    await getAdminProductsPage({ stock: "low" });

    expect(calls[0]).toContainEqual({ method: "eq", args: ["has_low_stock", true] });
  });

  it("no stock filter adds no stock condition", async () => {
    responses.push({ data: [], error: null, count: 0 });

    const { getAdminProductsPage } = await import("@/repositories/product.repository");
    await getAdminProductsPage({});

    const columns = calls[0].filter((c) => c.method === "eq").map((c) => c.args[0]);
    expect(columns).not.toContain("has_out_of_stock");
    expect(columns).not.toContain("has_low_stock");
  });

  it("storefront list only returns sellable products", async () => {
    responses.push({ data: [], error: null, count: 0 });

    const { getProducts } = await import("@/repositories/product.repository");
    await getProducts({ page: 1, pageSize: 12 });

    const log = calls.find((l) => l.some((c) => c.method === "select"))!;
    expect(log).toContainEqual({ method: "eq", args: ["is_sellable", true] });
  });
});

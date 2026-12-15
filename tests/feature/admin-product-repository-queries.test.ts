import { beforeEach, describe, expect, it, vi } from "vitest";
import { LOW_STOCK_MAX, LOW_STOCK_MIN } from "@/lib/admin/metric-definitions";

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
  for (const method of ["select", "order", "range", "eq", "gte", "lte", "in"]) {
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

  it("out-of-stock filter uses an inner join, not an id list", async () => {
    responses.push({
      data: [{ id: "a", name: "A", stock_match: [{ id: "v", quantity_stock: 0 }] }],
      error: null,
      count: 1,
    });

    const { getAdminProductsPage } = await import("@/repositories/product.repository");
    const result = await getAdminProductsPage({ stock: "out" });

    const log = calls[0];
    expect(String(log.find((c) => c.method === "select")?.args[0])).toContain(
      "stock_match:customised_products!inner(id, quantity_stock)",
    );
    expect(log).toContainEqual({ method: "eq", args: ["stock_match.quantity_stock", 0] });
    expect(log.some((c) => c.method === "in")).toBe(false);
    expect(result.totalCount).toBe(1);
    expect(result.products[0]).not.toHaveProperty("stock_match");
  });

  it("low-stock filter bounds the joined variant stock", async () => {
    responses.push({ data: [], error: null, count: 0 });

    const { getAdminProductsPage } = await import("@/repositories/product.repository");
    await getAdminProductsPage({ stock: "low" });

    const log = calls[0];
    expect(log).toContainEqual({ method: "gte", args: ["stock_match.quantity_stock", LOW_STOCK_MIN] });
    expect(log).toContainEqual({ method: "lte", args: ["stock_match.quantity_stock", LOW_STOCK_MAX] });
  });

  it("no stock filter keeps the plain list select", async () => {
    responses.push({ data: [], error: null, count: 0 });

    const { getAdminProductsPage } = await import("@/repositories/product.repository");
    await getAdminProductsPage({});

    expect(String(calls[0].find((c) => c.method === "select")?.args[0])).not.toContain(
      "stock_match",
    );
  });
});

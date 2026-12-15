import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/require-admin", () => ({ requireAdmin: vi.fn() }));

describe("validateOrderAmounts", () => {
  const existing = { subtotal: 20, shipping_fee: 4, discount: 2, total: 22 };

  it("accepts edits that keep total = subtotal + shipping - discount", async () => {
    const { validateOrderAmounts } = await import("@/services/order.service");
    expect(validateOrderAmounts(existing, {})).toBeNull();
    expect(validateOrderAmounts(existing, { ...existing })).toBeNull();
    expect(validateOrderAmounts(existing, { discount: 4, total: 20 })).toBeNull();
    // total omitted: the database recomputes it
    expect(validateOrderAmounts(existing, { discount: 4 })).toBeNull();
  });

  it("rejects a total that doesn't match", async () => {
    const { validateOrderAmounts } = await import("@/services/order.service");
    expect(validateOrderAmounts(existing, { total: 99 })).toMatch(/Total must equal/);
  });

  it("rejects a discount larger than subtotal + shipping", async () => {
    const { validateOrderAmounts } = await import("@/services/order.service");
    expect(validateOrderAmounts(existing, { discount: 30 })).toMatch(/Discount cannot be more/);
  });
});

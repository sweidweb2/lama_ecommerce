import { describe, expect, it } from "vitest";
import { createShippingZoneSchema } from "@/lib/validators/shipping_zone/create";
import { updateShippingZoneSchema } from "@/lib/validators/shipping_zone/update";
import { createPromoCodeSchema } from "@/lib/validators/promo/create";
import { getLoginAuthBannerMessage } from "@/lib/auth/login-banner";

describe("shipping zone fee is required", () => {
  it("rejects a missing fee with a clear message", () => {
    const r = createShippingZoneSchema.safeParse({ name: "Beirut", fee: null });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.message).toMatch(/enter 0 for free shipping/i);
  });

  it("accepts 0 as free shipping", () => {
    expect(createShippingZoneSchema.safeParse({ name: "Beirut", fee: 0 }).success).toBe(true);
    expect(
      updateShippingZoneSchema.safeParse({
        id: "8b0e8a6b-6f0a-4f3a-9d36-1d2f4b7c9a10",
        name: "Beirut",
        fee: 0,
      }).success,
    ).toBe(true);
  });
});

describe("promo per-customer limit", () => {
  const base = { code: "WELCOME", discount_type: "percentage" as const, discount_value: 10 };

  it("is optional", () => {
    expect(createPromoCodeSchema.safeParse(base).success).toBe(true);
    expect(createPromoCodeSchema.safeParse({ ...base, max_uses_per_customer: null }).success).toBe(true);
  });

  it("must be a whole number of at least 1", () => {
    expect(createPromoCodeSchema.safeParse({ ...base, max_uses_per_customer: 1 }).success).toBe(true);
    expect(createPromoCodeSchema.safeParse({ ...base, max_uses_per_customer: 0 }).success).toBe(false);
    expect(createPromoCodeSchema.safeParse({ ...base, max_uses_per_customer: 1.5 }).success).toBe(false);
  });
});

describe("login banner", () => {
  it("explains a returning email-change link", () => {
    expect(getLoginAuthBannerMessage({ reason: "email_change" })).toMatch(/new email address/);
  });
});

import { describe, expect, it } from "vitest";
import { addProductImageSchema } from "@/lib/validators/product_image/create";

const productId = "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11";

describe("addProductImageSchema", () => {
  it("accepts product_id only (a general photo)", () => {
    const result = addProductImageSchema.safeParse({ product_id: productId });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.color).toBeNull();
    }
  });

  it("accepts an optional color", () => {
    const result = addProductImageSchema.safeParse({
      product_id: productId,
      color: " #EF4444 ",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.color).toBe("#EF4444");
    }
  });

  it("treats an empty color as a general photo", () => {
    const result = addProductImageSchema.safeParse({ product_id: productId, color: "" });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.color).toBeNull();
    }
  });

  it("rejects a color that is too long", () => {
    expect(
      addProductImageSchema.safeParse({ product_id: productId, color: "x".repeat(31) }).success,
    ).toBe(false);
  });
});

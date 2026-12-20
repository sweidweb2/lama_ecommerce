import { describe, expect, it } from "vitest";
import {
  resolveEditionPrice,
  resolveVariantUnitPrice,
} from "@/lib/pricing/variant-price";
import { editionSkuCode, skuForEdition } from "@/lib/products/edition-sku";
import { formatVariantLabel } from "@/lib/products/variant-label";
import {
  createProductEditionSchema,
  updateProductEditionSchema,
} from "@/lib/validators/product_edition/base";

describe("resolveVariantUnitPrice (same rule as process_checkout)", () => {
  it("uses the variant override first", () => {
    expect(
      resolveVariantUnitPrice({ priceOverride: 10, editionPrice: 60, basePrice: 100 }),
    ).toBe(10);
  });

  it("falls back to the edition price", () => {
    expect(
      resolveVariantUnitPrice({ priceOverride: null, editionPrice: "60.50", basePrice: 100 }),
    ).toBe(60.5);
  });

  it("falls back to the base price when there is no edition price", () => {
    expect(
      resolveVariantUnitPrice({ priceOverride: undefined, editionPrice: null, basePrice: "100" }),
    ).toBe(100);
  });

  it("keeps a zero override (free) instead of skipping it", () => {
    expect(
      resolveVariantUnitPrice({ priceOverride: 0, editionPrice: 60, basePrice: 100 }),
    ).toBe(0);
  });

  it("edition price falls back to base", () => {
    expect(resolveEditionPrice(null, 100)).toBe(100);
    expect(resolveEditionPrice(75, 100)).toBe(75);
  });
});

describe("edition SKU suffix", () => {
  it("builds a readable code", () => {
    expect(editionSkuCode("Copy A")).toBe("COPY-A");
    expect(editionSkuCode("  Original ")).toBe("ORIGINAL");
    expect(editionSkuCode("Édition spéciale")).toBe("EDITION-SPECIALE");
    expect(editionSkuCode("***")).toBe("ED");
  });

  it("keeps the SKU as typed for a single edition", () => {
    expect(skuForEdition("BAG-RED-M", "Original", 1)).toBe("BAG-RED-M");
  });

  it("adds the edition code when created for several editions", () => {
    expect(skuForEdition("BAG-RED-M", "Copy A", 2)).toBe("BAG-RED-M-COPY-A");
  });

  it("returns null when no SKU was given", () => {
    expect(skuForEdition("  ", "Copy A", 2)).toBeNull();
    expect(skuForEdition(null, "Copy A", 2)).toBeNull();
  });

  it("never exceeds 255 characters", () => {
    expect(skuForEdition("X".repeat(300), "Copy A", 2)?.length).toBe(255);
  });
});

describe("formatVariantLabel", () => {
  it("puts the edition first", () => {
    expect(
      formatVariantLabel({ edition: "Copy A", color: "Red", size: "M", material: "Leather" }),
    ).toBe("Copy A · Red / M / Leather");
  });

  it("works without an edition or attributes", () => {
    expect(formatVariantLabel({ color: "Red", size: "M" })).toBe("Red / M");
    expect(formatVariantLabel({ edition: "Original" })).toBe("Original");
    expect(formatVariantLabel({})).toBe("");
  });
});

describe("product edition validators", () => {
  const productId = "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11";

  it("accepts a minimal edition and normalizes empty values", () => {
    const parsed = createProductEditionSchema.parse({
      product_id: productId,
      name: "  Original ",
      price: null,
    });
    expect(parsed).toMatchObject({
      name: "Original",
      price: null,
      sort_order: 0,
    });
  });

  it("rejects a blank name and a negative price", () => {
    expect(
      createProductEditionSchema.safeParse({ product_id: productId, name: "  " }).success,
    ).toBe(false);
    expect(
      createProductEditionSchema.safeParse({ product_id: productId, name: "A", price: -1 })
        .success,
    ).toBe(false);
  });

  it("rejects a non-numeric price (NaN from an empty form field)", () => {
    expect(
      createProductEditionSchema.safeParse({ product_id: productId, name: "A", price: NaN })
        .success,
    ).toBe(false);
  });

  it("partial update leaves missing keys undefined", () => {
    const parsed = updateProductEditionSchema.parse({ name: "Copy A" });
    expect(parsed.price).toBeUndefined();
    expect(parsed.sort_order).toBeUndefined();
  });
});

describe("variant combinations", () => {
  it("builds every edition x color x size x material combination", async () => {
    const { buildVariantCombinations } = await import("@/lib/products/variant-combinations");
    const combos = buildVariantCombinations({
      editionIds: ["e1", "e2"],
      colors: ["#EF4444", "#3B82F6"],
      sizes: ["S", "M"],
      materials: ["Cotton"],
    });
    expect(combos).toHaveLength(8);
    expect(combos[0]).toEqual({ edition_id: "e1", color: "#EF4444", size: "S", material: "Cotton" });
    expect(combos[7]).toEqual({ edition_id: "e2", color: "#3B82F6", size: "M", material: "Cotton" });
  });

  it("uses no edition for a product without editions", async () => {
    const { buildVariantCombinations } = await import("@/lib/products/variant-combinations");
    const combos = buildVariantCombinations({
      editionIds: [null],
      colors: ["#EF4444"],
      sizes: ["M"],
      materials: ["Cotton"],
    });
    expect(combos).toEqual([{ edition_id: null, color: "#EF4444", size: "M", material: "Cotton" }]);
  });

  it("keeps the first spelling of repeated values", async () => {
    const { uniqueValues } = await import("@/lib/products/variant-combinations");
    expect(uniqueValues([" M ", "m", "L", "", null, undefined, "l"])).toEqual(["M", "L"]);
  });

  it("matches a variant by edition, color, size and material", async () => {
    const { variantComboKey } = await import("@/lib/products/variant-combinations");
    const a = variantComboKey({ edition_id: "e1", color: "#EF4444", size: "M", material: "Cotton" });
    expect(a).toBe(
      variantComboKey({ edition_id: "e1", color: "#EF4444", size: "M", material: "Cotton" }),
    );
    expect(a).not.toBe(
      variantComboKey({ edition_id: "e2", color: "#EF4444", size: "M", material: "Cotton" }),
    );
  });

  it("builds a readable SKU from a prefix, or none without one", async () => {
    const { generatedVariantSku } = await import("@/lib/products/variant-combinations");
    expect(
      generatedVariantSku("TS", {
        editionCode: "COPY-A",
        color: "#EF4444",
        size: "M",
        material: "Cotton",
      }),
    ).toBe("TS-COPY-A-RED-M-COTTON");
    expect(
      generatedVariantSku("TS", { color: "#EF4444", size: "M", material: "Cotton" }),
    ).toBe("TS-RED-M-COTTON");
    expect(
      generatedVariantSku("  ", { color: "#EF4444", size: "M", material: "Cotton" }),
    ).toBeNull();
  });
});

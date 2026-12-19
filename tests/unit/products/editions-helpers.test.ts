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
      description: "",
      price: null,
    });
    expect(parsed).toMatchObject({
      name: "Original",
      description: null,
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
    expect(parsed.description).toBeUndefined();
  });
});

describe("main product choice helpers", () => {
  it("defaults the main name to Standard", async () => {
    const { mainEditionLabel } = await import("@/lib/products/main-edition");
    expect(mainEditionLabel(null)).toBe("Standard");
    expect(mainEditionLabel("  ")).toBe("Standard");
    expect(mainEditionLabel(" Original ")).toBe("Original");
  });

  it("names a variant by edition, main name, or nothing", async () => {
    const { variantChoiceName } = await import("@/lib/products/main-edition");
    expect(variantChoiceName("Copy A", { editions: [{ id: "e" }] })).toBe("Copy A");
    expect(
      variantChoiceName(null, { main_edition_label: "Original", editions: [{ id: "e" }] }),
    ).toBe("Original");
    expect(variantChoiceName(null, { editions: [{ id: "e" }] })).toBe("Standard");
    expect(variantChoiceName(null, { editions: [] })).toBeNull();
    expect(variantChoiceName(null, null)).toBeNull();
  });

  const product = {
    id: "p1",
    price: 100,
    main_edition_label: "Original",
    created_at: "2026-12-17T00:00:00.000Z",
    updated_at: "2026-12-17T00:00:00.000Z",
  };
  const copyA = {
    id: "e2",
    product_id: "p1",
    name: "Copy A",
    description: null,
    price: 60,
    sort_order: 0,
    created_at: product.created_at,
    updated_at: product.updated_at,
  };

  it("puts the main product first and tags its variants", async () => {
    const { buildStorefrontChoices, MAIN_EDITION_KEY } = await import(
      "@/lib/products/main-edition"
    );
    const result = buildStorefrontChoices(product, [copyA], [
      { id: "v1", edition_id: null },
      { id: "v2", edition_id: "e2" },
    ]);
    expect(result.choices.map((c) => [c.id, c.name, c.price])).toEqual([
      [MAIN_EDITION_KEY, "Original", 100],
      ["e2", "Copy A", 60],
    ]);
    expect(result.variants.map((v) => v.edition_id)).toEqual([MAIN_EDITION_KEY, "e2"]);
  });

  it("keeps the main product first even when it has no variants", async () => {
    const { buildStorefrontChoices, MAIN_EDITION_KEY } = await import(
      "@/lib/products/main-edition"
    );
    const result = buildStorefrontChoices(product, [copyA], [{ id: "v2", edition_id: "e2" }]);
    expect(result.choices.map((c) => [c.id, c.price])).toEqual([
      [MAIN_EDITION_KEY, 100],
      ["e2", 60],
    ]);
  });

  it("leaves products without editions unchanged", async () => {
    const { buildStorefrontChoices } = await import("@/lib/products/main-edition");
    const variants = [{ id: "v1", edition_id: null }];
    const result = buildStorefrontChoices(product, [], variants);
    expect(result.choices).toEqual([]);
    expect(result.variants).toBe(variants);
  });
});

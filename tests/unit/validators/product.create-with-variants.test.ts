import { describe, expect, it } from "vitest";
import { createProductWithVariantsSchema } from "@/lib/validators/product/create_with_variants";

const validProduct = {
  name: "Test Tee",
  description: "Soft cotton tee",
  slug: "test-tee",
  brand_id: null,
  category_id: null,
  sku: "TEE-001",
  price: 29.99,
  is_featured: false,
  is_trending: false,
  is_active: true,
};

const validVariant = {
  color: "#000000",
  size: "M",
  material: "Cotton",
  quantity_stock: 10,
  sku_variant: "TEE-001-BLK-M",
  price_override: null,
};

describe("createProductWithVariantsSchema", () => {
  it("accepts a product with one valid variant", () => {
    const result = createProductWithVariantsSchema.safeParse({
      ...validProduct,
      variants: [validVariant],
    });
    expect(result.success).toBe(true);
  });

  it("rejects when variants array is empty", () => {
    const result = createProductWithVariantsSchema.safeParse({
      ...validProduct,
      variants: [],
    });
    expect(result.success).toBe(false);
  });

  it("rejects invalid variant fields", () => {
    const result = createProductWithVariantsSchema.safeParse({
      ...validProduct,
      variants: [
        {
          ...validVariant,
          color: "",
          quantity_stock: -1,
        },
      ],
    });
    expect(result.success).toBe(false);
  });

  it("rejects duplicate color/size/material within the form", () => {
    const result = createProductWithVariantsSchema.safeParse({
      ...validProduct,
      variants: [validVariant, { ...validVariant, sku_variant: "OTHER" }],
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(
        result.error.issues.some((i) =>
          i.message.toLowerCase().includes("duplicate"),
        ),
      ).toBe(true);
    }
  });

  it("rejects duplicate variant SKUs within the form", () => {
    const result = createProductWithVariantsSchema.safeParse({
      ...validProduct,
      variants: [
        validVariant,
        {
          ...validVariant,
          size: "L",
          sku_variant: "tee-001-blk-m",
        },
      ],
    });
    expect(result.success).toBe(false);
  });

  it("normalizes empty sku_variant to null", () => {
    const result = createProductWithVariantsSchema.safeParse({
      ...validProduct,
      variants: [{ ...validVariant, sku_variant: "  " }],
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.variants[0].sku_variant).toBeNull();
    }
  });
});

describe("createProductWithVariantsSchema with editions", () => {
  const original = { key: "ed-o", name: "Original", price: null };
  const copyA = { key: "ed-a", name: "Copy A", price: 60 };

  const issuesAt = (result: ReturnType<typeof createProductWithVariantsSchema.safeParse>) =>
    result.success ? [] : result.error.issues.map((issue) => issue.path.join("."));

  it("accepts editions with a variant sold in several editions", () => {
    const result = createProductWithVariantsSchema.safeParse({
      ...validProduct,
      editions: [original, copyA],
      variants: [{ ...validVariant, edition_keys: ["ed-o", "ed-a"] }],
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.editions[0].price).toBeNull();
      expect(result.data.variants[0].edition_keys).toEqual(["ed-o", "ed-a"]);
    }
  });

  it("allows the same color/size/material in different editions", () => {
    const result = createProductWithVariantsSchema.safeParse({
      ...validProduct,
      editions: [original, copyA],
      variants: [
        { ...validVariant, sku_variant: null, edition_keys: ["ed-o"] },
        { ...validVariant, sku_variant: null, edition_keys: ["ed-a"] },
      ],
    });
    expect(result.success).toBe(true);
  });

  it("rejects the same combination twice in one edition", () => {
    const result = createProductWithVariantsSchema.safeParse({
      ...validProduct,
      editions: [original, copyA],
      variants: [
        { ...validVariant, sku_variant: null, edition_keys: ["ed-o", "ed-a"] },
        { ...validVariant, sku_variant: null, edition_keys: ["ed-a"] },
      ],
    });
    expect(issuesAt(result)).toContain("variants.1.color");
  });

  it("requires every variant to pick an edition when there are editions", () => {
    const result = createProductWithVariantsSchema.safeParse({
      ...validProduct,
      editions: [copyA],
      variants: [{ ...validVariant, edition_keys: [] }],
    });
    expect(issuesAt(result)).toContain("variants.0.edition_keys");
  });

  it("rejects the old main-product option and unknown editions", () => {
    for (const keys of [["main"], ["ed-missing"]]) {
      const result = createProductWithVariantsSchema.safeParse({
        ...validProduct,
        editions: [copyA],
        variants: [{ ...validVariant, edition_keys: keys }],
      });
      expect(issuesAt(result)).toContain("variants.0.edition_keys");
    }
  });

  it("rejects duplicate edition names", () => {
    const result = createProductWithVariantsSchema.safeParse({
      ...validProduct,
      editions: [original, copyA, { ...copyA, key: "ed-c", name: "copy a" }],
      variants: [{ ...validVariant, edition_keys: ["ed-o"] }],
    });
    expect(issuesAt(result)).toContain("editions.2.name");
  });

  it("needs confirmation for a free edition", () => {
    const base = {
      ...validProduct,
      variants: [{ ...validVariant, edition_keys: ["ed-a"] }],
    };
    expect(
      createProductWithVariantsSchema.safeParse({ ...base, editions: [{ ...copyA, price: 0 }] })
        .success,
    ).toBe(false);
    expect(
      createProductWithVariantsSchema.safeParse({
        ...base,
        editions: [{ ...copyA, price: 0, allow_free: true }],
      }).success,
    ).toBe(true);
  });

  it("without editions rejects edition options", () => {
    expect(
      createProductWithVariantsSchema.safeParse({
        ...validProduct,
        variants: [{ ...validVariant, edition_keys: [] }],
      }).success,
    ).toBe(true);
    const result = createProductWithVariantsSchema.safeParse({
      ...validProduct,
      variants: [{ ...validVariant, edition_keys: ["ed-a"] }],
    });
    expect(issuesAt(result)).toContain("variants.0.edition_keys");
  });
});

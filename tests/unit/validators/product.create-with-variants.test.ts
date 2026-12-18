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
  const copyA = { key: "ed-a", name: "Copy A", description: null, price: 60 };
  const copyB = { key: "ed-b", name: "Copy B", price: null };

  const issuesAt = (result: ReturnType<typeof createProductWithVariantsSchema.safeParse>) =>
    result.success ? [] : result.error.issues.map((issue) => issue.path.join("."));

  it("accepts editions with variants sold as several options", () => {
    const result = createProductWithVariantsSchema.safeParse({
      ...validProduct,
      main_edition_label: "Original",
      editions: [copyA, copyB],
      variants: [{ ...validVariant, edition_keys: ["main", "ed-a"] }],
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.editions[1].price).toBeNull();
      expect(result.data.variants[0].edition_keys).toEqual(["main", "ed-a"]);
    }
  });

  it("allows the same color/size/material in different options", () => {
    const result = createProductWithVariantsSchema.safeParse({
      ...validProduct,
      editions: [copyA],
      variants: [
        { ...validVariant, sku_variant: null, edition_keys: ["main"] },
        { ...validVariant, sku_variant: null, edition_keys: ["ed-a"] },
      ],
    });
    expect(result.success).toBe(true);
  });

  it("rejects the same combination twice in one option", () => {
    const result = createProductWithVariantsSchema.safeParse({
      ...validProduct,
      editions: [copyA],
      variants: [
        { ...validVariant, sku_variant: null, edition_keys: ["main", "ed-a"] },
        { ...validVariant, sku_variant: null, edition_keys: ["ed-a"] },
      ],
    });
    expect(issuesAt(result)).toContain("variants.1.color");
  });

  it("requires every variant to pick an option when there are editions", () => {
    const result = createProductWithVariantsSchema.safeParse({
      ...validProduct,
      editions: [copyA],
      variants: [{ ...validVariant, edition_keys: [] }],
    });
    expect(issuesAt(result)).toContain("variants.0.edition_keys");
  });

  it("rejects an option that is not one of the editions", () => {
    const result = createProductWithVariantsSchema.safeParse({
      ...validProduct,
      editions: [copyA],
      variants: [{ ...validVariant, edition_keys: ["ed-missing"] }],
    });
    expect(issuesAt(result)).toContain("variants.0.edition_keys");
  });

  it("rejects duplicate edition names and a name equal to the main product", () => {
    const result = createProductWithVariantsSchema.safeParse({
      ...validProduct,
      main_edition_label: "Original",
      editions: [
        { ...copyA, name: "Original" },
        copyB,
        { ...copyB, key: "ed-c", name: "copy b" },
      ],
      variants: [{ ...validVariant, edition_keys: ["main"] }],
    });
    const paths = issuesAt(result);
    expect(paths).toContain("editions.0.name");
    expect(paths).toContain("editions.2.name");
  });

  it("needs confirmation for a free edition", () => {
    const base = {
      ...validProduct,
      variants: [{ ...validVariant, edition_keys: ["main"] }],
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

  it("without editions ignores the main option and rejects edition options", () => {
    expect(
      createProductWithVariantsSchema.safeParse({
        ...validProduct,
        variants: [{ ...validVariant, edition_keys: ["main"] }],
      }).success,
    ).toBe(true);
    const result = createProductWithVariantsSchema.safeParse({
      ...validProduct,
      variants: [{ ...validVariant, edition_keys: ["ed-a"] }],
    });
    expect(issuesAt(result)).toContain("variants.0.edition_keys");
  });
});

import { describe, expect, it } from "vitest";
import { editionSkuCodes, skuForEdition } from "@/lib/products/edition-sku";
import { buildStorefrontChoices } from "@/lib/products/editions";
import { suggestSkuForMove } from "@/lib/products/variant-move";
import {
  displayColorName,
  formatVariantDisplayLabel,
} from "@/lib/products/variant-label";
import {
  createProductEditionSchema,
  updateProductEditionSchema,
} from "@/lib/validators/product_edition/base";

const productId = "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11";

describe("edition SKU codes are unique per product", () => {
  it("gives names without English letters a numbered code", () => {
    const codes = editionSkuCodes([
      { id: "e1", name: "أصلي" },
      { id: "e2", name: "نسخة أ" },
    ]);
    expect(codes.get("e1")).toBe("ED1");
    expect(codes.get("e2")).toBe("ED2");
  });

  it("numbers names that give the same code", () => {
    const codes = editionSkuCodes([
      { id: "e1", name: "Copy A" },
      { id: "e2", name: "Copy-A" },
      { id: "e3", name: "Original" },
    ]);
    expect(codes.get("e1")).toBe("ED1");
    expect(codes.get("e2")).toBe("ED2");
    expect(codes.get("e3")).toBe("ORIGINAL");
  });

  it("never reuses a code another edition already has", () => {
    const codes = editionSkuCodes([
      { id: "e1", name: "Ed 2" }, // natural code "ED-2"
      { id: "e2", name: "***" },
      { id: "e3", name: "ED2" }, // natural code "ED2"
    ]);
    const values = Array.from(codes.values());
    expect(new Set(values).size).toBe(values.length);
    expect(codes.get("e3")).toBe("ED2");
    expect(codes.get("e2")).not.toBe("ED2");
  });

  it("uses the product-wide code as the SKU suffix", () => {
    const codes = editionSkuCodes([{ id: "e1", name: "أصلي" }, { id: "e2", name: "نسخة أ" }]);
    expect(skuForEdition("TS-RED", "أصلي", 2, codes.get("e1"))).toBe("TS-RED-ED1");
    expect(skuForEdition("TS-RED", "نسخة أ", 2, codes.get("e2"))).toBe("TS-RED-ED2");
  });
});

describe("storefront choices", () => {
  const edition = (id: string, name: string, extra: { is_hidden?: boolean } = {}) => ({
    id,
    product_id: "p1",
    name,
    price: 60,
    sort_order: 0,
    ...extra,
  });

  it("shows editions with no variants (with their price, not buyable)", () => {
    const result = buildStorefrontChoices(
      [edition("e1", "Original"), edition("e2", "Copy A")],
      [{ id: "v1", edition_id: "e1" }],
    );
    expect(result.choices.map((c) => c.id)).toEqual(["e1", "e2"]);
    expect(result.variants.some((v) => v.edition_id === "e2")).toBe(false);
  });

  it("shows editions even when no variant exists at all", () => {
    const result = buildStorefrontChoices([edition("e1", "Original"), edition("e2", "Copy A")], []);
    expect(result.choices.map((c) => c.id)).toEqual(["e1", "e2"]);
    expect(result.variants).toEqual([]);
  });

  it("has no extra main-product choice: editions are the only choices", () => {
    const result = buildStorefrontChoices(
      [edition("e1", "Original"), edition("e2", "Copy A")],
      [
        { id: "v1", edition_id: "e1" },
        { id: "v2", edition_id: "e2" },
      ],
    );
    expect(result.choices.map((c) => c.name)).toEqual(["Original", "Copy A"]);
    expect(result.variants.map((v) => v.edition_id)).toEqual(["e1", "e2"]);
  });

  it("leaves out hidden editions and their variants", () => {
    const result = buildStorefrontChoices(
      [edition("e1", "Original"), edition("e2", "Copy A", { is_hidden: true })],
      [
        { id: "v1", edition_id: "e1" },
        { id: "v2", edition_id: "e2" },
      ],
    );
    expect(result.choices.map((c) => c.id)).toEqual(["e1"]);
    expect(result.variants.map((v) => v.id)).toEqual(["v1"]);
  });

  it("leaves products without editions unchanged", () => {
    const variants = [{ id: "v1", edition_id: null }];
    const result = buildStorefrontChoices([], variants);
    expect(result.choices).toEqual([]);
    expect(result.variants).toBe(variants);
  });
});

describe("SKU suggestion when a variant moves", () => {
  const editions = [
    { id: "e2", name: "Copy A" },
    { id: "e3", name: "Copy B" },
  ];

  it("adds the suffix when the SKU has none yet", () => {
    expect(suggestSkuForMove("TS-RED", null, "e2", editions)).toBe("TS-RED-COPY-A");
    expect(suggestSkuForMove("TS-RED", "e3", "e2", editions)).toBe("TS-RED-COPY-A");
  });

  it("swaps the suffix between editions", () => {
    expect(suggestSkuForMove("TS-RED-COPY-A", "e2", "e3", editions)).toBe("TS-RED-COPY-B");
  });

  it("suggests nothing without a SKU or without a move", () => {
    expect(suggestSkuForMove("", "e2", "e3", editions)).toBeNull();
    expect(suggestSkuForMove("TS-RED-COPY-A", "e2", "e2", editions)).toBeNull();
    expect(suggestSkuForMove("TS-RED", null, "unknown", editions)).toBeNull();
  });
});

describe("colors are shown by name", () => {
  it("names a stored HEX color", () => {
    expect(displayColorName("#FF0000")).toBe("Red");
    expect(displayColorName("Navy")).toBe("Navy");
    expect(displayColorName(null)).toBeNull();
    expect(displayColorName("  ")).toBeNull();
  });

  it("builds a variant line with the color name", () => {
    expect(
      formatVariantDisplayLabel({ edition: "Copy A", color: "#FF0000", size: "M", material: null }),
    ).toBe("Copy A · Red / M");
  });
});

describe("free edition price needs confirming", () => {
  it("refuses a price of 0 without confirmation", () => {
    const create = createProductEditionSchema.safeParse({
      product_id: productId,
      name: "Copy A",
      price: 0,
    });
    expect(create.success).toBe(false);
    expect(updateProductEditionSchema.safeParse({ price: 0 }).success).toBe(false);
  });

  it("accepts a confirmed price of 0, an empty price, or a real price", () => {
    expect(
      createProductEditionSchema.safeParse({
        product_id: productId,
        name: "Copy A",
        price: 0,
        allow_free: true,
      }).success,
    ).toBe(true);
    expect(updateProductEditionSchema.safeParse({ price: null }).success).toBe(true);
    expect(updateProductEditionSchema.safeParse({ price: 25 }).success).toBe(true);
  });
});

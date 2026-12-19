import { describe, expect, it } from "vitest";
import { editionSkuCodes, skuForEdition } from "@/lib/products/edition-sku";
import { buildStorefrontChoices, MAIN_EDITION_KEY } from "@/lib/products/main-edition";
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
  const product = {
    id: "p1",
    price: 100,
    main_edition_label: "Original",
    created_at: "2026-12-17T00:00:00.000Z",
    updated_at: "2026-12-17T00:00:00.000Z",
  };
  const edition = (id: string, name: string, extra: { is_hidden?: boolean } = {}) => ({
    id,
    product_id: "p1",
    name,
    description: null,
    price: 60,
    sort_order: 0,
    created_at: product.created_at,
    updated_at: product.updated_at,
    ...extra,
  });

  it("shows editions with no variants (with their price, not buyable)", () => {
    const result = buildStorefrontChoices(
      product,
      [edition("e2", "Copy A"), edition("e3", "Copy B")],
      [
        { id: "v1", edition_id: null },
        { id: "v2", edition_id: "e2" },
      ],
    );
    expect(result.choices.map((c) => c.id)).toEqual([MAIN_EDITION_KEY, "e2", "e3"]);
    expect(result.variants.some((v) => v.edition_id === "e3")).toBe(false);
  });

  it("shows editions even when no variant exists at all", () => {
    const result = buildStorefrontChoices(
      product,
      [edition("e2", "Copy A"), edition("e3", "Copy B")],
      [],
    );
    expect(result.choices.map((c) => c.id)).toEqual([MAIN_EDITION_KEY, "e2", "e3"]);
    expect(result.variants).toEqual([]);
  });

  it("leaves out hidden editions and their variants", () => {
    const result = buildStorefrontChoices(
      product,
      [edition("e2", "Copy A", { is_hidden: true }), edition("e3", "Copy B")],
      [
        { id: "v1", edition_id: null },
        { id: "v2", edition_id: "e2" },
        { id: "v3", edition_id: "e3" },
      ],
    );
    expect(result.choices.map((c) => c.id)).toEqual([MAIN_EDITION_KEY, "e3"]);
    expect(result.variants.map((v) => v.id)).toEqual(["v1", "v3"]);
  });

  it("shows no picker when every edition is hidden", () => {
    const result = buildStorefrontChoices(
      product,
      [edition("e2", "Copy A", { is_hidden: true })],
      [
        { id: "v1", edition_id: null },
        { id: "v2", edition_id: "e2" },
      ],
    );
    expect(result.choices).toEqual([]);
    expect(result.variants).toEqual([{ id: "v1", edition_id: null }]);
  });
});

describe("SKU suggestion when a variant moves", () => {
  const editions = [
    { id: "e2", name: "Copy A" },
    { id: "e3", name: "Copy B" },
  ];

  it("drops the edition suffix when moving to the main product", () => {
    expect(suggestSkuForMove("TS-RED-COPY-A", "e2", MAIN_EDITION_KEY, editions)).toBe("TS-RED");
  });

  it("adds the suffix when moving from the main product", () => {
    expect(suggestSkuForMove("TS-RED", MAIN_EDITION_KEY, "e2", editions)).toBe("TS-RED-COPY-A");
  });

  it("swaps the suffix between editions", () => {
    expect(suggestSkuForMove("TS-RED-COPY-A", "e2", "e3", editions)).toBe("TS-RED-COPY-B");
  });

  it("suggests nothing without a SKU or without a move", () => {
    expect(suggestSkuForMove("", "e2", "e3", editions)).toBeNull();
    expect(suggestSkuForMove("TS-RED-COPY-A", "e2", "e2", editions)).toBeNull();
    expect(suggestSkuForMove("CUSTOM", "e2", MAIN_EDITION_KEY, editions)).toBeNull();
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

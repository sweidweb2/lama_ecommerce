import { beforeEach, describe, expect, it, vi } from "vitest";
import { adminProfile } from "../helpers/mocks";

const requireAdmin = vi.fn();
const createProductVariants = vi.fn();
const createProductVariant = vi.fn();
const getProductVariantsByProductId = vi.fn();
const getProductVariantById = vi.fn();
const updateProductVariant = vi.fn();
const getProductEditionsByProductId = vi.fn();
const getProductEditionById = vi.fn();
const countVariantsForEdition = vi.fn();
const deleteProductEdition = vi.fn();
const createProductEdition = vi.fn();
const getProductById = vi.fn();
const updateProductEdition = vi.fn();
const getTakenVariantSkus = vi.fn();

vi.mock("@/lib/auth/require-admin", () => ({
  requireAdmin: (...args: unknown[]) => requireAdmin(...args),
}));

vi.mock("@/repositories/product_variant.repository", () => ({
  createProductVariant: (...args: unknown[]) => createProductVariant(...args),
  createProductVariants: (...args: unknown[]) => createProductVariants(...args),
  updateProductVariant: (...args: unknown[]) => updateProductVariant(...args),
  hardDeleteProductVariant: vi.fn(),
  getProductVariantById: (...args: unknown[]) => getProductVariantById(...args),
  getProductVariantsByProductId: (...args: unknown[]) =>
    getProductVariantsByProductId(...args),
  getProductVariantsByProductIds: vi.fn(),
  getVariantOrderedQuantity: vi.fn(),
  getVariantCartReservedQuantity: vi.fn(),
  getTakenVariantSkus: (...args: unknown[]) => getTakenVariantSkus(...args),
}));

vi.mock("@/repositories/product_edition.repository", () => ({
  getProductEditionsByProductId: (...args: unknown[]) =>
    getProductEditionsByProductId(...args),
  getProductEditionsByProductIdOrThrow: (...args: unknown[]) =>
    getProductEditionsByProductId(...args),
  getProductEditionsByProductIds: vi.fn(),
  getProductEditionById: (...args: unknown[]) => getProductEditionById(...args),
  countVariantsForEdition: (...args: unknown[]) => countVariantsForEdition(...args),
  deleteProductEdition: (...args: unknown[]) => deleteProductEdition(...args),
  createProductEdition: (...args: unknown[]) => createProductEdition(...args),
  updateProductEdition: (...args: unknown[]) => updateProductEdition(...args),
}));

vi.mock("@/repositories/product.repository", () => ({
  getProductById: (...args: unknown[]) => getProductById(...args),
}));

const productId = "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11";
const original = {
  id: "e1eebc99-9c0b-4ef8-bb6d-6bb9bd380a01",
  product_id: productId,
  name: "Original",
  description: "Real leather",
  price: 150,
  sort_order: 0,
  is_hidden: false,
  created_at: "2026-12-17T00:00:00.000Z",
  updated_at: "2026-12-17T00:00:00.000Z",
};
const copyA = { ...original, id: "e1eebc99-9c0b-4ef8-bb6d-6bb9bd380a02", name: "Copy A", price: 60 };

const input = {
  product_id: productId,
  color: "#FF0000",
  size: "M",
  material: "Leather",
  quantity_stock: 4,
  sku_variant: "BAG-RED-M",
  price_override: null,
};

describe("variants per edition", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAdmin.mockResolvedValue(adminProfile);
    getProductVariantsByProductId.mockResolvedValue([]);
    getTakenVariantSkus.mockResolvedValue([]);
    createProductVariants.mockImplementation(async (rows: unknown[]) =>
      rows.map((row, i) => ({ id: `v${i}`, ...(row as object) })),
    );
  });

  it("product without editions creates one row with no edition", async () => {
    getProductEditionsByProductId.mockResolvedValue([]);
    const { createProductVariantForEditionsService } = await import(
      "@/services/product_variant.service"
    );
    const rows = await createProductVariantForEditionsService(input, []);
    expect(rows).toHaveLength(1);
    expect(createProductVariants.mock.calls[0][0][0]).toMatchObject({
      edition_id: null,
      sku_variant: "BAG-RED-M",
    });
  });

  it("refuses editions on a product without editions", async () => {
    getProductEditionsByProductId.mockResolvedValue([]);
    const { createProductVariantForEditionsService } = await import(
      "@/services/product_variant.service"
    );
    await expect(
      createProductVariantForEditionsService(input, [original.id]),
    ).rejects.toThrow("does not belong to this product");
    expect(createProductVariants).not.toHaveBeenCalled();
  });

  it("a product with editions needs at least one edition", async () => {
    getProductEditionsByProductId.mockResolvedValue([original, copyA]);
    const { createProductVariantForEditionsService } = await import(
      "@/services/product_variant.service"
    );
    await expect(createProductVariantForEditionsService(input, [])).rejects.toThrow(
      "Choose which edition(s)",
    );
    expect(createProductVariants).not.toHaveBeenCalled();
  });

  it("refuses the old main-product key", async () => {
    getProductEditionsByProductId.mockResolvedValue([copyA]);
    const { createProductVariantForEditionsService } = await import(
      "@/services/product_variant.service"
    );
    await expect(
      createProductVariantForEditionsService(input, ["main", copyA.id]),
    ).rejects.toThrow("does not belong to this product");
    expect(createProductVariants).not.toHaveBeenCalled();
  });

  it("a single edition keeps the SKU as typed", async () => {
    getProductEditionsByProductId.mockResolvedValue([original, copyA]);
    const { createProductVariantForEditionsService } = await import(
      "@/services/product_variant.service"
    );
    await createProductVariantForEditionsService(input, [copyA.id]);
    expect(createProductVariants.mock.calls[0][0]).toEqual([
      expect.objectContaining({ edition_id: copyA.id, sku_variant: "BAG-RED-M" }),
    ]);
  });

  it("creates one row per edition with its own SKU suffix and stock", async () => {
    getProductEditionsByProductId.mockResolvedValue([original, copyA]);
    const { createProductVariantForEditionsService } = await import(
      "@/services/product_variant.service"
    );
    const rows = await createProductVariantForEditionsService(input, [
      original.id,
      copyA.id,
      copyA.id, // duplicate id is ignored
    ]);
    expect(rows).toHaveLength(2);
    const inserted = createProductVariants.mock.calls[0][0];
    expect(inserted).toEqual([
      expect.objectContaining({
        edition_id: original.id,
        sku_variant: "BAG-RED-M-ORIGINAL",
        quantity_stock: 4,
      }),
      expect.objectContaining({
        edition_id: copyA.id,
        sku_variant: "BAG-RED-M-COPY-A",
        quantity_stock: 4,
      }),
    ]);
  });

  it("rejects an edition of another product", async () => {
    getProductEditionsByProductId.mockResolvedValue([original]);
    const { createProductVariantForEditionsService } = await import(
      "@/services/product_variant.service"
    );
    await expect(
      createProductVariantForEditionsService(input, [copyA.id]),
    ).rejects.toThrow("does not belong to this product");
  });

  it("names the editions that already have this combination", async () => {
    getProductEditionsByProductId.mockResolvedValue([original, copyA]);
    getProductVariantsByProductId.mockResolvedValue([
      {
        id: "existing",
        product_id: productId,
        edition_id: copyA.id,
        color: "#FF0000",
        size: "M",
        material: "Leather",
      },
    ]);
    const { createProductVariantForEditionsService } = await import(
      "@/services/product_variant.service"
    );
    await expect(
      createProductVariantForEditionsService(input, [original.id, copyA.id]),
    ).rejects.toThrow("already exists for: Copy A");
    expect(createProductVariants).not.toHaveBeenCalled();
  });

  it("update refuses to take a variant out of its edition while the product has editions", async () => {
    getProductEditionsByProductId.mockResolvedValue([original]);
    getProductVariantById.mockResolvedValue({ id: "v1", product_id: productId });
    const { updateProductVariantService } = await import(
      "@/services/product_variant.service"
    );
    await expect(
      updateProductVariantService("v1", { edition_id: null }),
    ).rejects.toThrow("Choose which edition(s)");
    expect(updateProductVariant).not.toHaveBeenCalled();
  });

  it("update allows no edition on a product without editions", async () => {
    getProductEditionsByProductId.mockResolvedValue([]);
    getProductVariantById.mockResolvedValue({ id: "v1", product_id: productId });
    updateProductVariant.mockResolvedValue({ id: "v1", edition_id: null });
    const { updateProductVariantService } = await import(
      "@/services/product_variant.service"
    );
    await expect(
      updateProductVariantService("v1", { edition_id: null }),
    ).resolves.toMatchObject({ edition_id: null });
  });

  it("update refuses an edition of another product", async () => {
    getProductEditionsByProductId.mockResolvedValue([original]);
    getProductVariantById.mockResolvedValue({ id: "v1", product_id: productId });
    const { updateProductVariantService } = await import(
      "@/services/product_variant.service"
    );
    await expect(
      updateProductVariantService("v1", { edition_id: copyA.id }),
    ).rejects.toThrow("does not belong to this product");
    expect(updateProductVariant).not.toHaveBeenCalled();
  });

  it("update moves a variant to another edition of the same product", async () => {
    getProductEditionsByProductId.mockResolvedValue([original, copyA]);
    getProductVariantById.mockResolvedValue({ id: "v1", product_id: productId });
    updateProductVariant.mockResolvedValue({ id: "v1", edition_id: copyA.id });
    const { updateProductVariantService } = await import(
      "@/services/product_variant.service"
    );
    await expect(
      updateProductVariantService("v1", { edition_id: copyA.id }),
    ).resolves.toMatchObject({ edition_id: copyA.id });
  });
});

describe("product_edition.service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAdmin.mockResolvedValue(adminProfile);
  });

  it("rejects non-admins", async () => {
    requireAdmin.mockRejectedValue(new Error("Unauthorized"));
    const { createProductEditionService } = await import(
      "@/services/product_edition.service"
    );
    await expect(
      createProductEditionService({
        product_id: productId,
        name: "Original",
        price: null,
        sort_order: 0,
      }),
    ).rejects.toThrow("Unauthorized");
    expect(createProductEdition).not.toHaveBeenCalled();
  });

  it("blocks deleting an edition that still has variants", async () => {
    getProductEditionById.mockResolvedValue(copyA);
    countVariantsForEdition.mockResolvedValue(3);
    const { deleteProductEditionService } = await import(
      "@/services/product_edition.service"
    );
    await expect(deleteProductEditionService(copyA.id)).rejects.toThrow(
      "3 variant(s) still use it",
    );
    expect(deleteProductEdition).not.toHaveBeenCalled();
  });

  it("deletes an edition without variants", async () => {
    getProductEditionById.mockResolvedValue(copyA);
    countVariantsForEdition.mockResolvedValue(0);
    const { deleteProductEditionService } = await import(
      "@/services/product_edition.service"
    );
    await expect(deleteProductEditionService(copyA.id)).resolves.toEqual({
      productId,
    });
    expect(deleteProductEdition).toHaveBeenCalledWith(copyA.id);
  });
});

describe("edition order", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAdmin.mockResolvedValue(adminProfile);
    getProductById.mockResolvedValue({ id: productId });
    createProductEdition.mockImplementation(async (row: object) => ({ id: "new", ...row }));
  });

  it("adds a new edition last", async () => {
    getProductEditionsByProductId.mockResolvedValue([original, { ...copyA, sort_order: 1 }]);
    const { createProductEditionService } = await import("@/services/product_edition.service");
    await createProductEditionService({
      product_id: productId,
      name: "Copy B",
      price: null,
      sort_order: 0,
    });
    expect(createProductEdition).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Copy B", sort_order: 2 }),
    );
  });

  it("the first edition of a product is first", async () => {
    getProductEditionsByProductId.mockResolvedValue([]);
    const { createProductEditionService } = await import("@/services/product_edition.service");
    await createProductEditionService({
      product_id: productId,
      name: "Original",
      price: null,
      sort_order: 0,
    });
    expect(createProductEdition).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Original", sort_order: 0 }),
    );
  });

  it("an edition may be named Standard or Original", async () => {
    getProductEditionsByProductId.mockResolvedValue([copyA]);
    const { createProductEditionService } = await import("@/services/product_edition.service");
    await expect(
      createProductEditionService({
        product_id: productId,
        name: "Standard",
        price: null,
        sort_order: 0,
      }),
    ).resolves.toMatchObject({ name: "Standard" });
  });

  it("reorders editions, saving only the ones that moved", async () => {
    getProductEditionsByProductId.mockResolvedValue([
      original,
      { ...copyA, sort_order: 1 },
    ]);
    const { reorderProductEditionsService } = await import("@/services/product_edition.service");
    await reorderProductEditionsService({
      product_id: productId,
      edition_ids: [copyA.id, original.id],
    });
    expect(updateProductEdition.mock.calls).toEqual([
      [copyA.id, { sort_order: 0 }],
      [original.id, { sort_order: 1 }],
    ]);
  });

  it("refuses an order that doesn't list every edition once", async () => {
    getProductEditionsByProductId.mockResolvedValue([original, copyA]);
    const { reorderProductEditionsService } = await import("@/services/product_edition.service");
    await expect(
      reorderProductEditionsService({ product_id: productId, edition_ids: [copyA.id] }),
    ).rejects.toThrow("changed meanwhile");
    await expect(
      reorderProductEditionsService({
        product_id: productId,
        edition_ids: [copyA.id, copyA.id],
      }),
    ).rejects.toThrow("changed meanwhile");
    expect(updateProductEdition).not.toHaveBeenCalled();
  });
});

describe("review fixes: SKUs, per-choice prices, hidden editions", () => {
  const arabicOriginal = { ...original, name: "أصلي" };
  const arabicCopy = { ...copyA, name: "نسخة أ" };

  beforeEach(() => {
    vi.clearAllMocks();
    requireAdmin.mockResolvedValue(adminProfile);
    getProductVariantsByProductId.mockResolvedValue([]);
    getTakenVariantSkus.mockResolvedValue([]);
    createProductVariants.mockImplementation(async (rows: unknown[]) =>
      rows.map((row, i) => ({ id: `v${i}`, ...(row as object) })),
    );
  });

  it("gives Arabic-named editions different SKU suffixes", async () => {
    getProductEditionsByProductId.mockResolvedValue([arabicOriginal, arabicCopy]);
    const { createProductVariantForEditionsService } = await import(
      "@/services/product_variant.service"
    );
    await createProductVariantForEditionsService(input, [arabicOriginal.id, arabicCopy.id]);
    expect(createProductVariants.mock.calls[0][0]).toEqual([
      expect.objectContaining({ sku_variant: "BAG-RED-M-ED1" }),
      expect.objectContaining({ sku_variant: "BAG-RED-M-ED2" }),
    ]);
  });

  it("names the SKU and edition that are already used", async () => {
    getProductEditionsByProductId.mockResolvedValue([original, copyA]);
    getTakenVariantSkus.mockResolvedValue(["BAG-RED-M-COPY-A"]);
    const { createProductVariantForEditionsService } = await import(
      "@/services/product_variant.service"
    );
    await expect(
      createProductVariantForEditionsService(input, [original.id, copyA.id]),
    ).rejects.toThrow('SKU already used by another variant: "BAG-RED-M-COPY-A" (Copy A)');
    expect(createProductVariants).not.toHaveBeenCalled();
  });

  it("keeps a special price given for the new variant", async () => {
    getProductEditionsByProductId.mockResolvedValue([copyA]);
    const { createProductVariantForEditionsService } = await import(
      "@/services/product_variant.service"
    );
    await createProductVariantForEditionsService({ ...input, price_override: 99 }, [copyA.id]);
    expect(createProductVariants.mock.calls[0][0]).toEqual([
      expect.objectContaining({ edition_id: copyA.id, price_override: 99 }),
    ]);
  });

  it("hides an edition and shows it again", async () => {
    getProductEditionById.mockResolvedValue(copyA);
    updateProductEdition.mockImplementation(async (id: string, data: object) => ({
      ...copyA,
      ...data,
      id,
    }));
    const { setProductEditionHiddenService } = await import(
      "@/services/product_edition.service"
    );
    await expect(setProductEditionHiddenService(copyA.id, true)).resolves.toMatchObject({
      is_hidden: true,
    });
    expect(updateProductEdition).toHaveBeenCalledWith(copyA.id, { is_hidden: true });

    updateProductEdition.mockClear();
    getProductEditionById.mockResolvedValue({ ...copyA, is_hidden: true });
    await setProductEditionHiddenService(copyA.id, true);
    expect(updateProductEdition).not.toHaveBeenCalled();
  });

  it("only admins can hide an edition", async () => {
    requireAdmin.mockRejectedValue(new Error("Unauthorized"));
    const { setProductEditionHiddenService } = await import(
      "@/services/product_edition.service"
    );
    await expect(setProductEditionHiddenService(copyA.id, true)).rejects.toThrow("Unauthorized");
    expect(updateProductEdition).not.toHaveBeenCalled();
  });

  it("suggests hiding when an edition with variants can't be deleted", async () => {
    getProductEditionById.mockResolvedValue(copyA);
    countVariantsForEdition.mockResolvedValue(2);
    const { deleteProductEditionService } = await import(
      "@/services/product_edition.service"
    );
    await expect(deleteProductEditionService(copyA.id)).rejects.toThrow("Hide it instead");
  });
});

describe("copy a variant to other editions", () => {
  const copyB = { ...copyA, id: "e1eebc99-9c0b-4ef8-bb6d-6bb9bd380a03", name: "Copy B", price: 50 };
  const sourceVariant = {
    id: "f1eebc99-9c0b-4ef8-bb6d-6bb9bd380b01",
    product_id: productId,
    edition_id: copyA.id,
    color: "#FF0000",
    size: "M",
    material: "Leather",
    quantity_stock: 7,
    sku_variant: "BAG-RED-M-COPY-A",
    price_override: 55,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    requireAdmin.mockResolvedValue(adminProfile);
    getProductVariantById.mockResolvedValue(sourceVariant);
    getProductVariantsByProductId.mockResolvedValue([sourceVariant]);
    getProductEditionsByProductId.mockResolvedValue([original, copyA, copyB]);
    getTakenVariantSkus.mockResolvedValue([]);
    createProductVariants.mockImplementation(async (rows: unknown[]) =>
      rows.map((row, i) => ({ id: `v${i}`, ...(row as object) })),
    );
  });

  it("adds one row per other edition with the same attributes, stock and special price", async () => {
    const { copyProductVariantToEditionsService } = await import(
      "@/services/product_variant.service"
    );
    const rows = await copyProductVariantToEditionsService(sourceVariant.id, [
      original.id,
      copyB.id,
      copyA.id, // its own edition is skipped
    ]);
    expect(rows).toHaveLength(2);
    expect(createProductVariants.mock.calls[0][0]).toEqual([
      expect.objectContaining({
        edition_id: original.id,
        color: "#FF0000",
        size: "M",
        material: "Leather",
        quantity_stock: 7,
        sku_variant: "BAG-RED-M-ORIGINAL",
        price_override: 55,
      }),
      expect.objectContaining({
        edition_id: copyB.id,
        quantity_stock: 7,
        sku_variant: "BAG-RED-M-COPY-B",
        price_override: 55,
      }),
    ]);
  });

  it("refuses when the target already has this combination and creates nothing", async () => {
    getProductVariantsByProductId.mockResolvedValue([
      sourceVariant,
      { ...sourceVariant, id: "other", edition_id: copyB.id, sku_variant: null },
    ]);
    const { copyProductVariantToEditionsService } = await import(
      "@/services/product_variant.service"
    );
    await expect(
      copyProductVariantToEditionsService(sourceVariant.id, [original.id, copyB.id]),
    ).rejects.toThrow("already exists for: Copy B");
    expect(createProductVariants).not.toHaveBeenCalled();
  });

  it("names a SKU that is already used and creates nothing", async () => {
    getTakenVariantSkus.mockResolvedValue(["BAG-RED-M-COPY-B"]);
    const { copyProductVariantToEditionsService } = await import(
      "@/services/product_variant.service"
    );
    await expect(
      copyProductVariantToEditionsService(sourceVariant.id, [copyB.id]),
    ).rejects.toThrow('"BAG-RED-M-COPY-B" (Copy B)');
    expect(createProductVariants).not.toHaveBeenCalled();
  });

  it("leaves the SKU empty when the variant has none", async () => {
    getProductVariantById.mockResolvedValue({ ...sourceVariant, sku_variant: null });
    const { copyProductVariantToEditionsService } = await import(
      "@/services/product_variant.service"
    );
    await copyProductVariantToEditionsService(sourceVariant.id, [copyB.id]);
    expect(createProductVariants.mock.calls[0][0]).toEqual([
      expect.objectContaining({ edition_id: copyB.id, sku_variant: null }),
    ]);
  });

  it("needs at least one other edition", async () => {
    const { copyProductVariantToEditionsService } = await import(
      "@/services/product_variant.service"
    );
    await expect(
      copyProductVariantToEditionsService(sourceVariant.id, [copyA.id]),
    ).rejects.toThrow("Choose at least one other edition");
  });

  it("rejects non-admins", async () => {
    requireAdmin.mockRejectedValue(new Error("Forbidden"));
    const { copyProductVariantToEditionsService } = await import(
      "@/services/product_variant.service"
    );
    await expect(
      copyProductVariantToEditionsService(sourceVariant.id, [copyB.id]),
    ).rejects.toThrow("Forbidden");
    expect(createProductVariants).not.toHaveBeenCalled();
  });
});

describe("add variants in bulk", () => {
  const generate = {
    product_id: productId,
    edition_ids: [original.id, copyA.id],
    colors: ["red", "#3b82f6"],
    sizes: ["S", "M"],
    materials: ["Leather"],
    quantity_stock: 5,
    sku_prefix: null,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    requireAdmin.mockResolvedValue(adminProfile);
    getProductEditionsByProductId.mockResolvedValue([original, copyA]);
    getProductVariantsByProductId.mockResolvedValue([]);
    getTakenVariantSkus.mockResolvedValue([]);
    createProductVariants.mockImplementation(async (rows: unknown[]) =>
      rows.map((row, i) => ({ id: `v${i}`, ...(row as object) })),
    );
  });

  it("creates every edition x color x size x material combination", async () => {
    const { generateProductVariantsService } = await import("@/services/product_variant.service");
    const result = await generateProductVariantsService(generate);
    expect(result.created).toHaveLength(8);
    expect(result.skipped).toBe(0);
    const rows = createProductVariants.mock.calls[0][0];
    expect(rows[0]).toEqual(
      expect.objectContaining({
        edition_id: original.id,
        color: "#EF4444",
        size: "S",
        material: "Leather",
        quantity_stock: 5,
        sku_variant: null,
        price_override: null,
      }),
    );
    expect(new Set(rows.map((row: { color: string }) => row.color))).toEqual(
      new Set(["#EF4444", "#3B82F6"]),
    );
  });

  it("skips combinations that already exist", async () => {
    getProductVariantsByProductId.mockResolvedValue([
      { id: "x", product_id: productId, edition_id: copyA.id, color: "#EF4444", size: "M", material: "Leather" },
    ]);
    const { generateProductVariantsService } = await import("@/services/product_variant.service");
    const result = await generateProductVariantsService(generate);
    expect(result.created).toHaveLength(7);
    expect(result.skipped).toBe(1);
  });

  it("creates nothing when every combination exists", async () => {
    const { generateProductVariantsService } = await import("@/services/product_variant.service");
    getProductVariantsByProductId.mockResolvedValue([
      { id: "x", product_id: productId, edition_id: copyA.id, color: "#EF4444", size: "M", material: "Leather" },
    ]);
    await expect(
      generateProductVariantsService({
        ...generate,
        edition_ids: [copyA.id],
        colors: ["#EF4444"],
        sizes: ["M"],
      }),
    ).resolves.toEqual({ created: [], skipped: 1 });
    expect(createProductVariants).not.toHaveBeenCalled();
  });

  it("builds SKUs from a prefix with the edition code", async () => {
    const { generateProductVariantsService } = await import("@/services/product_variant.service");
    await generateProductVariantsService({
      ...generate,
      edition_ids: [copyA.id],
      colors: ["#EF4444"],
      sizes: ["M"],
      sku_prefix: "BAG",
    });
    expect(createProductVariants.mock.calls[0][0]).toEqual([
      expect.objectContaining({ sku_variant: "BAG-COPY-A-RED-M-LEATHER" }),
    ]);
  });

  it("refuses generated SKUs that are already used", async () => {
    getTakenVariantSkus.mockResolvedValue(["BAG-COPY-A-RED-M-LEATHER"]);
    const { generateProductVariantsService } = await import("@/services/product_variant.service");
    await expect(
      generateProductVariantsService({
        ...generate,
        edition_ids: [copyA.id],
        colors: ["#EF4444"],
        sizes: ["M"],
        sku_prefix: "BAG",
      }),
    ).rejects.toThrow("SKU already used");
    expect(createProductVariants).not.toHaveBeenCalled();
  });

  it("needs an edition when the product has editions", async () => {
    const { generateProductVariantsService } = await import("@/services/product_variant.service");
    await expect(
      generateProductVariantsService({ ...generate, edition_ids: [] }),
    ).rejects.toThrow("Choose which edition(s)");
  });

  it("works for a product without editions", async () => {
    getProductEditionsByProductId.mockResolvedValue([]);
    const { generateProductVariantsService } = await import("@/services/product_variant.service");
    const result = await generateProductVariantsService({ ...generate, edition_ids: [] });
    expect(result.created).toHaveLength(4);
    expect(createProductVariants.mock.calls[0][0][0]).toMatchObject({ edition_id: null });
  });

  it("rejects non-admins", async () => {
    requireAdmin.mockRejectedValue(new Error("Forbidden"));
    const { generateProductVariantsService } = await import("@/services/product_variant.service");
    await expect(generateProductVariantsService(generate)).rejects.toThrow("Forbidden");
    expect(createProductVariants).not.toHaveBeenCalled();
  });
});

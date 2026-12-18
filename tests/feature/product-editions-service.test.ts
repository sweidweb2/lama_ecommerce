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
const updateMainEditionLabel = vi.fn();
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
  updateMainEditionLabel: (...args: unknown[]) => updateMainEditionLabel(...args),
  getMainEditionLabelsByProductIds: vi.fn(),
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

  it("nothing selected on a product with editions creates a main-product variant", async () => {
    getProductEditionsByProductId.mockResolvedValue([original, copyA]);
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

  it("creates the main product and an edition together; main keeps the SKU as typed", async () => {
    getProductEditionsByProductId.mockResolvedValue([copyA]);
    const { createProductVariantForEditionsService } = await import(
      "@/services/product_variant.service"
    );
    const rows = await createProductVariantForEditionsService(input, ["main", copyA.id]);
    expect(rows).toHaveLength(2);
    expect(createProductVariants.mock.calls[0][0]).toEqual([
      expect.objectContaining({ edition_id: null, sku_variant: "BAG-RED-M" }),
      expect.objectContaining({ edition_id: copyA.id, sku_variant: "BAG-RED-M-COPY-A" }),
    ]);
  });

  it("names the main product when it already has this combination", async () => {
    getProductEditionsByProductId.mockResolvedValue([copyA]);
    getProductVariantsByProductId.mockResolvedValue([
      {
        id: "existing",
        product_id: productId,
        edition_id: null,
        color: "#FF0000",
        size: "M",
        material: "Leather",
      },
    ]);
    const { createProductVariantForEditionsService } = await import(
      "@/services/product_variant.service"
    );
    await expect(
      createProductVariantForEditionsService(input, ["main", copyA.id]),
    ).rejects.toThrow("already exists for: the main product");
    expect(createProductVariants).not.toHaveBeenCalled();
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

  it("update moves a variant back to the main product while the product has editions", async () => {
    getProductEditionsByProductId.mockResolvedValue([original]);
    getProductVariantById.mockResolvedValue({ id: "v1", product_id: productId });
    updateProductVariant.mockResolvedValue({ id: "v1", edition_id: null });
    const { updateProductVariantService } = await import(
      "@/services/product_variant.service"
    );
    await expect(
      updateProductVariantService("v1", { edition_id: null }),
    ).resolves.toMatchObject({ edition_id: null });
    expect(updateProductVariant).toHaveBeenCalledWith(
      "v1",
      expect.objectContaining({ edition_id: null }),
    );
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
        description: null,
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

describe("main product choice name", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAdmin.mockResolvedValue(adminProfile);
    getProductById.mockResolvedValue({ id: productId, main_edition_label: null });
    getProductEditionsByProductId.mockResolvedValue([copyA]);
  });

  it("saves a name for the main product", async () => {
    const { updateMainEditionLabelService } = await import(
      "@/services/product_edition.service"
    );
    await updateMainEditionLabelService({ product_id: productId, label: "Original" });
    expect(updateMainEditionLabel).toHaveBeenCalledWith(productId, "Original");
  });

  it("refuses a main name already used by an edition", async () => {
    const { updateMainEditionLabelService } = await import(
      "@/services/product_edition.service"
    );
    await expect(
      updateMainEditionLabelService({ product_id: productId, label: " copy a " }),
    ).rejects.toThrow("already named");
    expect(updateMainEditionLabel).not.toHaveBeenCalled();
  });

  it("refuses an edition named like the main product", async () => {
    getProductById.mockResolvedValue({ id: productId, main_edition_label: "Original" });
    const { createProductEditionService } = await import(
      "@/services/product_edition.service"
    );
    await expect(
      createProductEditionService({
        product_id: productId,
        name: "original",
        description: null,
        price: null,
        sort_order: 0,
      }),
    ).rejects.toThrow("main product choice");
    expect(createProductEdition).not.toHaveBeenCalled();
  });

  it("refuses an edition named Standard while the main product has no name", async () => {
    const { createProductEditionService } = await import(
      "@/services/product_edition.service"
    );
    await expect(
      createProductEditionService({
        product_id: productId,
        name: "Standard",
        description: null,
        price: null,
        sort_order: 0,
      }),
    ).rejects.toThrow("main product choice");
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

  it("names the SKU and choice that are already used", async () => {
    getProductEditionsByProductId.mockResolvedValue([copyA]);
    getTakenVariantSkus.mockResolvedValue(["BAG-RED-M-COPY-A"]);
    const { createProductVariantForEditionsService } = await import(
      "@/services/product_variant.service"
    );
    await expect(
      createProductVariantForEditionsService(input, ["main", copyA.id]),
    ).rejects.toThrow('SKU already used by another variant: "BAG-RED-M-COPY-A" (Copy A)');
    expect(createProductVariants).not.toHaveBeenCalled();
  });

  it("gives each choice its own price override", async () => {
    getProductEditionsByProductId.mockResolvedValue([copyA]);
    const { createProductVariantForEditionsService } = await import(
      "@/services/product_variant.service"
    );
    await createProductVariantForEditionsService(
      { ...input, price_override: 999 },
      ["main", copyA.id],
      { main: 120, [copyA.id]: null },
    );
    expect(createProductVariants.mock.calls[0][0]).toEqual([
      expect.objectContaining({ edition_id: null, price_override: 120 }),
      expect.objectContaining({ edition_id: copyA.id, price_override: null }),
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

  it("adds one row per other choice with the same attributes and stock, each at its choice's price", async () => {
    const { copyProductVariantToEditionsService } = await import(
      "@/services/product_variant.service"
    );
    const rows = await copyProductVariantToEditionsService(sourceVariant.id, [
      "main",
      copyB.id,
      copyA.id, // its own edition is skipped
    ]);
    expect(rows).toHaveLength(2);
    expect(createProductVariants.mock.calls[0][0]).toEqual([
      expect.objectContaining({
        edition_id: null,
        color: "#FF0000",
        size: "M",
        material: "Leather",
        quantity_stock: 7,
        sku_variant: "BAG-RED-M",
        price_override: null,
      }),
      expect.objectContaining({
        edition_id: copyB.id,
        quantity_stock: 7,
        sku_variant: "BAG-RED-M-COPY-B",
        price_override: null,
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
      copyProductVariantToEditionsService(sourceVariant.id, ["main", copyB.id]),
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

  it("leaves the SKU empty when no distinct one can be derived", async () => {
    getProductVariantById.mockResolvedValue({ ...sourceVariant, sku_variant: "CUSTOM-1" });
    const { copyProductVariantToEditionsService } = await import(
      "@/services/product_variant.service"
    );
    await copyProductVariantToEditionsService(sourceVariant.id, ["main"]);
    expect(createProductVariants.mock.calls[0][0]).toEqual([
      expect.objectContaining({ edition_id: null, sku_variant: null }),
    ]);
  });

  it("needs at least one other choice", async () => {
    const { copyProductVariantToEditionsService } = await import(
      "@/services/product_variant.service"
    );
    await expect(
      copyProductVariantToEditionsService(sourceVariant.id, [copyA.id]),
    ).rejects.toThrow("Choose at least one other option");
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

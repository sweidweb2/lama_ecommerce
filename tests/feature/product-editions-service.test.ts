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
}));

vi.mock("@/repositories/product_edition.repository", () => ({
  getProductEditionsByProductId: (...args: unknown[]) =>
    getProductEditionsByProductId(...args),
  getProductEditionsByProductIds: vi.fn(),
  getProductEditionById: (...args: unknown[]) => getProductEditionById(...args),
  countVariantsForEdition: (...args: unknown[]) => countVariantsForEdition(...args),
  deleteProductEdition: (...args: unknown[]) => deleteProductEdition(...args),
  createProductEdition: (...args: unknown[]) => createProductEdition(...args),
  updateProductEdition: vi.fn(),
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
    ).rejects.toThrow("no editions");
    expect(createProductVariants).not.toHaveBeenCalled();
  });

  it("requires an edition when the product has editions", async () => {
    getProductEditionsByProductId.mockResolvedValue([original, copyA]);
    const { createProductVariantForEditionsService } = await import(
      "@/services/product_variant.service"
    );
    await expect(createProductVariantForEditionsService(input, [])).rejects.toThrow(
      "Choose at least one edition",
    );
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

  it("update refuses removing the edition while the product has editions", async () => {
    getProductEditionsByProductId.mockResolvedValue([original]);
    getProductVariantById.mockResolvedValue({ id: "v1", product_id: productId });
    const { updateProductVariantService } = await import(
      "@/services/product_variant.service"
    );
    await expect(
      updateProductVariantService("v1", { edition_id: null }),
    ).rejects.toThrow("Choose an edition");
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

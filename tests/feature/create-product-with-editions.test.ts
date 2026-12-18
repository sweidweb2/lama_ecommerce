import { beforeEach, describe, expect, it, vi } from "vitest";
import { adminProfile } from "../helpers/mocks";

const requireAdmin = vi.fn();
const createProductService = vi.fn();
const createProductVariantService = vi.fn();
const createProductVariantForEditionsService = vi.fn();
const createProductEditionService = vi.fn();
const updateMainEditionLabelService = vi.fn();
const uploadAndAddProductImageService = vi.fn();

vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }));
vi.mock("@/lib/cache/revalidate-catalog", () => ({ revalidateStorefrontCatalog: vi.fn() }));
vi.mock("@/lib/auth/require-admin", () => ({
  requireAdmin: (...args: unknown[]) => requireAdmin(...args),
}));
vi.mock("@/lib/utils/encryption", () => ({ encryptOrderId: (id: string) => `enc-${id}` }));
vi.mock("@/services/product.service", () => ({
  createProductService: (...args: unknown[]) => createProductService(...args),
  updateProductService: vi.fn(),
  deleteProductService: vi.fn(),
  getAdminProductsService: vi.fn(),
}));
vi.mock("@/services/product_image.service", () => ({
  uploadAndAddProductImageService: (...args: unknown[]) =>
    uploadAndAddProductImageService(...args),
  deleteProductImageService: vi.fn(),
  setPrimaryProductImageService: vi.fn(),
}));
vi.mock("@/services/product_variant.service", () => ({
  createProductVariantService: (...args: unknown[]) => createProductVariantService(...args),
  createProductVariantForEditionsService: (...args: unknown[]) =>
    createProductVariantForEditionsService(...args),
  copyProductVariantToEditionsService: vi.fn(),
  updateProductVariantService: vi.fn(),
  deleteProductVariantService: vi.fn(),
}));
vi.mock("@/services/product_edition.service", () => ({
  createProductEditionService: (...args: unknown[]) => createProductEditionService(...args),
  updateMainEditionLabelService: (...args: unknown[]) => updateMainEditionLabelService(...args),
}));

const productId = "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11";

function buildForm(extra: { editions?: unknown[]; mainLabel?: string; variants: unknown[] }) {
  const fd = new FormData();
  fd.set("name", "Bag");
  fd.set("slug", "bag");
  fd.set("price", "100");
  fd.set("is_active", "true");
  fd.set("variants", JSON.stringify(extra.variants));
  if (extra.editions) fd.set("editions", JSON.stringify(extra.editions));
  if (extra.mainLabel) fd.set("main_edition_label", extra.mainLabel);
  return fd;
}

const variant = {
  color: "#FF0000",
  size: "M",
  material: "Leather",
  quantity_stock: 3,
  sku_variant: "BAG-RED-M",
  price_override: null,
};

describe("createProductAction with editions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireAdmin.mockResolvedValue(adminProfile);
    createProductService.mockResolvedValue({ id: productId });
    createProductVariantService.mockResolvedValue({ id: "v-main" });
    let n = 0;
    createProductEditionService.mockImplementation(async (input: { name: string }) => ({
      id: `e1eebc99-9c0b-4ef8-bb6d-6bb9bd380a0${++n}`,
      name: input.name,
    }));
    createProductVariantForEditionsService.mockImplementation(
      async (_input: unknown, ids: string[]) => ids.map((_, i) => ({ id: `row-${i}` })),
    );
  });

  it("creates editions in order, then one variant per chosen option", async () => {
    const { createProductAction } = await import("@/actions/product");
    const result = await createProductAction(
      buildForm({
        mainLabel: "Original",
        editions: [
          { key: "ed-a", name: "Copy A", price: 60 },
          { key: "ed-b", name: "Copy B", price: null },
        ],
        variants: [{ ...variant, edition_keys: ["main", "ed-b"] }],
      }),
    );

    expect(result).toMatchObject({ success: true, variantsCreated: 2 });
    expect(updateMainEditionLabelService).toHaveBeenCalledWith({
      product_id: productId,
      label: "Original",
    });
    expect(createProductEditionService.mock.calls.map((c) => c[0])).toEqual([
      expect.objectContaining({ product_id: productId, name: "Copy A", price: 60, sort_order: 0 }),
      expect.objectContaining({ product_id: productId, name: "Copy B", price: null, sort_order: 1 }),
    ]);
    expect(createProductVariantForEditionsService).toHaveBeenCalledWith(
      expect.objectContaining({ product_id: productId, color: "#FF0000", sku_variant: "BAG-RED-M" }),
      ["main", "e1eebc99-9c0b-4ef8-bb6d-6bb9bd380a02"],
    );
    expect(createProductVariantService).not.toHaveBeenCalled();
  });

  it("without editions keeps creating plain variants", async () => {
    const { createProductAction } = await import("@/actions/product");
    const result = await createProductAction(buildForm({ variants: [variant] }));
    expect(result).toMatchObject({ success: true, variantsCreated: 1 });
    expect(createProductEditionService).not.toHaveBeenCalled();
    expect(createProductVariantForEditionsService).not.toHaveBeenCalled();
    expect(createProductVariantService).toHaveBeenCalledTimes(1);
  });

  it("stops before variants when an edition can't be saved and says so", async () => {
    createProductEditionService.mockRejectedValueOnce(new Error("name taken"));
    const { createProductAction } = await import("@/actions/product");
    const result = await createProductAction(
      buildForm({
        editions: [{ key: "ed-a", name: "Copy A" }],
        variants: [{ ...variant, edition_keys: ["ed-a"] }],
      }),
    );
    expect(result).toMatchObject({ success: true, variantCreateFailed: true, variantsCreated: 0 });
    expect(result.success && result.variantError).toContain("name taken");
    expect(createProductVariantForEditionsService).not.toHaveBeenCalled();
  });

  it("rejects a variant without an option before creating anything", async () => {
    const { createProductAction } = await import("@/actions/product");
    const result = await createProductAction(
      buildForm({
        editions: [{ key: "ed-a", name: "Copy A" }],
        variants: [{ ...variant, edition_keys: [] }],
      }),
    );
    expect(result.success).toBe(false);
    expect(createProductService).not.toHaveBeenCalled();
  });
});

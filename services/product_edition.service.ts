import {
  countVariantsForEdition,
  createProductEdition,
  deleteProductEdition,
  getProductEditionById,
  getProductEditionsByProductId,
  getProductEditionsByProductIdOrThrow,
  getProductEditionsByProductIds,
  getMainEditionLabelsByProductIds,
  updateMainEditionLabel,
  updateProductEdition,
} from "@/repositories/product_edition.repository";
import { getProductById } from "@/repositories/product.repository";
import { requireAdmin } from "@/lib/auth/require-admin";
import { mainEditionLabel } from "@/lib/products/main-edition";
import type {
  CreateProductEditionInput,
  MainEditionLabelInput,
  UpdateProductEditionInput,
} from "@/lib/validators/product_edition/base";
import type { ProductEdition } from "@/types/product";

function sameName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** An edition cannot share its name with the main product choice. */
function assertNotMainName(name: string, mainLabel: string | null | undefined) {
  if (sameName(name, mainEditionLabel(mainLabel))) {
    throw new Error(
      `"${name.trim()}" is already the name of the main product choice. Use another name.`,
    );
  }
}

/** Editions of a product in display order (storefront + admin). */
export async function getProductEditionsService(
  productId: string,
): Promise<ProductEdition[]> {
  return getProductEditionsByProductId(productId);
}

/**
 * Editions of a product for the storefront. Throws when they can't be loaded,
 * so the product page can ask the shopper to try again instead of showing the
 * variants of every edition mixed together.
 */
export async function getStorefrontProductEditionsService(
  productId: string,
): Promise<ProductEdition[]> {
  return getProductEditionsByProductIdOrThrow(productId);
}

/** Editions for many products (admin products table). */
export async function getProductEditionsByProductIdsService(
  productIds: string[],
): Promise<ProductEdition[]> {
  return getProductEditionsByProductIds(productIds);
}

/** Main product choice names for many products (admin lists). */
export async function getMainEditionLabelsByProductIdsService(
  productIds: string[],
): Promise<Map<string, string | null>> {
  return getMainEditionLabelsByProductIds(productIds);
}

/**
 * Create an edition (admin). Existing variants are not touched: they stay with
 * the main product, which remains a choice of its own beside the editions.
 */
export async function createProductEditionService(
  input: CreateProductEditionInput,
): Promise<ProductEdition> {
  await requireAdmin();

  const product = await getProductById(input.product_id);
  if (!product) {
    throw new Error("Product not found.");
  }
  assertNotMainName(input.name, product.main_edition_label);

  return createProductEdition({
    product_id: input.product_id,
    name: input.name,
    description: input.description ?? null,
    price: input.price ?? null,
    sort_order: input.sort_order ?? 0,
    is_hidden: input.is_hidden ?? false,
  });
}

/** Update an edition (admin). Past orders keep their snapshot. */
export async function updateProductEditionService(
  id: string,
  input: UpdateProductEditionInput,
): Promise<ProductEdition> {
  await requireAdmin();

  const existing = await getProductEditionById(id);
  if (!existing) {
    throw new Error("Edition not found.");
  }
  if (input.name !== undefined) {
    const product = await getProductById(existing.product_id);
    assertNotMainName(input.name, product?.main_edition_label);
  }

  return updateProductEdition(id, {
    name: input.name,
    description: input.description,
    price: input.price,
    sort_order: input.sort_order,
    is_hidden: input.is_hidden,
  });
}

/**
 * Hide an edition from the store, or show it again (admin). A hidden edition
 * and its variants can't be bought, but stay for order history. This is how an
 * edition that has sold is retired, since it can't be deleted.
 */
export async function setProductEditionHiddenService(
  id: string,
  hidden: boolean,
): Promise<ProductEdition> {
  await requireAdmin();

  const existing = await getProductEditionById(id);
  if (!existing) {
    throw new Error("Edition not found.");
  }
  if (existing.is_hidden === hidden) {
    return existing;
  }
  return updateProductEdition(id, { is_hidden: hidden });
}

/**
 * Delete an edition (admin). Refused while variants still use it, so stock,
 * carts and order links are never lost.
 */
export async function deleteProductEditionService(
  id: string,
): Promise<{ productId: string }> {
  await requireAdmin();

  const existing = await getProductEditionById(id);
  if (!existing) {
    throw new Error("Edition not found.");
  }

  const variantCount = await countVariantsForEdition(id);
  if (variantCount > 0) {
    throw new Error(
      `Cannot delete edition: ${variantCount} variant(s) still use it. Hide it instead to stop selling it, or move or delete those variants first.`,
    );
  }

  await deleteProductEdition(id);
  return { productId: existing.product_id };
}

/**
 * Rename the main product choice (admin), e.g. "Original". Empty resets it to
 * "Standard". It cannot match the name of one of the product's editions.
 */
export async function updateMainEditionLabelService(
  input: MainEditionLabelInput,
): Promise<void> {
  await requireAdmin();

  const product = await getProductById(input.product_id);
  if (!product) {
    throw new Error("Product not found.");
  }

  const label = mainEditionLabel(input.label);
  const editions = await getProductEditionsByProductIdOrThrow(input.product_id);
  if (editions.some((edition) => sameName(edition.name, label))) {
    throw new Error(`An edition of this product is already named "${label}".`);
  }

  await updateMainEditionLabel(input.product_id, input.label ?? null);
}

import {
  countVariantsForEdition,
  createProductEdition,
  deleteProductEdition,
  getProductEditionById,
  getProductEditionsByProductId,
  getProductEditionsByProductIdOrThrow,
  getProductEditionsByProductIds,
  updateProductEdition,
} from "@/repositories/product_edition.repository";
import { getProductById } from "@/repositories/product.repository";
import { requireAdmin } from "@/lib/auth/require-admin";
import type {
  CreateProductEditionInput,
  ReorderProductEditionsInput,
  UpdateProductEditionInput,
} from "@/lib/validators/product_edition/base";
import type { ProductEdition } from "@/types/product";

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

/**
 * Create an edition (admin), added last. When it is the product's first
 * edition, the product's existing variants are put under it, so every variant
 * of a product with editions belongs to one.
 */
export async function createProductEditionService(
  input: CreateProductEditionInput,
): Promise<ProductEdition> {
  await requireAdmin();

  const product = await getProductById(input.product_id);
  if (!product) {
    throw new Error("Product not found.");
  }

  let sortOrder = input.sort_order ?? 0;
  if (input.sort_order === undefined || input.sort_order === 0) {
    const existing = await getProductEditionsByProductIdOrThrow(input.product_id);
    if (existing.length > 0) {
      sortOrder = Math.max(sortOrder, ...existing.map((edition) => edition.sort_order + 1));
    }
  }

  return createProductEdition({
    product_id: input.product_id,
    name: input.name,
    price: input.price ?? null,
    sort_order: Math.min(sortOrder, 10000),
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

  return updateProductEdition(id, {
    name: input.name,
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
 * Set the display order of a product's editions (admin). `edition_ids` must
 * list every edition of the product exactly once.
 */
export async function reorderProductEditionsService(
  input: ReorderProductEditionsInput,
): Promise<void> {
  await requireAdmin();

  const editions = await getProductEditionsByProductIdOrThrow(input.product_id);
  const ids = new Set(input.edition_ids);
  if (
    ids.size !== input.edition_ids.length ||
    ids.size !== editions.length ||
    editions.some((edition) => !ids.has(edition.id))
  ) {
    throw new Error("The editions changed meanwhile. Reload the page and try again.");
  }

  const byId = new Map(editions.map((edition) => [edition.id, edition]));
  for (let index = 0; index < input.edition_ids.length; index += 1) {
    const edition = byId.get(input.edition_ids[index]);
    if (edition && edition.sort_order !== index) {
      await updateProductEdition(edition.id, { sort_order: index });
    }
  }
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
      `Cannot delete edition: ${variantCount} variant(s) still use it. Hide it instead to stop selling it, or delete those variants first.`,
    );
  }

  await deleteProductEdition(id);
  return { productId: existing.product_id };
}

import {
  countVariantsForEdition,
  createProductEdition,
  deleteProductEdition,
  getProductEditionById,
  getProductEditionsByProductId,
  getProductEditionsByProductIds,
  updateProductEdition,
} from "@/repositories/product_edition.repository";
import { getProductById } from "@/repositories/product.repository";
import { requireAdmin } from "@/lib/auth/require-admin";
import type {
  CreateProductEditionInput,
  UpdateProductEditionInput,
} from "@/lib/validators/product_edition/base";
import type { ProductEdition } from "@/types/product";

/** Editions of a product in display order (storefront + admin). */
export async function getProductEditionsService(
  productId: string,
): Promise<ProductEdition[]> {
  return getProductEditionsByProductId(productId);
}

/** Editions for many products (admin products table). */
export async function getProductEditionsByProductIdsService(
  productIds: string[],
): Promise<ProductEdition[]> {
  return getProductEditionsByProductIds(productIds);
}

/**
 * Create an edition (admin). If the product already has variants and this is
 * its first edition, those variants are moved under it by the database.
 */
export async function createProductEditionService(
  input: CreateProductEditionInput,
): Promise<ProductEdition> {
  await requireAdmin();

  const product = await getProductById(input.product_id);
  if (!product) {
    throw new Error("Product not found.");
  }

  return createProductEdition({
    product_id: input.product_id,
    name: input.name,
    description: input.description ?? null,
    price: input.price ?? null,
    sort_order: input.sort_order ?? 0,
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
    description: input.description,
    price: input.price,
    sort_order: input.sort_order,
  });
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
      `Cannot delete edition: ${variantCount} variant(s) still use it. Move or delete those variants first.`,
    );
  }

  await deleteProductEdition(id);
  return { productId: existing.product_id };
}

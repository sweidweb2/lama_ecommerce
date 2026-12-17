import { z } from "zod";
import {
  createProductVariant,
  createProductVariants,
  updateProductVariant,
  hardDeleteProductVariant,
  getProductVariantById,
  getProductVariantsByProductId,
  getProductVariantsByProductIds,
  getVariantOrderedQuantity,
  type CreateProductVariantInput,
  type UpdateProductVariantInput,
} from "@/repositories/product_variant.repository";
import { createProductVariantSchema } from "@/lib/validators/product_variant/create";
import { updateProductVariantSchema } from "@/lib/validators/product_variant/update";
import { canonicalizeColorForStorage } from "@/lib/constants/color-palette";
import { requireAdmin } from "@/lib/auth/require-admin";
import { getProductEditionsByProductId } from "@/repositories/product_edition.repository";
import { skuForEdition } from "@/lib/products/edition-sku";
import type { ProductEdition, ProductVariant } from "@/types/product";

function sameAttrs(
  variant: Pick<ProductVariant, "color" | "size" | "material">,
  attrs: { color: string | null; size: string | null; material: string | null },
): boolean {
  return (
    (variant.color ?? "") === (attrs.color ?? "") &&
    (variant.size ?? "") === (attrs.size ?? "") &&
    (variant.material ?? "") === (attrs.material ?? "")
  );
}

/**
 * Resolve which editions a new variant is created for.
 * - Product without editions: no edition (one row).
 * - Product with editions: at least one valid edition of this product.
 */
function resolveTargetEditions(
  editions: ProductEdition[],
  requestedIds: string[],
): Array<ProductEdition | null> {
  const ids = Array.from(new Set(requestedIds.filter(Boolean)));

  if (editions.length === 0) {
    if (ids.length > 0) {
      throw new Error("This product has no editions. Add an edition first.");
    }
    return [null];
  }

  if (ids.length === 0) {
    throw new Error("This product has editions. Choose at least one edition.");
  }

  const byId = new Map(editions.map((edition) => [edition.id, edition]));
  return ids.map((id) => {
    const edition = byId.get(id);
    if (!edition) {
      throw new Error("The selected edition does not belong to this product.");
    }
    return edition;
  });
}

/**
 * Create a new product variant (admin).
 */
export async function createProductVariantService(
  input: z.infer<typeof createProductVariantSchema>,
): Promise<ProductVariant | null> {
  await requireAdmin();

  const editions = await getProductEditionsByProductId(input.product_id);
  const [edition] = resolveTargetEditions(
    editions,
    input.edition_id ? [input.edition_id] : [],
  );

  const repoInput: CreateProductVariantInput = {
    product_id: input.product_id,
    edition_id: edition?.id ?? null,
    color: input.color
      ? canonicalizeColorForStorage(input.color)
      : null,
    size: input.size ?? null,
    material: input.material ?? null,
    quantity_stock: input.quantity_stock ?? 0,
    sku_variant: input.sku_variant ?? null,
    price_override: input.price_override ?? null,
  };

  return createProductVariant(repoInput);
}

/**
 * Create a variant for one or more editions (admin): one row per edition,
 * each with its own stock, SKU and price override. Products without editions
 * get a single row. All rows are inserted in one statement.
 */
export async function createProductVariantForEditionsService(
  input: z.infer<typeof createProductVariantSchema>,
  editionIds: string[],
): Promise<ProductVariant[]> {
  await requireAdmin();

  const [editions, existing] = await Promise.all([
    getProductEditionsByProductId(input.product_id),
    getProductVariantsByProductId(input.product_id),
  ]);

  const requested =
    editionIds.length > 0 ? editionIds : input.edition_id ? [input.edition_id] : [];
  const targets = resolveTargetEditions(editions, requested);

  const attrs = {
    color: input.color ? canonicalizeColorForStorage(input.color) : null,
    size: input.size ?? null,
    material: input.material ?? null,
  };

  const clashes = targets.filter((edition) =>
    existing.some(
      (variant) =>
        (variant.edition_id ?? null) === (edition?.id ?? null) &&
        sameAttrs(variant, attrs),
    ),
  );
  if (clashes.length > 0) {
    const names = clashes.map((edition) => edition?.name).filter(Boolean);
    throw new Error(
      names.length > 0
        ? `A variant with this color, size, and material already exists for: ${names.join(", ")}.`
        : "A variant with this color, size, and material already exists for this product.",
    );
  }

  const rows: CreateProductVariantInput[] = targets.map((edition) => ({
    product_id: input.product_id,
    edition_id: edition?.id ?? null,
    ...attrs,
    quantity_stock: input.quantity_stock ?? 0,
    sku_variant: edition
      ? skuForEdition(input.sku_variant, edition.name, targets.length)
      : (input.sku_variant ?? null),
    price_override: input.price_override ?? null,
  }));

  return createProductVariants(rows);
}

/**
 * Update an existing product variant (admin).
 * Stock may be corrected freely (including reductions after sales).
 * Cart "reserved" qty is not a hard block — abandoned carts are not inventory holds.
 */
export async function updateProductVariantService(
  id: string,
  input: z.infer<typeof updateProductVariantSchema>,
): Promise<ProductVariant> {
  await requireAdmin();

  if (!id || typeof id !== "string" || id.trim() === "") {
    throw new Error("Variant ID is required.");
  }

  const existing = await getProductVariantById(id);
  if (!existing) {
    throw new Error("Variant not found.");
  }

  if (input.edition_id !== undefined) {
    const productId = input.product_id ?? existing.product_id;
    const editions = await getProductEditionsByProductId(productId);
    if (input.edition_id === null) {
      if (editions.length > 0) {
        throw new Error("This product has editions. Choose an edition for the variant.");
      }
    } else if (!editions.some((edition) => edition.id === input.edition_id)) {
      throw new Error("The selected edition does not belong to this product.");
    }
  }

  const repoInput: UpdateProductVariantInput = {
    product_id: input.product_id,
    edition_id: input.edition_id,
    color:
      input.color === undefined
        ? undefined
        : input.color === null
          ? null
          : canonicalizeColorForStorage(input.color),
    size: input.size,
    material: input.material,
    quantity_stock: input.quantity_stock,
    sku_variant: input.sku_variant,
    price_override: input.price_override,
  };

  const updated = await updateProductVariant(id, repoInput);
  if (!updated) {
    throw new Error("Failed to update product variant.");
  }
  return updated;
}

/**
 * Get a product variant by ID.
 */
export async function getProductVariantByIdService(
  id: string,
): Promise<ProductVariant | null> {
  return getProductVariantById(id);
}

/**
 * Get all variants for a product.
 */
export async function getProductVariantsByProductIdService(
  productId: string,
): Promise<ProductVariant[]> {
  return getProductVariantsByProductId(productId);
}

/**
 * Get variants for many products (batched for admin products table).
 */
export async function getProductVariantsByProductIdsService(
  productIds: string[],
): Promise<ProductVariant[]> {
  return getProductVariantsByProductIds(productIds);
}

/**
 * Hard-delete a product variant.
 * Refuses when wishlists, cart_items, or order_items still reference it.
 */
export async function deleteProductVariantService(
  id: string,
): Promise<boolean> {
  await requireAdmin();

  if (!id || typeof id !== "string" || id.trim() === "") {
    throw new Error("Variant ID is required.");
  }

  const orderedQty = await getVariantOrderedQuantity(id);
  if (orderedQty > 0) {
    throw new Error(
      `Cannot delete variant: order history still references it (${orderedQty} unit(s) ordered).`,
    );
  }

  return hardDeleteProductVariant(id);
}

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
  getTakenVariantSkus,
  type CreateProductVariantInput,
  type UpdateProductVariantInput,
} from "@/repositories/product_variant.repository";
import { createProductVariantSchema } from "@/lib/validators/product_variant/create";
import { updateProductVariantSchema } from "@/lib/validators/product_variant/update";
import { canonicalizeColorForStorage } from "@/lib/constants/color-palette";
import { requireAdmin } from "@/lib/auth/require-admin";
import { getProductEditionsByProductIdOrThrow } from "@/repositories/product_edition.repository";
import { editionSkuCodes, skuForEdition } from "@/lib/products/edition-sku";
import { isMainEditionKey, MAIN_EDITION_KEY } from "@/lib/products/main-edition";
import { suggestSkuForMove } from "@/lib/products/variant-move";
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
 * Resolve which choices a new variant is created for. Each requested id is an
 * edition id of this product, or MAIN_EDITION_KEY for the main product
 * (edition NULL, product price). Nothing requested means the main product.
 */
function resolveTargetEditions(
  editions: ProductEdition[],
  requestedIds: string[],
): Array<ProductEdition | null> {
  const ids = Array.from(new Set(requestedIds.filter(Boolean)));
  if (ids.length === 0) return [null];

  const byId = new Map(editions.map((edition) => [edition.id, edition]));
  return ids.map((id) => {
    if (isMainEditionKey(id)) return null;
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

  const editions = await getProductEditionsByProductIdOrThrow(input.product_id);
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
 *
 * `priceOverrides` gives each choice its own override, keyed by edition id or
 * MAIN_EDITION_KEY (null = the choice's own price). A choice missing from it
 * uses `input.price_override`.
 */
export async function createProductVariantForEditionsService(
  input: z.infer<typeof createProductVariantSchema>,
  editionIds: string[],
  priceOverrides: Record<string, number | null> = {},
): Promise<ProductVariant[]> {
  await requireAdmin();

  const [editions, existing] = await Promise.all([
    getProductEditionsByProductIdOrThrow(input.product_id),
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
    const names = clashes.map((edition) => edition?.name ?? "the main product");
    throw new Error(
      editions.length > 0
        ? `A variant with this color, size, and material already exists for: ${names.join(", ")}.`
        : "A variant with this color, size, and material already exists for this product.",
    );
  }

  const skuCodes = editionSkuCodes(editions);
  const rows: CreateProductVariantInput[] = targets.map((edition) => {
    const key = edition?.id ?? MAIN_EDITION_KEY;
    return {
      product_id: input.product_id,
      edition_id: edition?.id ?? null,
      ...attrs,
      quantity_stock: input.quantity_stock ?? 0,
      sku_variant: edition
        ? skuForEdition(input.sku_variant, edition.name, targets.length, skuCodes.get(edition.id))
        : (input.sku_variant ?? null),
      price_override:
        key in priceOverrides ? priceOverrides[key] : (input.price_override ?? null),
    };
  });

  // Name the clashing SKU (and its choice) instead of a generic database error.
  const skus = rows.map((row) => row.sku_variant).filter((sku): sku is string => Boolean(sku));
  const taken = new Set(await getTakenVariantSkus(skus));
  if (taken.size > 0) {
    const clashes = rows
      .map((row, index) => ({ sku: row.sku_variant, edition: targets[index] }))
      .filter((row) => row.sku && taken.has(row.sku))
      .map((row) =>
        editions.length > 0
          ? `"${row.sku}" (${row.edition?.name ?? "the main product"})`
          : `"${row.sku}"`,
      );
    throw new Error(
      `SKU already used by another variant: ${clashes.join(", ")}. Change the SKU and try again.`,
    );
  }

  return createProductVariants(rows);
}

/**
 * Copy an existing variant into other choices (main product and/or editions).
 * A variant row belongs to one choice, so "sell this variant in edition B too"
 * means a new row per choice with the same color, size, material, stock and
 * no price override (each copy uses its choice's price).
 *
 * SKUs follow the same suffix rule as moving a variant ("TS-RED-COPY-A" ->
 * "TS-RED-COPY-B"); when no distinct SKU can be derived the copy gets none.
 * All copies are inserted together, so either every copy is created or none.
 */
export async function copyProductVariantToEditionsService(
  variantId: string,
  targetIds: string[],
): Promise<ProductVariant[]> {
  await requireAdmin();

  const source = await getProductVariantById(variantId);
  if (!source) {
    throw new Error("Variant not found.");
  }

  const [editions, existing] = await Promise.all([
    getProductEditionsByProductIdOrThrow(source.product_id),
    getProductVariantsByProductId(source.product_id),
  ]);
  if (editions.length === 0) {
    throw new Error("This product has no editions to copy the variant to.");
  }

  const sourceKey = source.edition_id ?? MAIN_EDITION_KEY;
  const requested = Array.from(new Set(targetIds.filter(Boolean))).filter(
    (id) => id !== sourceKey,
  );
  if (requested.length === 0) {
    throw new Error("Choose at least one other option to copy this variant to.");
  }
  const targets = resolveTargetEditions(editions, requested);

  const attrs = {
    color: source.color ?? null,
    size: source.size ?? null,
    material: source.material ?? null,
  };

  const clashes = targets.filter((edition) =>
    existing.some(
      (variant) =>
        (variant.edition_id ?? null) === (edition?.id ?? null) &&
        sameAttrs(variant, attrs),
    ),
  );
  if (clashes.length > 0) {
    const names = clashes.map((edition) => edition?.name ?? "the main product");
    throw new Error(
      `A variant with this color, size, and material already exists for: ${names.join(", ")}.`,
    );
  }

  const rows: CreateProductVariantInput[] = targets.map((edition) => ({
    product_id: source.product_id,
    edition_id: edition?.id ?? null,
    ...attrs,
    quantity_stock: source.quantity_stock ?? 0,
    sku_variant: suggestSkuForMove(
      source.sku_variant,
      sourceKey,
      edition?.id ?? MAIN_EDITION_KEY,
      editions,
    ),
    price_override: null,
  }));

  const skus = rows.map((row) => row.sku_variant).filter((sku): sku is string => Boolean(sku));
  const taken = new Set(await getTakenVariantSkus(skus));
  if (taken.size > 0) {
    const used = rows
      .map((row, index) => ({ sku: row.sku_variant, edition: targets[index] }))
      .filter((row) => row.sku && taken.has(row.sku))
      .map((row) => `"${row.sku}" (${row.edition?.name ?? "the main product"})`);
    throw new Error(
      `SKU already used by another variant: ${used.join(", ")}. Copy without it or change the SKU first.`,
    );
  }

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
    const editions = await getProductEditionsByProductIdOrThrow(productId);
    // NULL moves the variant to the main product, which is always allowed.
    if (
      input.edition_id !== null &&
      !editions.some((edition) => edition.id === input.edition_id)
    ) {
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

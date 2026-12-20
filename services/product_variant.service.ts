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
import { suggestSkuForMove } from "@/lib/products/variant-move";
import {
  buildVariantCombinations,
  generatedVariantSku,
  uniqueValues,
  variantComboKey,
} from "@/lib/products/variant-combinations";
import type { GenerateProductVariantsInput } from "@/lib/validators/product_variant/generate";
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

export const EDITION_REQUIRED_MESSAGE =
  "This product has editions. Choose which edition(s) the variant belongs to.";

/**
 * Editions a new variant is created for. Each requested id must be an edition
 * of this product. A product with editions needs at least one; a product
 * without editions gets [null] (no edition).
 */
function resolveTargetEditions(
  editions: ProductEdition[],
  requestedIds: string[],
): Array<ProductEdition | null> {
  const ids = Array.from(new Set(requestedIds.filter(Boolean)));
  if (editions.length === 0) {
    if (ids.length > 0) {
      throw new Error("The selected edition does not belong to this product.");
    }
    return [null];
  }
  if (ids.length === 0) {
    throw new Error(EDITION_REQUIRED_MESSAGE);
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

/** "SKU already used" error naming each clashing SKU (and its edition). */
async function assertSkusFree(
  rows: CreateProductVariantInput[],
  editionNameOf: (row: CreateProductVariantInput) => string | null,
  hint: string,
): Promise<void> {
  const skus = rows.map((row) => row.sku_variant).filter((sku): sku is string => Boolean(sku));
  if (new Set(skus).size !== skus.length) {
    throw new Error(`Two of the new variants would get the same SKU. ${hint}`);
  }
  const taken = new Set(await getTakenVariantSkus(skus));
  if (taken.size === 0) return;
  const used = rows
    .filter((row) => row.sku_variant && taken.has(row.sku_variant))
    .map((row) => {
      const edition = editionNameOf(row);
      return edition ? `"${row.sku_variant}" (${edition})` : `"${row.sku_variant}"`;
    });
  throw new Error(`SKU already used by another variant: ${used.join(", ")}. ${hint}`);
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
 * each with the same stock. Products without editions get a single row. All
 * rows are inserted in one statement. With several editions, each SKU gets the
 * edition code as a suffix so SKUs stay unique.
 */
export async function createProductVariantForEditionsService(
  input: z.infer<typeof createProductVariantSchema>,
  editionIds: string[],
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
    throw new Error(
      editions.length > 0
        ? `A variant with this color, size, and material already exists for: ${clashes
            .map((edition) => edition?.name ?? "")
            .join(", ")}.`
        : "A variant with this color, size, and material already exists for this product.",
    );
  }

  const skuCodes = editionSkuCodes(editions);
  const rows: CreateProductVariantInput[] = targets.map((edition) => ({
    product_id: input.product_id,
    edition_id: edition?.id ?? null,
    ...attrs,
    quantity_stock: input.quantity_stock ?? 0,
    sku_variant: edition
      ? skuForEdition(input.sku_variant, edition.name, targets.length, skuCodes.get(edition.id))
      : (input.sku_variant ?? null),
    price_override: input.price_override ?? null,
  }));

  const editionName = new Map(editions.map((edition) => [edition.id, edition.name]));
  await assertSkusFree(
    rows,
    (row) => (row.edition_id ? editionName.get(row.edition_id) ?? null : null),
    "Change the SKU and try again.",
  );

  return createProductVariants(rows);
}

/**
 * Add variants in bulk (admin): every edition x color x size x material
 * combination. Combinations that already exist are skipped, so the admin can
 * run it again later to add a new size or color. New variants have no special
 * price (they use their edition's price, or the product price).
 */
export async function generateProductVariantsService(
  input: GenerateProductVariantsInput,
): Promise<{ created: ProductVariant[]; skipped: number }> {
  await requireAdmin();

  const [editions, existing] = await Promise.all([
    getProductEditionsByProductIdOrThrow(input.product_id),
    getProductVariantsByProductId(input.product_id),
  ]);

  const targets = resolveTargetEditions(editions, input.edition_ids);
  const colors = uniqueValues(input.colors.map(canonicalizeColorForStorage));
  const sizes = uniqueValues(input.sizes);
  const materials = uniqueValues(input.materials);

  const existingKeys = new Set(existing.map(variantComboKey));
  const combos = buildVariantCombinations({
    editionIds: targets.map((edition) => edition?.id ?? null),
    colors,
    sizes,
    materials,
  });
  const fresh = combos.filter((combo) => !existingKeys.has(variantComboKey(combo)));
  const skipped = combos.length - fresh.length;
  if (fresh.length === 0) {
    return { created: [], skipped };
  }

  const skuCodes = editionSkuCodes(editions);
  const rows: CreateProductVariantInput[] = fresh.map((combo) => ({
    product_id: input.product_id,
    edition_id: combo.edition_id,
    color: combo.color,
    size: combo.size,
    material: combo.material,
    quantity_stock: input.quantity_stock,
    sku_variant: generatedVariantSku(input.sku_prefix, {
      editionCode:
        combo.edition_id && editions.length > 1 ? skuCodes.get(combo.edition_id) : null,
      color: combo.color,
      size: combo.size,
      material: combo.material,
    }),
    price_override: null,
  }));

  const editionName = new Map(editions.map((edition) => [edition.id, edition.name]));
  await assertSkusFree(
    rows,
    (row) => (row.edition_id ? editionName.get(row.edition_id) ?? null : null),
    "Use another SKU prefix, or leave it empty.",
  );

  return { created: await createProductVariants(rows), skipped };
}

/**
 * Copy an existing variant into other editions of its product. A variant row
 * belongs to one edition, so "sell this variant in edition B too" means a new
 * row per edition with the same color, size, material, stock and special price.
 *
 * SKUs follow the edition suffix rule ("TS-RED-COPY-A" -> "TS-RED-COPY-B");
 * when no distinct SKU can be derived the copy gets none. All copies are
 * inserted together, so either every copy is created or none.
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

  const requested = Array.from(new Set(targetIds.filter(Boolean))).filter(
    (id) => id !== source.edition_id,
  );
  if (requested.length === 0) {
    throw new Error("Choose at least one other edition to copy this variant to.");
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
    throw new Error(
      `A variant with this color, size, and material already exists for: ${clashes
        .map((edition) => edition?.name ?? "")
        .join(", ")}.`,
    );
  }

  const rows: CreateProductVariantInput[] = targets.map((edition) => ({
    product_id: source.product_id,
    edition_id: edition?.id ?? null,
    ...attrs,
    quantity_stock: source.quantity_stock ?? 0,
    sku_variant: edition
      ? suggestSkuForMove(source.sku_variant, source.edition_id ?? null, edition.id, editions)
      : null,
    price_override: source.price_override ?? null,
  }));

  const editionName = new Map(editions.map((edition) => [edition.id, edition.name]));
  await assertSkusFree(
    rows,
    (row) => (row.edition_id ? editionName.get(row.edition_id) ?? null : null),
    "Copy without it or change the SKU first.",
  );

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
    if (input.edition_id === null) {
      if (editions.length > 0) {
        throw new Error(EDITION_REQUIRED_MESSAGE);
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

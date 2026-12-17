import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  createSupabaseServerActionClient,
  createSupabaseServerComponentClient,
} from "@/lib/supabase/server";
import type { ProductVariant } from "@/types/product";

export interface CreateProductVariantInput {
  product_id: string;
  edition_id?: string | null;
  color?: string | null;
  size?: string | null;
  material?: string | null;
  quantity_stock?: number;
  sku_variant?: string | null;
  price_override?: number | null;
}

export interface UpdateProductVariantInput {
  product_id?: string;
  edition_id?: string | null;
  color?: string | null;
  size?: string | null;
  material?: string | null;
  quantity_stock?: number;
  sku_variant?: string | null;
  price_override?: number | null;
}

const DUPLICATE_VARIANT_MESSAGE =
  "A variant with this edition, color, size, and material already exists for this product.";

/**
 * Friendly message for the edition rule enforced by the database
 * (composite edition FK). Null when unrelated.
 */
function editionRuleMessage(error: {
  code?: string;
  message?: string;
  details?: string;
}): string | null {
  const haystack = `${error.message ?? ""} ${error.details ?? ""}`;
  if (haystack.includes("customised_products_edition_fk")) {
    return "The selected edition does not belong to this product.";
  }
  return null;
}

function uniqueViolationMessage(error: {
  code?: string;
  message?: string;
  details?: string;
}): string {
  const haystack = `${error.message ?? ""} ${error.details ?? ""}`.toLowerCase();
  if (haystack.includes("product_edition_attrs")) {
    return DUPLICATE_VARIANT_MESSAGE;
  }
  if (
    haystack.includes("sku_variant") ||
    haystack.includes("customised_products_sku_variant")
  ) {
    return "SKU variant must be unique. Another variant already uses this SKU.";
  }
  if (
    haystack.includes("product_attrs") ||
    haystack.includes("customised_products_product_attrs")
  ) {
    return "A variant with this color, size, and material already exists for this product.";
  }
  // Fallback when PostgREST only returns a generic unique violation.
  return "A variant with this color, size, and material already exists for this product.";
}

/**
 * Create a new product variant (customised product).
 */
export async function createProductVariant(
  input: CreateProductVariantInput,
): Promise<ProductVariant | null> {
  try {
    const supabase = await createSupabaseServerActionClient();

    const { data, error } = await supabase
      .from("customised_products")
      .insert([
        {
          product_id: input.product_id,
          edition_id: input.edition_id ?? null,
          color: input.color ?? null,
          size: input.size ?? null,
          material: input.material ?? null,
          quantity_stock: input.quantity_stock ?? 0,
          sku_variant: input.sku_variant ?? null,
          price_override: input.price_override ?? null,
        },
      ] as any)
      .select("*")
      .single();

    if (error) {
      if (error.code === "23505") {
        throw new Error(uniqueViolationMessage(error));
      }
      const editionMessage = editionRuleMessage(error);
      if (editionMessage) throw new Error(editionMessage);
      console.error("Error creating product variant:", error);
      throw new Error(error.message || "Failed to create product variant.");
    }

    return (data ?? null) as ProductVariant | null;
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.startsWith("SKU variant") ||
        error.message.startsWith("A variant with this") ||
        error.message.startsWith("This product has editions") ||
        error.message.startsWith("The selected edition") ||
        error.message.startsWith("Failed to create"))
    ) {
      throw error;
    }
    console.error("Unexpected error in createProductVariant:", error);
    throw error instanceof Error
      ? error
      : new Error("Failed to create product variant.");
  }
}

/**
 * Create several variants in one insert (one row per edition). A single
 * statement, so either every row is created or none is.
 */
export async function createProductVariants(
  inputs: CreateProductVariantInput[],
): Promise<ProductVariant[]> {
  if (inputs.length === 0) return [];

  const supabase = await createSupabaseServerActionClient();
  const rows = inputs.map((input) => ({
    product_id: input.product_id,
    edition_id: input.edition_id ?? null,
    color: input.color ?? null,
    size: input.size ?? null,
    material: input.material ?? null,
    quantity_stock: input.quantity_stock ?? 0,
    sku_variant: input.sku_variant ?? null,
    price_override: input.price_override ?? null,
  }));

  const { data, error } = await supabase
    .from("customised_products")
    .insert(rows as never)
    .select("*");

  if (error) {
    if (error.code === "23505") {
      throw new Error(uniqueViolationMessage(error));
    }
    const editionMessage = editionRuleMessage(error);
    if (editionMessage) throw new Error(editionMessage);
    console.error("Error creating product variants:", error);
    throw new Error(error.message || "Failed to create product variants.");
  }

  return (data ?? []) as ProductVariant[];
}

/**
 * Which of these SKUs are already used by a variant (any product).
 * Lets the admin form name the clashing SKU before inserting.
 */
export async function getTakenVariantSkus(skus: string[]): Promise<string[]> {
  const wanted = Array.from(new Set(skus.filter(Boolean)));
  if (wanted.length === 0) return [];

  const supabase = await createSupabaseServerActionClient();
  const { data, error } = await supabase
    .from("customised_products")
    .select("sku_variant")
    .in("sku_variant", wanted);

  if (error) {
    console.error("Error checking variant SKUs:", error);
    throw new Error("Failed to check whether the SKU is already used.");
  }
  return (data ?? [])
    .map((row) => (row as { sku_variant: string | null }).sku_variant)
    .filter((sku): sku is string => Boolean(sku));
}

/**
 * Sum of order_items.quantity for a variant (all-time order history).
 */
export async function getVariantOrderedQuantity(
  variantId: string,
): Promise<number> {
  try {
    const supabase = await createSupabaseServerActionClient();
    const { data, error } = await supabase
      .from("order_items")
      .select("quantity")
      .eq("customised_product_id", variantId);

    if (error) {
      console.error("Error summing ordered quantity for variant:", error);
      throw new Error("Failed to check order history for this variant.");
    }

    return (data ?? []).reduce(
      (sum, row) => sum + (typeof row.quantity === "number" ? row.quantity : 0),
      0,
    );
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Failed to check")) {
      throw error;
    }
    console.error("Unexpected error in getVariantOrderedQuantity:", error);
    throw new Error("Failed to check order history for this variant.");
  }
}

/**
 * Sum of cart_items.quantity currently reserved for a variant.
 */
export async function getVariantCartReservedQuantity(
  variantId: string,
): Promise<number> {
  try {
    const supabase = await createSupabaseServerActionClient();
    const { data, error } = await supabase
      .from("cart_items")
      .select("quantity")
      .eq("customised_product_id", variantId);

    if (error) {
      console.error("Error summing cart quantity for variant:", error);
      throw new Error("Failed to check cart reservations for this variant.");
    }

    return (data ?? []).reduce(
      (sum, row) => sum + (typeof row.quantity === "number" ? row.quantity : 0),
      0,
    );
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Failed to check")) {
      throw error;
    }
    console.error(
      "Unexpected error in getVariantCartReservedQuantity:",
      error,
    );
    throw new Error("Failed to check cart reservations for this variant.");
  }
}

/**
 * Update an existing product variant.
 */
export async function updateProductVariant(
  id: string,
  input: UpdateProductVariantInput,
): Promise<ProductVariant | null> {
  try {
    const supabase = await createSupabaseServerActionClient();

    const updateData: Record<string, unknown> = {};
    if (input.product_id !== undefined) updateData.product_id = input.product_id;
    if (input.edition_id !== undefined) updateData.edition_id = input.edition_id;
    if (input.color !== undefined) updateData.color = input.color;
    if (input.size !== undefined) updateData.size = input.size;
    if (input.material !== undefined) updateData.material = input.material;
    if (input.quantity_stock !== undefined) {
      updateData.quantity_stock = input.quantity_stock;
    }
    if (input.sku_variant !== undefined) updateData.sku_variant = input.sku_variant;
    if (input.price_override !== undefined) {
      updateData.price_override = input.price_override;
    }

    if (Object.keys(updateData).length === 0) {
      throw new Error("No variant fields to update.");
    }

    const { data, error } = await supabase
      .from("customised_products")
      .update(updateData as never)
      .eq("id", id)
      .select("*")
      .single();

    if (error) {
      if (error.code === "23505") {
        throw new Error(uniqueViolationMessage(error));
      }
      const editionMessage = editionRuleMessage(error);
      if (editionMessage) throw new Error(editionMessage);
      console.error("Error updating product variant:", error);
      throw new Error(error.message || "Failed to update product variant.");
    }

    return (data ?? null) as ProductVariant | null;
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.startsWith("SKU variant") ||
        error.message.startsWith("A variant with this") ||
        error.message.startsWith("This product has editions") ||
        error.message.startsWith("The selected edition") ||
        error.message.startsWith("No variant") ||
        error.message.startsWith("Failed to update"))
    ) {
      throw error;
    }
    console.error("Unexpected error in updateProductVariant:", error);
    throw error instanceof Error
      ? error
      : new Error("Failed to update product variant.");
  }
}

/**
 * Get a product variant by ID.
 */
export async function getProductVariantById(
  id: string,
): Promise<ProductVariant | null> {
  try {
    const supabase = await createSupabaseServerActionClient();

    const { data, error } = await supabase
      .from("customised_products")
      .select("*")
      .eq("id", id)
      .maybeSingle();

    if (error) {
      console.error("Error fetching product variant:", error);
      return null;
    }

    return (data ?? null) as ProductVariant | null;
  } catch (error) {
    console.error("Unexpected error in getProductVariantById:", error);
    return null;
  }
}

/**
 * Load a variant with parent product `is_active` (for wishlist buyability checks).
 * Returns null when the variant does not exist.
 */
export async function getVariantWithParentActive(
  customisedProductId: string,
): Promise<{ id: string; productIsActive: boolean } | null> {
  try {
    const supabase = await createSupabaseServerActionClient();

    const { data, error } = await supabase
      .from("customised_products")
      .select("id, products!inner(is_active)")
      .eq("id", customisedProductId)
      .maybeSingle();

    if (error) {
      console.error("Error fetching variant with parent active:", error);
      return null;
    }
    if (!data) return null;

    const products = (data as { products?: { is_active?: boolean } | null })
      .products;
    return {
      id: (data as { id: string }).id,
      productIsActive: Boolean(products?.is_active),
    };
  } catch (error) {
    console.error("Unexpected error in getVariantWithParentActive:", error);
    return null;
  }
}

/**
 * Get all variants for a specific product.
 */
export async function getProductVariantsByProductId(
  productId: string,
): Promise<ProductVariant[]> {
  try {
    const supabase = await createSupabaseServerComponentClient();

    const { data, error } = await supabase
      .from("customised_products")
      .select("*")
      .eq("product_id", productId)
      .order("created_at", { ascending: true });

    if (error) {
      console.error("Error fetching product variants:", error);
      return [];
    }

    return (data ?? []) as ProductVariant[];
  } catch (error) {
    console.error("Unexpected error in getProductVariantsByProductId:", error);
    return [];
  }
}

/**
 * Get variants for many products in one query (admin products table tree).
 */
export async function getProductVariantsByProductIds(
  productIds: string[],
): Promise<ProductVariant[]> {
  if (productIds.length === 0) return [];

  try {
    const supabase = await createSupabaseServerComponentClient();

    const { data, error } = await supabase
      .from("customised_products")
      .select("*")
      .in("product_id", productIds)
      .order("created_at", { ascending: true });

    if (error) {
      console.error("Error fetching product variants by ids:", error);
      return [];
    }

    return (data ?? []) as ProductVariant[];
  } catch (error) {
    console.error("Unexpected error in getProductVariantsByProductIds:", error);
    return [];
  }
}

/**
 * Batch-load variants by primary key (avoids N× getProductVariantById).
 * Uses the admin client so post-checkout / service-role callers can resolve ids.
 */
export async function getProductVariantsByIds(
  ids: string[],
): Promise<ProductVariant[]> {
  if (ids.length === 0) return [];

  try {
    const supabase = createSupabaseAdminClient();

    const { data, error } = await supabase
      .from("customised_products")
      .select("*")
      .in("id", ids);

    if (error) {
      console.error("Error fetching product variants by variant ids:", error);
      return [];
    }

    return (data ?? []) as ProductVariant[];
  } catch (error) {
    console.error("Unexpected error in getProductVariantsByIds:", error);
    return [];
  }
}

/**
 * Hard delete a product variant.
 * Blocks when wishlists, cart_items, or order_items still reference it.
 */
export async function hardDeleteProductVariant(
  id: string,
): Promise<boolean> {
  try {
    const supabase = await createSupabaseServerActionClient();

    const { count: wishlistCount, error: wishlistError } = await supabase
      .from("wishlists")
      .select("*", { count: "exact", head: true })
      .eq("customised_product_id", id);

    if (wishlistError) {
      console.error("Error checking wishlists before variant delete:", wishlistError);
      return false;
    }
    if ((wishlistCount ?? 0) > 0) {
      throw new Error(
        "Cannot delete variant: wishlist items still reference it. Remove them first.",
      );
    }

    const { count: cartItemCount, error: cartItemError } = await supabase
      .from("cart_items")
      .select("*", { count: "exact", head: true })
      .eq("customised_product_id", id);

    if (cartItemError) {
      console.error("Error checking cart_items before variant delete:", cartItemError);
      return false;
    }
    if ((cartItemCount ?? 0) > 0) {
      throw new Error(
        "Cannot delete variant: cart items still reference it. Remove them first.",
      );
    }

    const { count: orderItemCount, error: orderItemError } = await supabase
      .from("order_items")
      .select("*", { count: "exact", head: true })
      .eq("customised_product_id", id);

    if (orderItemError) {
      console.error("Error checking order_items before variant delete:", orderItemError);
      return false;
    }
    if ((orderItemCount ?? 0) > 0) {
      throw new Error(
        "Cannot delete variant: order history still references it.",
      );
    }

    const { error } = await supabase
      .from("customised_products")
      .delete()
      .eq("id", id);

    if (error) {
      if (error.code === "23503") {
        throw new Error(
          "Cannot delete variant: related records still exist. Remove them first.",
        );
      }
      console.error("Error hard deleting product variant:", error);
      return false;
    }

    return true;
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.startsWith("Cannot delete variant:")
    ) {
      throw error;
    }
    console.error("Unexpected error in hardDeleteProductVariant:", error);
    return false;
  }
}

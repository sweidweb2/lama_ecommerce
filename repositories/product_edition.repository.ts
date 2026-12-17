import {
  createSupabaseServerActionClient,
  createSupabaseServerComponentClient,
} from "@/lib/supabase/server";
import type { ProductEdition } from "@/types/product";

export interface CreateProductEditionRepoInput {
  product_id: string;
  name: string;
  description: string | null;
  price: number | null;
  sort_order: number;
  is_hidden?: boolean;
}

export interface UpdateProductEditionRepoInput {
  name?: string;
  description?: string | null;
  price?: number | null;
  sort_order?: number;
  is_hidden?: boolean;
}

const EDITION_COLUMNS =
  "id, product_id, name, description, price, sort_order, is_hidden, created_at, updated_at";

function normalizeEdition(row: Record<string, unknown>): ProductEdition {
  const price = row.price;
  return {
    id: String(row.id),
    product_id: String(row.product_id),
    name: String(row.name),
    description: (row.description as string | null) ?? null,
    price:
      price === null || price === undefined || price === ""
        ? null
        : Number(price),
    sort_order: Number(row.sort_order ?? 0),
    is_hidden: row.is_hidden === true,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

function editionWriteError(error: {
  code?: string;
  message?: string;
  details?: string;
}): Error {
  const haystack = `${error.message ?? ""} ${error.details ?? ""}`.toLowerCase();
  if (error.code === "23505" || haystack.includes("product_editions_product_name_uidx")) {
    return new Error("Another edition of this product already uses this name.");
  }
  if (error.code === "23503" || haystack.includes("customised_products_edition_fk")) {
    return new Error(
      "Cannot delete edition: variants still use it. Hide it instead to stop selling it, or move or delete those variants first.",
    );
  }
  if (error.code === "23514") {
    return new Error(error.message || "Invalid edition data.");
  }
  return new Error(error.message || "Failed to save edition.");
}

async function fetchProductEditions(productId: string): Promise<ProductEdition[]> {
  const supabase = await createSupabaseServerComponentClient();
  const { data, error } = await supabase
    .from("product_editions")
    .select(EDITION_COLUMNS)
    .eq("product_id", productId)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: true });

  if (error) {
    throw new Error(error.message || "Failed to load product editions.");
  }
  return (data ?? []).map((row) => normalizeEdition(row as Record<string, unknown>));
}

/** Editions of one product, in display order. RLS hides inactive products from shoppers. */
export async function getProductEditionsByProductId(
  productId: string,
): Promise<ProductEdition[]> {
  try {
    return await fetchProductEditions(productId);
  } catch (error) {
    console.error("Error fetching product editions:", error);
    return [];
  }
}

/**
 * Same as getProductEditionsByProductId, but throws when the editions can't be
 * loaded, so the product page never mistakes a failure for "no editions".
 */
export async function getProductEditionsByProductIdOrThrow(
  productId: string,
): Promise<ProductEdition[]> {
  return fetchProductEditions(productId);
}

/** Editions for many products in one query (admin products table). */
export async function getProductEditionsByProductIds(
  productIds: string[],
): Promise<ProductEdition[]> {
  if (productIds.length === 0) return [];
  try {
    const supabase = await createSupabaseServerComponentClient();
    const { data, error } = await supabase
      .from("product_editions")
      .select(EDITION_COLUMNS)
      .in("product_id", productIds)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });

    if (error) {
      console.error("Error fetching product editions by product ids:", error);
      return [];
    }
    return (data ?? []).map((row) => normalizeEdition(row as Record<string, unknown>));
  } catch (error) {
    console.error("Unexpected error in getProductEditionsByProductIds:", error);
    return [];
  }
}

export async function getProductEditionById(
  id: string,
): Promise<ProductEdition | null> {
  try {
    const supabase = await createSupabaseServerActionClient();
    const { data, error } = await supabase
      .from("product_editions")
      .select(EDITION_COLUMNS)
      .eq("id", id)
      .maybeSingle();

    if (error) {
      console.error("Error fetching product edition:", error);
      return null;
    }
    return data ? normalizeEdition(data as Record<string, unknown>) : null;
  } catch (error) {
    console.error("Unexpected error in getProductEditionById:", error);
    return null;
  }
}

/**
 * Create an edition. When it is the product's first edition, the database
 * moves the product's existing variants under it (same transaction).
 */
export async function createProductEdition(
  input: CreateProductEditionRepoInput,
): Promise<ProductEdition> {
  const supabase = await createSupabaseServerActionClient();
  const { data, error } = await supabase
    .from("product_editions")
    .insert([input] as never)
    .select(EDITION_COLUMNS)
    .single();

  if (error) {
    console.error("Error creating product edition:", error);
    throw editionWriteError(error);
  }
  return normalizeEdition(data as Record<string, unknown>);
}

export async function updateProductEdition(
  id: string,
  input: UpdateProductEditionRepoInput,
): Promise<ProductEdition> {
  const updateData: Record<string, unknown> = {};
  if (input.name !== undefined) updateData.name = input.name;
  if (input.description !== undefined) updateData.description = input.description;
  if (input.price !== undefined) updateData.price = input.price;
  if (input.sort_order !== undefined) updateData.sort_order = input.sort_order;
  if (input.is_hidden !== undefined) updateData.is_hidden = input.is_hidden;

  if (Object.keys(updateData).length === 0) {
    throw new Error("No edition fields to update.");
  }

  const supabase = await createSupabaseServerActionClient();
  const { data, error } = await supabase
    .from("product_editions")
    .update(updateData as never)
    .eq("id", id)
    .select(EDITION_COLUMNS)
    .single();

  if (error) {
    console.error("Error updating product edition:", error);
    throw editionWriteError(error);
  }
  return normalizeEdition(data as Record<string, unknown>);
}

/** Number of variants that use an edition. */
export async function countVariantsForEdition(editionId: string): Promise<number> {
  const supabase = await createSupabaseServerActionClient();
  const { count, error } = await supabase
    .from("customised_products")
    .select("id", { count: "exact", head: true })
    .eq("edition_id", editionId);

  if (error) {
    console.error("Error counting variants for edition:", error);
    throw new Error("Failed to check the variants of this edition.");
  }
  return count ?? 0;
}

/** Delete an edition. The database refuses while variants still use it. */
export async function deleteProductEdition(id: string): Promise<void> {
  const supabase = await createSupabaseServerActionClient();
  const { error } = await supabase.from("product_editions").delete().eq("id", id);

  if (error) {
    console.error("Error deleting product edition:", error);
    throw editionWriteError(error);
  }
}

/** Set the name of the main product choice (null = "Standard"). */
export async function updateMainEditionLabel(
  productId: string,
  label: string | null,
): Promise<void> {
  const supabase = await createSupabaseServerActionClient();
  const { data, error } = await supabase
    .from("products")
    .update({ main_edition_label: label } as never)
    .eq("id", productId)
    .select("id");

  if (error) {
    console.error("Error updating main edition label:", error);
    if (error.code === "23514") {
      throw new Error("The main product name must be 1 to 60 characters.");
    }
    throw new Error(error.message || "Failed to save the main product name.");
  }
  if (!data || data.length === 0) {
    throw new Error("Product not found.");
  }
}

/** Main product choice names for many products (admin lists). Missing = "Standard". */
export async function getMainEditionLabelsByProductIds(
  productIds: string[],
): Promise<Map<string, string | null>> {
  const labels = new Map<string, string | null>();
  if (productIds.length === 0) return labels;

  const supabase = await createSupabaseServerComponentClient();
  const { data, error } = await supabase
    .from("products")
    .select("id, main_edition_label")
    .in("id", productIds);

  if (error) {
    console.error("Error fetching main edition labels:", error);
    return labels;
  }
  for (const row of data ?? []) {
    labels.set(row.id, row.main_edition_label ?? null);
  }
  return labels;
}

import { unstable_cache } from "next/cache";
import {
  createSupabaseServerActionClient,
  createSupabaseServerComponentClient,
} from "@/lib/supabase/server";
import { createSupabasePublicClient } from "@/lib/supabase/public";
import {
  STOREFRONT_CATALOG_REVALIDATE_SECONDS,
  STOREFRONT_CATALOG_TAG,
} from "@/lib/constants/cache";
import type { Category } from "@/types/product";
import type {
  CategoryBaseInput,
  UpdateCategoryInput,
} from "@/lib/validators/category";

export interface HomeCategory {
  id: string;
  name: string;
  slug: string;
  productCount: number;
  imageUrl: string | null;
}

/**
 * Active categories ordered by name, read with the public client.
 * Throws on query error so a failure is never cached.
 */
async function fetchActiveCategories(): Promise<Category[]> {
  const supabase = createSupabasePublicClient();
  const { data, error } = await supabase
    .from("categories")
    .select("*")
    .eq("is_active", true)
    .order("name", { ascending: true });

  if (error) {
    throw new Error(`Failed to load categories: ${error.message}`);
  }

  return (data ?? []) as Category[];
}

// Built per call (cheap; keyed by the key parts) so modules that mock
// next/cache in tests can still import this file.
function getCachedActiveCategories() {
  return unstable_cache(
    fetchActiveCategories,
    ["storefront-active-categories"],
    {
      tags: [STOREFRONT_CATALOG_TAG],
      revalidate: STOREFRONT_CATALOG_REVALIDATE_SECONDS,
    },
  )();
}

/**
 * Fetch all active categories, ordered by name (storefront / public).
 * Shared across visitors and cached briefly.
 */
export async function getCategories(): Promise<Category[]> {
  try {
    return await getCachedActiveCategories();
  } catch (error) {
    console.error("Error fetching categories:", error);
    return [];
  }
}

/**
 * Fetch all categories including inactive (admin list + product selects).
 */
export async function getAdminCategories(): Promise<Category[]> {
  try {
    const supabase = await createSupabaseServerComponentClient();
    const { data, error } = await supabase
      .from("categories")
      .select("*")
      .order("name", { ascending: true });

    if (error) {
      console.error("Error fetching admin categories:", error);
      return [];
    }

    return (data ?? []) as Category[];
  } catch (error) {
    console.error("Unexpected error in getAdminCategories:", error);
    return [];
  }
}

/**
 * Exact product counts per category (all products, including inactive).
 * Direct category_id assignment only — not recursive children.
 */
export async function getCategoryProductCounts(
  categoryIds: string[],
): Promise<Record<string, number>> {
  const result: Record<string, number> = {};
  for (const id of categoryIds) {
    result[id] = 0;
  }
  if (categoryIds.length === 0) return result;

  try {
    const supabase = await createSupabaseServerComponentClient();
    const { data, error } = await supabase.rpc("get_category_product_counts", {
      p_category_ids: categoryIds,
      p_active_only: false,
    });

    if (error) {
      console.error("Error fetching category product counts:", error);
      return result;
    }

    for (const row of data ?? []) {
      const id = (row as { category_id: string }).category_id;
      if (id in result) {
        result[id] = Number(
          (row as { product_count: number | string }).product_count ?? 0,
        );
      }
    }

    return result;
  } catch (error) {
    console.error("Unexpected error in getCategoryProductCounts:", error);
    return result;
  }
}

/**
 * Active categories with slug, product counts, and a cover image from a product in that category.
 */
export async function getHomeCategories(): Promise<HomeCategory[]> {
  try {
    const supabase = await createSupabaseServerComponentClient();
    const { data, error } = await supabase.rpc("get_home_categories");

    if (error) {
      console.error("Error fetching home categories:", error);
      return [];
    }

    return (data ?? []).map(
      (row: {
        id: string;
        name: string;
        slug: string;
        product_count: number | string;
        image_url: string | null;
      }) =>
        ({
          id: row.id,
          name: row.name,
          slug: row.slug,
          productCount: Number(row.product_count ?? 0),
          imageUrl: row.image_url ?? null,
        }) satisfies HomeCategory,
    );
  } catch (error) {
    console.error("Unexpected error in getHomeCategories:", error);
    return [];
  }
}

/**
 * Fetch a category id by slug (for filtering products).
 */
export async function getCategoryIdBySlug(slug: string): Promise<string | null> {
  // Resolved from the cached active-category list (no extra round trip).
  const categories = await getCategories();
  return categories.find((category) => category.slug === slug)?.id ?? null;
}

/**
 * Create a new category (admin).
 */
export async function createCategory(
  input: CategoryBaseInput
): Promise<Category | null> {
  const supabase = await createSupabaseServerActionClient();
  const { data, error } = await supabase
    .from("categories")
    .insert([{
      name: input.name,
      slug: input.slug,
      parent_id: input.parent_id ?? null,
      is_active: input.is_active ?? true,
    }] as any)
    .select("*")
    .maybeSingle();

  if (error || !data) {
    console.error("Error creating category:", error);
    return null;
  }

  return data as Category;
}

/**
 * Update an existing category (admin).
 */
export async function updateCategory(
  id: string,
  input: UpdateCategoryInput
): Promise<Category | null> {
  const supabase = await createSupabaseServerActionClient();

  const patch: Partial<Category> = {};
  if (input.name !== undefined) patch.name = input.name;
  if (input.slug !== undefined) patch.slug = input.slug;
  if (input.parent_id !== undefined) patch.parent_id = input.parent_id;
  if (input.is_active !== undefined) patch.is_active = input.is_active;

  const { data, error } = await supabase
    .from("categories")
    .update([patch] as never)
    .eq("id", id)
    .select("*")
    .maybeSingle();

  if (error || !data) {
    console.error("Error updating category:", error);
    return null;
  }

  return data as Category;
}

/**
 * Hard-delete a category (admin).
 * Blocks when products still reference this category.
 * Otherwise re-parents children first:
 * - If the deleted category has a parent, children move to that parent.
 * - If it is a root category, children become root (parent_id = null).
 */
export async function deleteCategory(id: string): Promise<boolean> {
  try {
    const supabase = await createSupabaseServerActionClient();

    const { count: productCount, error: productError } = await supabase
      .from("products")
      .select("*", { count: "exact", head: true })
      .eq("category_id", id);

    if (productError) {
      console.error("Error checking products before category delete:", productError);
      return false;
    }
    if ((productCount ?? 0) > 0) {
      throw new Error(
        "Cannot delete category: products still reference it. Reassign them first.",
      );
    }

    const { data: category, error: fetchError } = await supabase
      .from("categories")
      .select("parent_id")
      .eq("id", id)
      .maybeSingle();

    if (fetchError) {
      console.error("Error fetching category before delete:", fetchError);
      return false;
    }

    const parentId =
      (category as { parent_id: string | null } | null)?.parent_id ?? null;

    const { error: childrenError } = await supabase
      .from("categories")
      .update([{ parent_id: parentId }] as never)
      .eq("parent_id", id);

    if (childrenError) {
      console.error("Error re-parenting child categories:", childrenError);
      return false;
    }

    const { error: deleteError } = await supabase
      .from("categories")
      .delete()
      .eq("id", id);

    if (deleteError) {
      if (deleteError.code === "23503") {
        throw new Error(
          "Cannot delete category: related records still exist. Remove them first.",
        );
      }
      console.error("Error deleting category:", deleteError);
      return false;
    }

    return true;
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.startsWith("Cannot delete category:")
    ) {
      throw error;
    }
    console.error("Unexpected error in deleteCategory:", error);
    return false;
  }
}

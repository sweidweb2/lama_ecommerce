"use server";

import { revalidatePath } from "next/cache";
import { revalidateStorefrontCatalog } from "@/lib/cache/revalidate-catalog";
import { z } from "zod";

import { requireAdmin } from "@/lib/auth/require-admin";
import { firstZodMessage, formString } from "@/lib/actions/form-helpers";
import {
  createProductEditionSchema,
  reorderProductEditionsSchema,
  updateProductEditionSchema,
} from "@/lib/validators/product_edition/base";
import {
  createProductEditionService,
  deleteProductEditionService,
  getProductEditionsService,
  reorderProductEditionsService,
  setProductEditionHiddenService,
  updateProductEditionService,
} from "@/services/product_edition.service";
import type { ProductEdition } from "@/types/product";

const idSchema = z.string().uuid();

export type ProductEditionMutationResult =
  | { success: true }
  | { success: false; error: string };

/** Empty -> null, otherwise a number (NaN is rejected by the schema). */
function formPrice(formData: FormData, key: string): number | null {
  const raw = formString(formData, key);
  return raw === null ? null : Number(raw);
}

function formSortOrder(formData: FormData): number | undefined {
  const raw = formString(formData, "sort_order");
  return raw === null ? undefined : Number(raw);
}

/** The admin ticked "sell this edition for free" (price 0). */
function formAllowFree(formData: FormData): boolean {
  return formString(formData, "allow_free") === "true";
}

function revalidateProductPages() {
  revalidatePath("/admin/products", "layout");
  // Storefront price, editions picker and listing prices.
  revalidatePath("/products", "layout");
  revalidateStorefrontCatalog();
}

export async function createProductEditionAction(
  formData: FormData,
): Promise<ProductEditionMutationResult> {
  try {
    await requireAdmin();

    const parsed = createProductEditionSchema.safeParse({
      product_id: formString(formData, "product_id") ?? "",
      name: formString(formData, "name") ?? "",
      price: formPrice(formData, "price"),
      sort_order: formSortOrder(formData),
      allow_free: formAllowFree(formData),
    });
    if (!parsed.success) {
      return { success: false, error: firstZodMessage(parsed.error) };
    }

    await createProductEditionService(parsed.data);
    revalidateProductPages();
    return { success: true };
  } catch (error) {
    console.error("Unexpected error in createProductEditionAction:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to create edition",
    };
  }
}

export async function updateProductEditionAction(
  formData: FormData,
): Promise<ProductEditionMutationResult> {
  try {
    await requireAdmin();

    const id = idSchema.safeParse(formString(formData, "edition_id"));
    if (!id.success) {
      return { success: false, error: "Invalid edition" };
    }

    const parsed = updateProductEditionSchema.safeParse({
      name: formString(formData, "name") ?? "",
      price: formPrice(formData, "price"),
      sort_order: formSortOrder(formData),
      allow_free: formAllowFree(formData),
    });
    if (!parsed.success) {
      return { success: false, error: firstZodMessage(parsed.error) };
    }

    await updateProductEditionService(id.data, parsed.data);
    revalidateProductPages();
    return { success: true };
  } catch (error) {
    console.error("Unexpected error in updateProductEditionAction:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to update edition",
    };
  }
}

export async function deleteProductEditionAction(
  formData: FormData,
): Promise<ProductEditionMutationResult> {
  try {
    await requireAdmin();

    const id = idSchema.safeParse(formString(formData, "edition_id"));
    if (!id.success) {
      return { success: false, error: "Invalid edition" };
    }

    await deleteProductEditionService(id.data);
    revalidateProductPages();
    return { success: true };
  } catch (error) {
    console.error("Unexpected error in deleteProductEditionAction:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to delete edition",
    };
  }
}

/** Hide an edition from the store, or show it again. */
export async function setProductEditionHiddenAction(
  formData: FormData,
): Promise<ProductEditionMutationResult> {
  try {
    await requireAdmin();

    const id = idSchema.safeParse(formString(formData, "edition_id"));
    if (!id.success) {
      return { success: false, error: "Invalid edition" };
    }
    const hidden = formString(formData, "hidden");
    if (hidden !== "true" && hidden !== "false") {
      return { success: false, error: "Invalid value" };
    }

    await setProductEditionHiddenService(id.data, hidden === "true");
    revalidateProductPages();
    return { success: true };
  } catch (error) {
    console.error("Unexpected error in setProductEditionHiddenAction:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to update edition",
    };
  }
}

/** Save a new display order for a product's editions. */
export async function reorderProductEditionsAction(
  productId: string,
  editionIds: string[],
): Promise<ProductEditionMutationResult> {
  try {
    await requireAdmin();

    const parsed = reorderProductEditionsSchema.safeParse({
      product_id: productId,
      edition_ids: editionIds,
    });
    if (!parsed.success) {
      return { success: false, error: firstZodMessage(parsed.error) };
    }

    await reorderProductEditionsService(parsed.data);
    revalidateProductPages();
    return { success: true };
  } catch (error) {
    console.error("Unexpected error in reorderProductEditionsAction:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to reorder editions",
    };
  }
}

/** Editions of a product for admin pickers (e.g. admin "add to cart"). */
export async function getProductEditionsAction(
  productId: string,
): Promise<ProductEdition[]> {
  try {
    await requireAdmin();
    const id = idSchema.safeParse(productId);
    if (!id.success) return [];
    return await getProductEditionsService(id.data);
  } catch (error) {
    console.error("Unexpected error in getProductEditionsAction:", error);
    return [];
  }
}

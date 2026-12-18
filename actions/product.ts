"use server";

import { revalidatePath } from "next/cache";
import { revalidateStorefrontCatalog } from "@/lib/cache/revalidate-catalog";
import { z } from "zod";

import { requireAdmin } from "@/lib/auth/require-admin";
import { isMainEditionKey } from "@/lib/products/main-edition";
import {
  firstZodMessage,
  formBool,
  formString,
  formStringIfPresent,
} from "@/lib/actions/form-helpers";
import {
  createProductService,
  updateProductService,
  deleteProductService,
} from "@/services/product.service";
import { createProductWithVariantsSchema } from "@/lib/validators/product/create_with_variants";
import { updateProductSchema } from "@/lib/validators/product/update";
import {
  uploadAndAddProductImageService,
  changePrimaryProductImageService,
  deleteProductImageService,
} from "@/services/product_image.service";
import { addProductImageSchema } from "@/lib/validators/product_image/create";
import {
  createProductVariantService,
  createProductVariantForEditionsService,
  copyProductVariantToEditionsService,
  updateProductVariantService,
  deleteProductVariantService,
  getProductVariantsByProductIdService,
} from "@/services/product_variant.service";
import { getAdminProductsService } from "@/services/product.service";
import {
  createProductEditionService,
  updateMainEditionLabelService,
} from "@/services/product_edition.service";
import { createProductVariantSchema } from "@/lib/validators/product_variant/create";
import { updateProductVariantSchema } from "@/lib/validators/product_variant/update";
import type { ProductWithRelations } from "@/types/product";
import type { ProductVariant } from "@/types/product";
import { encryptOrderId } from "@/lib/utils/encryption";
import {
  collectFormDataFiles,
  getServerActionTotalUploadError,
} from "@/lib/constants/uploads";

const idSchema = z.string().uuid();

export type CreateProductActionResult =
  | {
      success: true;
      encryptedId: string;
      imageUploadFailed?: boolean;
      imageError?: string;
      variantCreateFailed?: boolean;
      variantError?: string;
      variantsCreated?: number;
    }
  | { success: false; error: string };

export type ProductMutationResult =
  | { success: true }
  | { success: false; error: string };

function actionErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof z.ZodError) {
    return firstZodMessage(error) || fallback;
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}

export async function createProductAction(
  formData: FormData,
): Promise<CreateProductActionResult> {
  try {
    const profile = await requireAdmin();

    const totalUploadError = getServerActionTotalUploadError(
      collectFormDataFiles(formData),
    );
    if (totalUploadError) {
      return { success: false, error: totalUploadError };
    }

    let variantsRaw: unknown = [];
    const variantsJson = formData.get("variants")?.toString();
    if (variantsJson) {
      try {
        variantsRaw = JSON.parse(variantsJson);
      } catch {
        return { success: false, error: "Invalid variants payload" };
      }
    }

    let editionsRaw: unknown = [];
    const editionsJson = formData.get("editions")?.toString();
    if (editionsJson) {
      try {
        editionsRaw = JSON.parse(editionsJson);
      } catch {
        return { success: false, error: "Invalid editions payload" };
      }
    }

    const priceRaw = formData.get("price");
    const parsed = createProductWithVariantsSchema.parse({
      name: formString(formData, "name") ?? undefined,
      description: formString(formData, "description"),
      slug: formString(formData, "slug") ?? "",
      brand_id: formString(formData, "brand_id"),
      category_id: formString(formData, "category_id"),
      sku: formString(formData, "sku"),
      price: priceRaw ? Number(priceRaw.toString()) : NaN,
      is_featured: formBool(formData, "is_featured"),
      is_trending: formBool(formData, "is_trending"),
      is_active: formBool(formData, "is_active"),
      main_edition_label: formString(formData, "main_edition_label"),
      editions: editionsRaw,
      variants: variantsRaw,
    });

    const {
      variants,
      editions: editionDrafts,
      main_edition_label: mainEditionLabelInput,
      ...productPayload
    } = parsed;

    const created = await createProductService(productPayload, profile.user_id);
    if (!created) {
      return { success: false, error: "Failed to create product" };
    }

    const encryptedId = encryptOrderId(created.id);
    let imageUploadFailed = false;
    let imageError: string | undefined;
    let variantCreateFailed = false;
    let variantError: string | undefined;
    let variantsCreated = 0;

    // Editions first (main product name, then each edition in form order),
    // so variant rows can be created for them. Form keys -> real ids.
    const editionIdByKey = new Map<string, string>();
    let editionsFailed = false;
    if (editionDrafts.length > 0) {
      try {
        if (mainEditionLabelInput) {
          await updateMainEditionLabelService({
            product_id: created.id,
            label: mainEditionLabelInput,
          });
        }
        for (let index = 0; index < editionDrafts.length; index += 1) {
          const draft = editionDrafts[index];
          const edition = await createProductEditionService({
            product_id: created.id,
            name: draft.name,
            description: draft.description,
            price: draft.price,
            sort_order: index,
            allow_free: draft.allow_free,
          });
          editionIdByKey.set(draft.key, edition.id);
        }
      } catch (error) {
        console.error("Error creating product editions on create:", error);
        editionsFailed = true;
        variantCreateFailed = true;
        variantError = `Product created, but its editions couldn't all be saved (${
          error instanceof Error ? error.message : "unknown error"
        }). No variants were added; finish the editions and variants on the product page.`;
      }
    }

    for (let index = 0; index < variants.length && !editionsFailed; index += 1) {
      const variant = variants[index];
      try {
        const variantInput = {
          product_id: created.id,
          color: variant.color,
          size: variant.size,
          material: variant.material,
          quantity_stock: variant.quantity_stock,
          sku_variant: variant.sku_variant,
          price_override: variant.price_override,
        };
        let createdVariant: ProductVariant | null;
        if (editionDrafts.length > 0) {
          // One row per chosen option (main product and/or editions).
          const choiceIds = Array.from(new Set(variant.edition_keys)).map((key) =>
            isMainEditionKey(key) ? key : editionIdByKey.get(key) ?? "",
          );
          if (choiceIds.some((id) => !id)) {
            throw new Error(`Variant ${index + 1} uses an edition that wasn't saved.`);
          }
          const rows = await createProductVariantForEditionsService(
            variantInput,
            choiceIds,
          );
          createdVariant = rows[0] ?? null;
          variantsCreated += Math.max(0, rows.length - 1);
        } else {
          createdVariant = await createProductVariantService(variantInput);
        }
        if (!createdVariant) {
          variantCreateFailed = true;
          variantError = "Failed to create product variant";
          break;
        }
        variantsCreated += 1;

        const variantImage = formData.get(`variant_image_${index}`);
        if (
          variantImage &&
          variantImage instanceof File &&
          variantImage.size > 0
        ) {
          const uploaded = await uploadAndAddProductImageService(
            created.id,
            variantImage,
            createdVariant.id,
          );
          if (!uploaded.success) {
            console.error(
              "Error uploading variant image on create:",
              uploaded.error,
            );
            imageUploadFailed = true;
            imageError = uploaded.error;
          }
        }
      } catch (error) {
        console.error("Error creating product variant on create:", error);
        variantCreateFailed = true;
        variantError =
          error instanceof Error
            ? error.message
            : "Failed to create product variant";
        break;
      }
    }

    const imageFile = formData.get("images");

    if (imageFile && imageFile instanceof File && imageFile.size > 0) {
      const uploaded = await uploadAndAddProductImageService(
        created.id,
        imageFile,
      );
      if (!uploaded.success) {
        console.error(
          "Error uploading product image on create:",
          uploaded.error,
        );
        imageUploadFailed = true;
        imageError = uploaded.error;
      }
    }

    revalidatePath("/admin/products");
    revalidatePath("/admin/products", "layout");
    revalidateStorefrontCatalog();

    if (imageUploadFailed || variantCreateFailed) {
      return {
        success: true,
        encryptedId,
        imageUploadFailed: imageUploadFailed || undefined,
        imageError,
        variantCreateFailed: variantCreateFailed || undefined,
        variantError,
        variantsCreated,
      };
    }

    return { success: true, encryptedId, variantsCreated };
  } catch (error) {
    console.error("Unexpected error in createProductAction:", error);
    return {
      success: false,
      error: actionErrorMessage(error, "Failed to create product"),
    };
  }
}

export async function updateProductAction(
  formData: FormData,
): Promise<ProductMutationResult> {
  try {
    await requireAdmin();

    const idRaw = formData.get("id")?.toString();
    const id = idSchema.parse(idRaw);

    const priceRaw = formData.has("price") ? formData.get("price") : null;
    const parsed = updateProductSchema.parse({
      name: formStringIfPresent(formData, "name") ?? undefined,
      description: formStringIfPresent(formData, "description"),
      slug: formStringIfPresent(formData, "slug") ?? undefined,
      brand_id: formStringIfPresent(formData, "brand_id"),
      category_id: formStringIfPresent(formData, "category_id"),
      sku: formStringIfPresent(formData, "sku"),
      price:
        priceRaw === null || priceRaw === undefined
          ? undefined
          : Number(priceRaw.toString()),
      is_featured: formBool(formData, "is_featured"),
      is_trending: formBool(formData, "is_trending"),
      is_active: formBool(formData, "is_active"),
    });

    const updated = await updateProductService(id, parsed);
    if (!updated) {
      return { success: false, error: "Failed to update product" };
    }

    revalidatePath("/admin/products");
    revalidatePath(`/admin/products/${id}`);
    revalidateStorefrontCatalog();
    return { success: true };
  } catch (error) {
    console.error("Unexpected error in updateProductAction:", error);
    return {
      success: false,
      error: actionErrorMessage(error, "Failed to update product"),
    };
  }
}

export async function deleteProductAction(
  formData: FormData,
): Promise<ProductMutationResult> {
  try {
    await requireAdmin();

    const idRaw = formData.get("id")?.toString();
    const id = idSchema.parse(idRaw);

    const ok = await deleteProductService(id);
    if (!ok) {
      return { success: false, error: "Failed to delete product" };
    }

    revalidatePath("/admin/products");
    revalidateStorefrontCatalog();
    return { success: true };
  } catch (error) {
    console.error("Unexpected error in deleteProductAction:", error);
    return {
      success: false,
      error: actionErrorMessage(error, "Failed to delete product"),
    };
  }
}

export async function addProductImageAction(formData: FormData): Promise<void> {
  try {
    await requireAdmin();

    const productIdRaw = formData.get("product_id")?.toString();
    const imageFile = formData.get("image");
    const variantIdRaw = formData.get("customised_product_id")?.toString();

    if (!productIdRaw) {
      throw new Error("Product ID is required");
    }

    if (!imageFile || !(imageFile instanceof File) || imageFile.size === 0) {
      throw new Error("Image file is required");
    }

    const parsed = addProductImageSchema.parse({
      product_id: productIdRaw,
      customised_product_id: variantIdRaw?.trim() ? variantIdRaw.trim() : null,
    });
    const productId = parsed.product_id;

    const result = await uploadAndAddProductImageService(
      productId,
      imageFile,
      parsed.customised_product_id ?? null,
    );
    if (!result.success) {
      throw new Error(
        result.error
          ? `Failed to upload or create product image: ${result.error}`
          : "Failed to upload or create product image",
      );
    }

    revalidatePath("/admin/products");
    revalidatePath(`/admin/products/${productId}`);
  } catch (error) {
    console.error("Unexpected error in addProductImageAction:", error);
    throw error;
  }
}

export async function changePrimaryProductImageAction(
  formData: FormData,
): Promise<void> {
  try {
    await requireAdmin();

    const productIdRaw = formData.get("product_id")?.toString();
    const imageIdRaw = formData.get("image_id")?.toString();

    if (!productIdRaw || !imageIdRaw) {
      throw new Error("Product ID and image ID are required");
    }

    // For image deletion we trust the incoming IDs from the UI and skip UUID validation,
    // since productId may in some cases come from non-UUID routes.
    const productId = productIdRaw;
    const imageId = imageIdRaw;

    const success = await changePrimaryProductImageService(productId, imageId);
    if (!success) {
      throw new Error("Failed to change primary product image");
    }

    revalidatePath("/admin/products");
    revalidatePath(`/admin/products/${productId}`);
  } catch (error) {
    console.error("Unexpected error in changePrimaryProductImageAction:", error);
    throw error;
  }
}

export async function deleteProductImageAction(
  formData: FormData,
): Promise<void> {
  try {
    await requireAdmin();

    const productIdRaw = formData.get("product_id")?.toString();
    const imageIdRaw = formData.get("image_id")?.toString();

    if (!productIdRaw || !imageIdRaw) {
      throw new Error("Product ID and image ID are required");
    }

    // For deleting images we don't strictly require UUID validation – just use raw strings.
    const productId = productIdRaw;
    const imageId = imageIdRaw;

    const success = await deleteProductImageService(productId, imageId);
    if (!success) {
      throw new Error("Failed to delete product image");
    }

    revalidatePath("/admin/products");
    revalidatePath(`/admin/products/${productId}`);
  } catch (error) {
    console.error("Unexpected error in deleteProductImageAction:", error);
    throw error;
  }
}

export async function createProductVariantAction(
  formData: FormData,
): Promise<{ success: true } | { success: false; error: string }> {
  try {
    await requireAdmin();

    const raw = {
      product_id: formData.get("product_id")?.toString(),
      color: formData.get("color")?.toString(),
      size: formData.get("size")?.toString(),
      material: formData.get("material")?.toString(),
      quantity_stock: formData.get("quantity_stock")?.toString(),
      sku_variant: formData.get("sku_variant")?.toString(),
      price_override: formData.get("price_override")?.toString(),
    };

    const parsed = createProductVariantSchema.safeParse({
      product_id: raw.product_id,
      color: raw.color ? raw.color.trim() || null : null,
      size: raw.size ? raw.size.trim() || null : null,
      material: raw.material ? raw.material.trim() || null : null,
      quantity_stock: raw.quantity_stock ? Number(raw.quantity_stock) : 0,
      sku_variant: raw.sku_variant ? raw.sku_variant.trim() || null : null,
      price_override: raw.price_override
        ? Number(raw.price_override)
        : null,
    });

    if (!parsed.success) {
      const first =
        parsed.error.issues[0]?.message ?? "Invalid variant data";
      return { success: false, error: first };
    }

    // One variant row per selected choice: an edition id, or "main" for the
    // main product. Nothing selected means the main product.
    const editionIds = formData
      .getAll("edition_ids")
      .map((value) => value.toString().trim())
      .filter(Boolean);
    const invalidEditionId = editionIds.find(
      (id) => !isMainEditionKey(id) && !idSchema.safeParse(id).success,
    );
    if (invalidEditionId) {
      return { success: false, error: "Invalid edition" };
    }

    // Several choices: each may have its own price override, sent as
    // "price_override_for:<edition id | main>" (empty = the choice's price).
    const priceOverrides: Record<string, number | null> = {};
    for (const [key, value] of formData.entries()) {
      if (!key.startsWith("price_override_for:")) continue;
      const choiceId = key.slice("price_override_for:".length);
      if (!editionIds.includes(choiceId)) continue;
      const raw = value.toString().trim();
      if (raw === "") {
        priceOverrides[choiceId] = null;
        continue;
      }
      const amount = Number(raw);
      if (!Number.isFinite(amount) || amount < 0 || amount > 99999999.99) {
        return { success: false, error: "Price override must be 0 or greater" };
      }
      priceOverrides[choiceId] = Math.round(amount * 100) / 100;
    }

    const createdRows = await createProductVariantForEditionsService(
      parsed.data,
      editionIds,
      priceOverrides,
    );
    const created = createdRows[0];
    if (!created) {
      return { success: false, error: "Failed to create product variant" };
    }

    const imageFile = formData.get("image");
    if (imageFile && imageFile instanceof File && imageFile.size > 0) {
      // The image is linked to the first created row; the storefront gallery
      // falls back to it for the same color in the other editions.
      const uploaded = await uploadAndAddProductImageService(
        created.product_id,
        imageFile,
        created.id,
      );
      if (!uploaded.success) {
        revalidatePath("/admin/products", "layout");
        revalidateStorefrontCatalog();
        return {
          success: false,
          error: uploaded.error
            ? `Variant created but image upload failed: ${uploaded.error}`
            : "Variant created but image upload failed",
        };
      }
    }

    revalidatePath("/admin/products", "layout");
    revalidateStorefrontCatalog();
    return { success: true };
  } catch (error) {
    console.error("Unexpected error in createProductVariantAction:", error);
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "Failed to create product variant",
    };
  }
}

/**
 * Copy a variant into other choices of its product (main product and/or
 * editions). Each copy is a new variant row; see copyProductVariantToEditionsService.
 */
export async function copyProductVariantToEditionsAction(
  variantId: string,
  targetIds: string[],
): Promise<{ success: true; count: number } | { success: false; error: string }> {
  try {
    await requireAdmin();

    const variantParsed = idSchema.safeParse(variantId);
    if (!variantParsed.success) {
      return { success: false, error: "Invalid variant ID" };
    }
    const ids = (Array.isArray(targetIds) ? targetIds : [])
      .map((id) => String(id).trim())
      .filter(Boolean);
    if (ids.some((id) => !isMainEditionKey(id) && !idSchema.safeParse(id).success)) {
      return { success: false, error: "Invalid edition" };
    }

    const created = await copyProductVariantToEditionsService(variantParsed.data, ids);

    revalidatePath("/admin/products", "layout");
    revalidateStorefrontCatalog();
    return { success: true, count: created.length };
  } catch (error) {
    console.error("Unexpected error in copyProductVariantToEditionsAction:", error);
    return {
      success: false,
      error: error instanceof Error ? error.message : "Failed to copy variant",
    };
  }
}

export async function updateProductVariantAction(
  formData: FormData,
): Promise<{ success: true } | { success: false; error: string }> {
  try {
    await requireAdmin();

    const variantIdRaw = formData.get("variant_id")?.toString();
    if (!variantIdRaw) {
      return { success: false, error: "Variant ID is required" };
    }

    const variantIdParsed = idSchema.safeParse(variantIdRaw);
    if (!variantIdParsed.success) {
      return { success: false, error: "Invalid variant ID" };
    }

    const raw = {
      product_id: formData.get("product_id")?.toString(),
      color: formData.get("color")?.toString(),
      size: formData.get("size")?.toString(),
      material: formData.get("material")?.toString(),
      quantity_stock: formData.get("quantity_stock")?.toString(),
      sku_variant: formData.get("sku_variant")?.toString(),
      price_override: formData.get("price_override")?.toString(),
    };

    const hasQuantityStock = formData.has("quantity_stock");
    const hasPriceOverride = formData.has("price_override");
    const hasEditionId = formData.has("edition_id");

    const updateData: {
      product_id?: string;
      edition_id?: string | null;
      color: string | null;
      size: string | null;
      material: string | null;
      quantity_stock?: number;
      sku_variant: string | null;
      price_override?: number | null;
    } = {
      product_id: raw.product_id,
      color: raw.color ? raw.color.trim() || null : null,
      size: raw.size ? raw.size.trim() || null : null,
      material: raw.material ? raw.material.trim() || null : null,
      sku_variant: raw.sku_variant ? raw.sku_variant.trim() || null : null,
    };

    if (hasQuantityStock) {
      const stockRaw = raw.quantity_stock?.trim() ?? "";
      updateData.quantity_stock = stockRaw === "" ? 0 : Number(stockRaw);
    }

    if (hasPriceOverride) {
      const priceRaw = raw.price_override?.trim() ?? "";
      updateData.price_override = priceRaw === "" ? null : Number(priceRaw);
    }

    if (hasEditionId) {
      const editionValue = formString(formData, "edition_id");
      updateData.edition_id = isMainEditionKey(editionValue) ? null : editionValue;
    }

    const parsed = updateProductVariantSchema.safeParse(updateData);
    if (!parsed.success) {
      const first =
        parsed.error.issues[0]?.message ?? "Invalid variant data";
      return { success: false, error: first };
    }

    const updated = await updateProductVariantService(
      variantIdParsed.data,
      parsed.data,
    );

    const imageFile = formData.get("image");
    if (imageFile && imageFile instanceof File && imageFile.size > 0) {
      const uploaded = await uploadAndAddProductImageService(
        updated.product_id,
        imageFile,
        updated.id,
      );
      if (!uploaded.success) {
        revalidatePath("/admin/products", "layout");
        revalidateStorefrontCatalog();
        return {
          success: false,
          error: uploaded.error
            ? `Variant updated but image upload failed: ${uploaded.error}`
            : "Variant updated but image upload failed",
        };
      }
    }

    revalidatePath("/admin/products", "layout");
    revalidateStorefrontCatalog();
    return { success: true };
  } catch (error) {
    console.error("Unexpected error in updateProductVariantAction:", error);
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "Failed to update product variant",
    };
  }
}

export async function deleteProductVariantAction(
  formData: FormData,
): Promise<{ success: true } | { success: false; error: string }> {
  try {
    await requireAdmin();

    const variantIdRaw = formData.get("variant_id")?.toString();
    if (!variantIdRaw) {
      return { success: false, error: "Variant ID is required" };
    }

    const variantIdParsed = idSchema.safeParse(variantIdRaw);
    if (!variantIdParsed.success) {
      return { success: false, error: "Invalid variant ID" };
    }

    const deleted = await deleteProductVariantService(variantIdParsed.data);
    if (!deleted) {
      return { success: false, error: "Failed to delete product variant" };
    }

    revalidatePath("/admin/products", "layout");
    revalidateStorefrontCatalog();
    return { success: true };
  } catch (error) {
    console.error("Unexpected error in deleteProductVariantAction:", error);
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "Failed to delete product variant",
    };
  }
}

/**
 * Get all products for admin (for dropdowns, etc.).
 */
export async function getAdminProductsAction(): Promise<ProductWithRelations[]> {
  try {
    await requireAdmin();

    return await getAdminProductsService();
  } catch (error) {
    console.error("Unexpected error in getAdminProductsAction:", error);
    return [];
  }
}

/**
 * Get all variants for a product.
 */
export async function getProductVariantsAction(
  productId: string,
): Promise<ProductVariant[]> {
  try {
    await requireAdmin();

    return await getProductVariantsByProductIdService(productId);
  } catch (error) {
    console.error("Unexpected error in getProductVariantsAction:", error);
    return [];
  }
}

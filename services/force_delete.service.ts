import { requireAdmin } from "@/lib/auth/require-admin";
import {
  forceDelete,
  getForceDeletePreview,
  getOrderDeletedItems,
} from "@/repositories/force_delete.repository";
import {
  extractStorageObjectPath,
  removeFiles,
} from "@/repositories/storage.repository";
import type {
  ForceDeletePreview,
  ForceDeleteResult,
  ForceDeleteTarget,
  OrderDeletedItem,
} from "@/types/force-delete";

/** Admin: what a force delete of this product/variant would remove. */
export async function getForceDeletePreviewService(
  target: ForceDeleteTarget,
): Promise<ForceDeletePreview> {
  await requireAdmin();
  return getForceDeletePreview(target);
}

/**
 * Admin: force delete a product or variant.
 * The database work is atomic. Image files are removed from storage only after
 * it succeeds; a storage failure is logged but doesn't undo the delete.
 */
export async function forceDeleteService(
  target: ForceDeleteTarget,
  confirmName: string,
): Promise<ForceDeleteResult & { imageCleanupFailed: boolean }> {
  const profile = await requireAdmin();
  const result = await forceDelete(target, confirmName, profile.user_id ?? null);

  const paths = result.image_urls
    .map((url) => extractStorageObjectPath(url, "products"))
    .filter((p): p is string => Boolean(p));

  let imageCleanupFailed = false;
  if (paths.length > 0) {
    const removed = await removeFiles("products", paths);
    if (!removed.success) {
      imageCleanupFailed = true;
      console.error(
        "Force delete succeeded but some image files could not be removed:",
        removed.error,
        paths,
      );
    }
  }

  return { ...result, imageCleanupFailed };
}

/** Admin: lines removed from this order by force deletes. */
export async function getOrderDeletedItemsService(
  orderId: string,
): Promise<OrderDeletedItem[]> {
  try {
    await requireAdmin();
  } catch {
    return [];
  }
  return getOrderDeletedItems(orderId);
}

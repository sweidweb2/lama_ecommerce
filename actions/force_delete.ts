"use server";

import { revalidatePath } from "next/cache";
import { revalidateStorefrontCatalog } from "@/lib/cache/revalidate-catalog";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/require-admin";
import { encryptOrderId } from "@/lib/utils/encryption";
import {
  forceDeleteService,
  getForceDeletePreviewService,
} from "@/services/force_delete.service";
import {
  ForceDeleteError,
  type ForceDeletePreview,
  type ForceDeleteTarget,
} from "@/types/force-delete";

const targetSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("product"), productId: z.string().uuid() }),
  z.object({ kind: z.literal("variant"), variantId: z.string().uuid() }),
]);

const confirmSchema = z.string().trim().min(1, "Type the product name to confirm").max(500);

export type ForceDeletePreviewActionResult =
  | { success: true; preview: ForceDeletePreview }
  | { success: false; error: string };

export type ForceDeleteActionResult =
  | {
      success: true;
      ordersDeleted: number;
      ordersAnnotated: number;
      imageCleanupFailed: boolean;
    }
  | { success: false; error: string; blocked?: boolean };

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof z.ZodError) return "Invalid request";
  if (error instanceof ForceDeleteError) return error.message;
  if (error instanceof Error && error.message === "Unauthorized") return "Unauthorized";
  return fallback;
}

export async function getForceDeletePreviewAction(
  target: ForceDeleteTarget,
): Promise<ForceDeletePreviewActionResult> {
  try {
    await requireAdmin();
    const parsed = targetSchema.parse(target);
    const preview = await getForceDeletePreviewService(parsed);
    return {
      success: true,
      preview: {
        ...preview,
        blocking_orders: preview.blocking_orders.map((order) => ({
          ...order,
          href: `/admin/orders/${encryptOrderId(order.id)}`,
        })),
      },
    };
  } catch (error) {
    console.error("Error in getForceDeletePreviewAction:", error);
    return {
      success: false,
      error: errorMessage(error, "Couldn't load what would be deleted."),
    };
  }
}

export async function forceDeleteAction(
  target: ForceDeleteTarget,
  confirmName: string,
): Promise<ForceDeleteActionResult> {
  try {
    await requireAdmin();
    const parsedTarget = targetSchema.parse(target);
    const parsedName = confirmSchema.parse(confirmName);

    const result = await forceDeleteService(parsedTarget, parsedName);

    revalidatePath("/admin/products", "layout");
    revalidatePath("/admin/orders", "layout");
    revalidatePath("/admin", "page");
    revalidateStorefrontCatalog();

    return {
      success: true,
      ordersDeleted: result.orders_deleted,
      ordersAnnotated: result.orders_annotated,
      imageCleanupFailed: result.imageCleanupFailed,
    };
  } catch (error) {
    console.error("Error in forceDeleteAction:", error);
    return {
      success: false,
      error: errorMessage(error, "Force delete failed. Nothing was deleted."),
      blocked: error instanceof ForceDeleteError && error.code === "BLOCKED",
    };
  }
}

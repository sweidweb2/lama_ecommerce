import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  ForceDeleteError,
  type ForceDeleteErrorCode,
  type ForceDeletePreview,
  type ForceDeleteResult,
  type ForceDeleteTarget,
  type OrderDeletedItem,
} from "@/types/force-delete";

const ERROR_PREFIX = /FORCE_DELETE_(BLOCKED|CONFIRM_MISMATCH|NOT_FOUND|BAD_INPUT):\s*(.*)/;

/** Turn a Postgres error raised by the force-delete functions into a typed error. */
export function toForceDeleteError(message: string | undefined): ForceDeleteError {
  const match = message?.match(ERROR_PREFIX);
  if (!match) {
    return new ForceDeleteError("UNKNOWN", "Force delete failed. Nothing was deleted.");
  }
  const code = match[1] as ForceDeleteErrorCode;
  const detail = match[2]?.trim();
  switch (code) {
    case "BLOCKED":
      return new ForceDeleteError(
        code,
        `Can't delete: ${detail || "open orders still contain this item"}.`,
      );
    case "CONFIRM_MISMATCH":
      return new ForceDeleteError(code, "The name you typed doesn't match the product name.");
    case "NOT_FOUND":
      return new ForceDeleteError(code, "This item no longer exists.");
    default:
      return new ForceDeleteError(code, detail || "Invalid force delete request.");
  }
}

function targetArgs(target: ForceDeleteTarget) {
  return target.kind === "product"
    ? { p_product_id: target.productId, p_variant_id: null }
    : { p_product_id: null, p_variant_id: target.variantId };
}

/** What a force delete would remove (and whether open orders block it). */
export async function getForceDeletePreview(
  target: ForceDeleteTarget,
): Promise<ForceDeletePreview> {
  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase.rpc(
    "admin_force_delete_preview",
    targetArgs(target),
  );
  if (error) {
    console.error("Error in admin_force_delete_preview RPC:", error);
    throw toForceDeleteError(error.message);
  }
  return data as unknown as ForceDeletePreview;
}

/**
 * Permanently delete a product or variant with everything that depends on it.
 * Runs as a single database transaction; on any error nothing is deleted.
 */
export async function forceDelete(
  target: ForceDeleteTarget,
  confirmName: string,
  adminUserId: string | null,
): Promise<ForceDeleteResult> {
  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase.rpc("admin_force_delete", {
    ...targetArgs(target),
    p_confirm_name: confirmName,
    p_admin_id: adminUserId,
  });
  if (error) {
    console.error("Error in admin_force_delete RPC:", error);
    throw toForceDeleteError(error.message);
  }
  const result = data as unknown as ForceDeleteResult;
  return { ...result, image_urls: result.image_urls ?? [] };
}

/** Lines removed from an order by force deletes, oldest first. */
export async function getOrderDeletedItems(
  orderId: string,
): Promise<OrderDeletedItem[]> {
  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("order_deleted_items")
    .select(
      "id, order_id, product_id, customised_product_id, product_name, size, color, material, quantity, price_snapshot, deleted_at",
    )
    .eq("order_id", orderId)
    .order("deleted_at", { ascending: true });

  if (error) {
    console.error("Error fetching order_deleted_items:", error);
    return [];
  }
  return (data ?? []) as OrderDeletedItem[];
}

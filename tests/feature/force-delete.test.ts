import { beforeEach, describe, expect, it, vi } from "vitest";
import { adminProfile } from "../helpers/mocks";
import { ForceDeleteError } from "@/types/force-delete";

const requireAdmin = vi.fn();
const rpc = vi.fn();
const removeFiles = vi.fn();
const revalidatePath = vi.fn();

vi.mock("@/lib/auth/require-admin", () => ({
  requireAdmin: (...args: unknown[]) => requireAdmin(...args),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: () => ({ rpc: (...args: unknown[]) => rpc(...args) }),
}));

vi.mock("@/repositories/storage.repository", async () => {
  const actual = await vi.importActual<typeof import("@/repositories/storage.repository")>(
    "@/repositories/storage.repository",
  );
  return {
    extractStorageObjectPath: actual.extractStorageObjectPath,
    removeFiles: (...args: unknown[]) => removeFiles(...args),
  };
});

vi.mock("next/cache", () => ({
  revalidatePath: (...args: unknown[]) => revalidatePath(...args),
}));

vi.mock("@/lib/utils/encryption", () => ({
  encryptOrderId: (id: string) => `enc-${id}`,
}));

const productId = "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11";
const variantId = "b1eebc99-9c0b-4ef8-bb6d-6bb9bd380a22";
const orderId = "c2eebc99-9c0b-4ef8-bb6d-6bb9bd380a33";

const imageUrl =
  "https://x.supabase.co/storage/v1/object/public/products/products/p1/photo.jpg";

const basePreview = {
  kind: "product",
  product_id: productId,
  product_name: "Black Hoodie",
  variant: null,
  can_delete: true,
  blocking_orders: [],
  orders_affected: 0,
  orders_to_delete: 0,
  orders_to_annotate: 0,
  order_lines: 0,
  cart_items: 0,
  wishlist_items: 0,
  variants: 2,
  is_last_variant: false,
  images: 1,
  reviews: 0,
  questions: 0,
  answers: 0,
  views: 0,
};

describe("force delete: error mapping", () => {
  it("maps database error prefixes to friendly typed errors", async () => {
    const { toForceDeleteError } = await import("@/repositories/force_delete.repository");

    const blocked = toForceDeleteError(
      "FORCE_DELETE_BLOCKED: 2 open order(s) still contain this item",
    );
    expect(blocked.code).toBe("BLOCKED");
    expect(blocked.message).toContain("2 open order(s)");

    expect(toForceDeleteError("FORCE_DELETE_CONFIRM_MISMATCH: x").code).toBe(
      "CONFIRM_MISMATCH",
    );
    expect(toForceDeleteError("FORCE_DELETE_NOT_FOUND: product not found").code).toBe(
      "NOT_FOUND",
    );
    expect(toForceDeleteError("FORCE_DELETE_BAD_INPUT: nope").code).toBe("BAD_INPUT");

    const unknown = toForceDeleteError("connection reset");
    expect(unknown.code).toBe("UNKNOWN");
    expect(unknown.message).toContain("Nothing was deleted");
  });
});

describe("force_delete.service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
  });

  it("rejects non-admins before touching the database", async () => {
    requireAdmin.mockRejectedValue(new Error("Unauthorized"));
    const { forceDeleteService, getForceDeletePreviewService } = await import(
      "@/services/force_delete.service"
    );

    await expect(
      getForceDeletePreviewService({ kind: "product", productId }),
    ).rejects.toThrow("Unauthorized");
    await expect(
      forceDeleteService({ kind: "product", productId }, "Black Hoodie"),
    ).rejects.toThrow("Unauthorized");
    expect(rpc).not.toHaveBeenCalled();
    expect(removeFiles).not.toHaveBeenCalled();
  });

  it("previews a variant with the right RPC arguments", async () => {
    requireAdmin.mockResolvedValue(adminProfile);
    rpc.mockResolvedValue({ data: { ...basePreview, kind: "variant" }, error: null });
    const { getForceDeletePreviewService } = await import("@/services/force_delete.service");

    const preview = await getForceDeletePreviewService({ kind: "variant", variantId });

    expect(rpc).toHaveBeenCalledWith("admin_force_delete_preview", {
      p_product_id: null,
      p_variant_id: variantId,
    });
    expect(preview.kind).toBe("variant");
  });

  it("deletes, records the admin, then removes image files", async () => {
    requireAdmin.mockResolvedValue(adminProfile);
    rpc.mockResolvedValue({
      data: {
        kind: "product",
        product_id: productId,
        orders_deleted: 1,
        orders_annotated: 2,
        lines_recorded: 2,
        image_urls: [imageUrl],
      },
      error: null,
    });
    removeFiles.mockResolvedValue({ success: true });
    const { forceDeleteService } = await import("@/services/force_delete.service");

    const result = await forceDeleteService({ kind: "product", productId }, "Black Hoodie");

    expect(rpc).toHaveBeenCalledWith("admin_force_delete", {
      p_product_id: productId,
      p_variant_id: null,
      p_confirm_name: "Black Hoodie",
      p_admin_id: adminProfile.user_id,
    });
    expect(removeFiles).toHaveBeenCalledWith("products", ["products/p1/photo.jpg"]);
    expect(result.imageCleanupFailed).toBe(false);
    expect(result.orders_deleted).toBe(1);
  });

  it("does not remove files when the database delete fails", async () => {
    requireAdmin.mockResolvedValue(adminProfile);
    rpc.mockResolvedValue({
      data: null,
      error: { message: "FORCE_DELETE_BLOCKED: 1 open order(s) still contain this item" },
    });
    const { forceDeleteService } = await import("@/services/force_delete.service");

    await expect(
      forceDeleteService({ kind: "product", productId }, "Black Hoodie"),
    ).rejects.toMatchObject({ code: "BLOCKED" });
    expect(removeFiles).not.toHaveBeenCalled();
  });

  it("reports a storage cleanup failure without failing the delete", async () => {
    requireAdmin.mockResolvedValue(adminProfile);
    rpc.mockResolvedValue({
      data: {
        kind: "variant",
        product_id: productId,
        orders_deleted: 0,
        orders_annotated: 0,
        lines_recorded: 0,
        image_urls: [imageUrl],
      },
      error: null,
    });
    removeFiles.mockResolvedValue({ success: false, error: "storage down" });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { forceDeleteService } = await import("@/services/force_delete.service");

    const result = await forceDeleteService({ kind: "variant", variantId }, "Black Hoodie");
    expect(result.imageCleanupFailed).toBe(true);
  });

  it("order deleted items are hidden from non-admins", async () => {
    requireAdmin.mockRejectedValue(new Error("Unauthorized"));
    const { getOrderDeletedItemsService } = await import("@/services/force_delete.service");
    await expect(getOrderDeletedItemsService(orderId)).resolves.toEqual([]);
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("force_delete actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("rejects an invalid id without calling the database", async () => {
    requireAdmin.mockResolvedValue(adminProfile);
    const { forceDeleteAction } = await import("@/actions/force_delete");

    const result = await forceDeleteAction({ kind: "product", productId: "not-a-uuid" }, "x");
    expect(result).toEqual({ success: false, error: "Invalid request", blocked: false });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("requires a confirmation name", async () => {
    requireAdmin.mockResolvedValue(adminProfile);
    const { forceDeleteAction } = await import("@/actions/force_delete");

    const result = await forceDeleteAction({ kind: "product", productId }, "   ");
    expect(result.success).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("returns blocked=true when open orders block the delete", async () => {
    requireAdmin.mockResolvedValue(adminProfile);
    rpc.mockResolvedValue({
      data: null,
      error: { message: "FORCE_DELETE_BLOCKED: 1 open order(s) still contain this item" },
    });
    const { forceDeleteAction } = await import("@/actions/force_delete");

    const result = await forceDeleteAction({ kind: "product", productId }, "Black Hoodie");
    expect(result).toMatchObject({ success: false, blocked: true });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("revalidates admin pages after a successful delete", async () => {
    requireAdmin.mockResolvedValue(adminProfile);
    rpc.mockResolvedValue({
      data: {
        kind: "product",
        product_id: productId,
        orders_deleted: 0,
        orders_annotated: 1,
        lines_recorded: 1,
        image_urls: [],
      },
      error: null,
    });
    const { forceDeleteAction } = await import("@/actions/force_delete");

    const result = await forceDeleteAction({ kind: "product", productId }, "Black Hoodie");
    expect(result).toEqual({
      success: true,
      ordersDeleted: 0,
      ordersAnnotated: 1,
      imageCleanupFailed: false,
    });
    expect(revalidatePath).toHaveBeenCalledWith("/admin/products", "layout");
    expect(revalidatePath).toHaveBeenCalledWith("/admin/orders", "layout");
    expect(removeFiles).not.toHaveBeenCalled();
  });

  it("preview adds admin order links for blocking orders", async () => {
    requireAdmin.mockResolvedValue(adminProfile);
    rpc.mockResolvedValue({
      data: {
        ...basePreview,
        can_delete: false,
        blocking_orders: [
          { id: orderId, status: "shipped", payment_status: "paid", created_at: null },
        ],
      },
      error: null,
    });
    const { getForceDeletePreviewAction } = await import("@/actions/force_delete");

    const result = await getForceDeletePreviewAction({ kind: "product", productId });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.preview.blocking_orders[0].href).toBe(`/admin/orders/enc-${orderId}`);
    }
  });

  it("non-admins get Unauthorized", async () => {
    requireAdmin.mockRejectedValue(new Error("Unauthorized"));
    const { getForceDeletePreviewAction, forceDeleteAction } = await import(
      "@/actions/force_delete"
    );
    await expect(
      getForceDeletePreviewAction({ kind: "product", productId }),
    ).resolves.toEqual({ success: false, error: "Unauthorized" });
    await expect(
      forceDeleteAction({ kind: "product", productId }, "Black Hoodie"),
    ).resolves.toMatchObject({ success: false, error: "Unauthorized" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("ForceDeleteError keeps its code", () => {
    const err = new ForceDeleteError("BLOCKED", "x");
    expect(err).toBeInstanceOf(Error);
    expect(err.code).toBe("BLOCKED");
  });
});

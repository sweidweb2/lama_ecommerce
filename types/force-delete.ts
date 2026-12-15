/** What the admin is force-deleting. */
export type ForceDeleteTarget =
  | { kind: "product"; productId: string }
  | { kind: "variant"; variantId: string };

export type OpenOrderStatus = "pending" | "processing" | "packed" | "shipped";

export interface ForceDeleteBlockingOrder {
  id: string;
  status: OpenOrderStatus;
  payment_status: string;
  created_at: string | null;
  /** Admin order page link (added by the server action). */
  href?: string;
}

/** Result of admin_force_delete_preview: what would be lost. */
export interface ForceDeletePreview {
  kind: "product" | "variant";
  product_id: string;
  product_name: string;
  variant: {
    id: string;
    size: string | null;
    color: string | null;
    material: string | null;
    sku: string | null;
  } | null;
  can_delete: boolean;
  blocking_orders: ForceDeleteBlockingOrder[];
  /** Closed orders containing the item. */
  orders_affected: number;
  /** Closed orders that only contain the item: deleted with payment + shipment. */
  orders_to_delete: number;
  /** Closed orders that keep other items: removed lines are recorded, amounts unchanged. */
  orders_to_annotate: number;
  order_lines: number;
  cart_items: number;
  wishlist_items: number;
  variants: number;
  is_last_variant: boolean;
  images: number;
  reviews: number;
  questions: number;
  answers: number;
  views: number;
}

/** Result of admin_force_delete. */
export interface ForceDeleteResult {
  kind: "product" | "variant";
  product_id: string;
  orders_deleted: number;
  orders_annotated: number;
  lines_recorded: number;
  image_urls: string[];
}

/** A line removed from a surviving order by a force delete. */
export interface OrderDeletedItem {
  id: string;
  order_id: string;
  product_id: string | null;
  customised_product_id: string | null;
  product_name: string | null;
  size: string | null;
  color: string | null;
  material: string | null;
  quantity: number;
  price_snapshot: number | null;
  deleted_at: string;
}

export type ForceDeleteErrorCode =
  | "BLOCKED"
  | "CONFIRM_MISMATCH"
  | "NOT_FOUND"
  | "BAD_INPUT"
  | "UNKNOWN";

export class ForceDeleteError extends Error {
  constructor(
    public readonly code: ForceDeleteErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ForceDeleteError";
  }
}

import { AlertTriangle } from "lucide-react"
import { formatDate, formatPrice } from "@/lib/utils"
import type { OrderDeletedItem } from "@/types/force-delete"

/**
 * Shown on an order that lost lines to a product/variant force delete.
 * The order's stored amounts were intentionally left unchanged.
 */
export function DeletedItemsNotice({ items }: { items: OrderDeletedItem[] }) {
  if (items.length === 0) return null

  return (
    <div
      role="note"
      className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-amber-900"
      data-testid="order-deleted-items"
    >
      <div className="flex gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
        <div className="min-w-0 space-y-2 text-sm">
          <p className="font-semibold">
            {items.length === 1
              ? "An item in this order was permanently deleted"
              : `${items.length} items in this order were permanently deleted`}
          </p>
          <ul className="space-y-1">
            {items.map((item) => {
              const details = [item.color, item.size, item.material].filter(Boolean).join(" / ")
              return (
                <li key={item.id} className="break-words">
                  <span className="font-medium">{item.product_name ?? "Deleted product"}</span>
                  {details && <span>, {details}</span>}
                  <span> ×{item.quantity}</span>
                  {item.price_snapshot != null && (
                    <span>, {formatPrice(item.price_snapshot)} each</span>
                  )}
                  <span className="text-amber-700"> (deleted {formatDate(item.deleted_at)})</span>
                </li>
              )
            })}
          </ul>
          <p className="text-amber-800">
            The order totals below were not changed, so they may not match the remaining items.
          </p>
        </div>
      </div>
    </div>
  )
}

import { AlertTriangle } from "lucide-react"
import { formatDate, formatPrice } from "@/lib/utils"
import type { OrderDeletedItem } from "@/types/force-delete"

/**
 * Shown on an order whose product/variant was later force-deleted from the
 * catalog. The order keeps its lines and amounts; this only explains why a
 * line no longer links to a product. (Older force deletes removed the line.)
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
              ? "A product in this order was deleted from the catalog"
              : `${items.length} products in this order were deleted from the catalog`}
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
                  <span className="text-amber-700"> (removed from catalog {formatDate(item.deleted_at)})</span>
                </li>
              )
            })}
          </ul>
          <p className="text-amber-800">
            The order line and its price are kept. Orders changed by an older delete may show fewer lines than their totals.
          </p>
        </div>
      </div>
    </div>
  )
}

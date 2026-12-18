'use client'

import { useEffect, useState } from "react"
import { AlertTriangle, Loader2, Lock } from "lucide-react"
import { toast } from "sonner"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import Link from "@/components/ui/link"
import {
  forceDeleteAction,
  getForceDeletePreviewAction,
} from "@/actions/force_delete"
import type { ForceDeletePreview, ForceDeleteTarget } from "@/types/force-delete"
import { formatShortOrderId } from "@/lib/orders/order-display"

interface ForceDeleteDialogProps {
  target: ForceDeleteTarget
  /** Product name the admin must type to confirm. */
  productName: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onDeleted?: () => void
}

function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`
}

function variantLabel(v: ForceDeletePreview["variant"]) {
  if (!v) return null
  return [v.color, v.size, v.material].filter(Boolean).join(" / ") || "Variant"
}

/** Lines describing what will be permanently removed. Zero counts are skipped. */
function lossLines(p: ForceDeletePreview): string[] {
  const lines: string[] = []
  if (p.kind === "product" && p.variants > 0) {
    lines.push(`${plural(p.variants, "variant")} (sizes / colors)`)
  }
  if (p.images > 0) {
    lines.push(
      p.kind === "product"
        ? `${plural(p.images, "photo")}, including the files`
        : `${plural(p.images, "photo")} linked to this variant, including the files`,
    )
  }
  if (p.cart_items > 0) lines.push(`${plural(p.cart_items, "customer cart entry", "customer cart entries")}`)
  if (p.wishlist_items > 0) lines.push(`${plural(p.wishlist_items, "wishlist entry", "wishlist entries")}`)
  if (p.reviews > 0) lines.push(`${plural(p.reviews, "review")}`)
  if (p.questions > 0) {
    lines.push(
      `${plural(p.questions, "customer question")}${p.answers > 0 ? ` and ${plural(p.answers, "answer")}` : ""}`,
    )
  }
  if (p.views > 0) lines.push(`View history and stats (${plural(p.views, "view")})`)
  return lines
}

const STATUS_LABEL: Record<string, string> = {
  pending: "Pending",
  processing: "Processing",
  packed: "Packed",
  shipped: "Shipped",
}

export function ForceDeleteDialog({
  target,
  productName,
  open,
  onOpenChange,
  onDeleted,
}: ForceDeleteDialogProps) {
  const [preview, setPreview] = useState<ForceDeletePreview | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [confirmText, setConfirmText] = useState("")
  const [deleting, setDeleting] = useState(false)

  const targetKey = target.kind === "product" ? target.productId : target.variantId

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setPreview(null)
    setLoadError(null)
    setConfirmText("")
    setLoading(true)
    getForceDeletePreviewAction(target)
      .then((result) => {
        if (cancelled) return
        if (result.success) setPreview(result.preview)
        else setLoadError(result.error)
      })
      .catch(() => {
        if (!cancelled) setLoadError("Couldn't load what would be deleted.")
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, target.kind, targetKey])

  const expectedName = (preview?.product_name ?? productName).trim()
  const nameMatches = confirmText.trim() === expectedName && expectedName.length > 0
  const canDelete = Boolean(preview?.can_delete) && nameMatches && !deleting

  const handleDelete = async () => {
    if (!canDelete) return
    setDeleting(true)
    try {
      const result = await forceDeleteAction(target, confirmText)
      if (!result.success) {
        toast.error("Force delete failed", { description: result.error })
        if (result.blocked) {
          // Someone placed or reopened an order meanwhile: refresh the preview.
          const fresh = await getForceDeletePreviewAction(target)
          if (fresh.success) setPreview(fresh.preview)
        }
        return
      }
      toast.success(
        target.kind === "product" ? "Product permanently deleted" : "Variant permanently deleted",
        result.imageCleanupFailed
          ? { description: "Some photo files couldn't be removed from storage." }
          : undefined,
      )
      onOpenChange(false)
      onDeleted?.()
    } catch {
      toast.error("Force delete failed", { description: "Nothing was deleted." })
    } finally {
      setDeleting(false)
    }
  }

  const title = target.kind === "product" ? "Force delete product" : "Force delete variant"
  const label = variantLabel(preview?.variant ?? null)

  return (
    <Dialog open={open} onOpenChange={(next) => !deleting && onOpenChange(next)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-red-600">
            <AlertTriangle className="h-5 w-5" />
            {title}
          </DialogTitle>
          <DialogDescription>
            <span className="font-semibold text-foreground">{expectedName}</span>
            {label && <span className="text-foreground"> · {label}</span>}
          </DialogDescription>
        </DialogHeader>

        {loading && (
          <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            Checking everything linked to it…
          </div>
        )}

        {loadError && (
          <p className="py-4 text-sm font-medium text-destructive">{loadError}</p>
        )}

        {preview && !preview.can_delete && (
          <div className="space-y-3 text-sm" data-testid="force-delete-blocked">
            <div className="flex gap-3 rounded-md border border-red-200 bg-red-50 p-3 text-red-800">
              <Lock className="mt-0.5 h-4 w-4 shrink-0" />
              <p>
                Can&apos;t delete: this item is in{" "}
                <span className="font-semibold">
                  {plural(preview.blocking_orders.length, "open order")}
                </span>
                . Finish, cancel or return {preview.blocking_orders.length === 1 ? "it" : "them"} first.
              </p>
            </div>
            <ul className="max-h-48 space-y-1 overflow-y-auto">
              {preview.blocking_orders.map((order) => (
                <li
                  key={order.id}
                  className="flex items-center justify-between gap-2 rounded border px-3 py-2"
                >
                  {order.href ? (
                    <Link href={order.href} className="truncate font-mono text-xs hover:underline">
                      Order #{formatShortOrderId(order.id)}
                    </Link>
                  ) : (
                    <span className="truncate font-mono text-xs">Order #{formatShortOrderId(order.id)}</span>
                  )}
                  <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs">
                    {STATUS_LABEL[order.status] ?? order.status}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {preview && preview.can_delete && (
          <div className="space-y-4 text-sm" data-testid="force-delete-summary">
            <div className="rounded-md border border-red-200 bg-red-50 p-3 text-red-900">
              <p className="mb-2 font-medium">
                This permanently deletes the {target.kind === "product" ? "product" : "variant"} and:
              </p>
              {lossLines(preview).length > 0 ? (
                <ul className="list-disc space-y-1 pl-5">
                  {lossLines(preview).map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              ) : (
                <p>Nothing else is linked to it.</p>
              )}
            </div>
            {preview.orders_affected > 0 && (
              <p className="text-muted-foreground" data-testid="force-delete-orders-kept">
                {preview.orders_affected === 1
                  ? "1 past order contains this item. It is kept with all its lines, payment and amounts; the line keeps the product name, options and price but no longer links to the product."
                  : `${preview.orders_affected} past orders contain this item. They are kept with all their lines, payments and amounts; the lines keep the product name, options and price but no longer link to the product.`}
              </p>
            )}
            {preview.is_last_variant && (
              <p className="text-amber-700">
                This is the product&apos;s last variant. The product will have no sizes or colors left to sell.
              </p>
            )}
            <p className="text-muted-foreground">
              Revenue totals don&apos;t change, but best-seller lists will no longer show it. This can&apos;t be undone.
            </p>
            <div className="space-y-2">
              <label htmlFor="force-delete-confirm" className="block font-medium text-foreground">
                Type <span className="font-semibold">{expectedName}</span> to confirm
              </label>
              <Input
                id="force-delete-confirm"
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                autoComplete="off"
                disabled={deleting}
                placeholder={expectedName}
              />
            </div>
          </div>
        )}

        <DialogFooter className="mt-2 flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={deleting}
          >
            {preview && !preview.can_delete ? "Close" : "Cancel"}
          </Button>
          {preview?.can_delete && (
            <Button
              type="button"
              variant="destructive"
              onClick={handleDelete}
              disabled={!canDelete}
              loading={deleting}
            >
              Delete permanently
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

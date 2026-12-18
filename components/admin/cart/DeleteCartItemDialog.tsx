'use client'

import { useRouter } from "next/navigation"
import {
  AdminDeleteDialog,
  toAdminActionResult,
} from "@/components/admin/shared/admin-delete-dialog"
import { deleteCartItemForAdminAction } from "@/actions/cart"
import type { CartItem } from "./EditCartItemDialog"

interface DeleteCartItemDialogProps {
  cartItem: CartItem
  onDelete?: (cartItemId: string) => void | Promise<void>
  showText?: boolean
}

export function DeleteCartItemDialog({ cartItem, onDelete, showText = false }: DeleteCartItemDialogProps) {
  const router = useRouter()

  const itemDescription = cartItem.product_name
    ? `${cartItem.product_name} (Qty: ${cartItem.quantity})`
    : `Cart Item ${cartItem.id}`

  return (
    <AdminDeleteDialog
      title="Delete Cart Item"
      entityLabel="cart item"
      ariaLabel={`Delete cart item ${cartItem.id}`}
      confirmLabel="Delete Item"
      showText={showText}
      toastMessages={{
        success: onDelete ? undefined : "Cart item deleted successfully",
        errorTitle: "Failed to delete cart item",
      }}
      description={
        <>
          <p>
            Are you sure you want to remove{" "}
            <span className="font-semibold text-foreground">{itemDescription}</span> from the cart?
          </p>
          <p>This action cannot be undone.</p>
        </>
      }
      onConfirm={async () => {
        if (onDelete) {
          await onDelete(cartItem.id)
          return { success: true as const }
        }
        const result = toAdminActionResult(
          await deleteCartItemForAdminAction(cartItem.id, cartItem.cart_id),
          "Failed to delete cart item",
        )
        if (result.success) router.refresh()
        return result
      }}
    />
  )
}

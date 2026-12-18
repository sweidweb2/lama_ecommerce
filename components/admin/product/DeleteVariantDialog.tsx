'use client'

import { useState } from "react"
import { useRouter } from "next/navigation"
import { ConfirmDialog } from "@/components/common/ConfirmDialog"
import { Button } from "@/components/ui/button"
import { Trash2 } from "lucide-react"
import { deleteProductVariantAction } from "@/actions/product"
import { toast } from "sonner"
import type { ProductVariant } from "./VariantsTable"
import { ForceDeleteDialog } from "./ForceDeleteDialog"

interface DeleteVariantDialogProps {
  variant: ProductVariant
  /** Parent product name, typed by the admin to confirm a force delete. */
  productName?: string
}

export function DeleteVariantDialog({ variant, productName }: DeleteVariantDialogProps) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [forceOpen, setForceOpen] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleDelete = async () => {
    setIsDeleting(true)
    setError(null)
    try {
      const formData = new FormData()
      formData.set("variant_id", variant.id)
      formData.set("product_id", variant.product_id)

      const result = await deleteProductVariantAction(formData)

      if (!result.success) {
        setError(result.error)
        toast.error(result.error)
        return
      }

      toast.success("Variant deleted")
      router.refresh()
      setOpen(false)
    } catch (err) {
      console.error("Error deleting variant:", err)
      const message =
        err instanceof Error
          ? err.message
          : "Failed to delete variant. Please try again."
      setError(message)
      toast.error(message)
    } finally {
      setIsDeleting(false)
    }
  }

  const variantDescription = [
    variant.color && `Color: ${variant.color}`,
    variant.size && `Size: ${variant.size}`,
    variant.material && `Material: ${variant.material}`,
  ].filter(Boolean).join(", ") || "Variant"

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        onClick={() => {
          setError(null)
          setOpen(true)
        }}
        aria-label={`Delete variant ${variant.id}`}
      >
        <Trash2 className="h-4 w-4" />
      </Button>

      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Delete Product Variant"
        description={
          <>
            <p>Are you sure you want to delete this variant?</p>
            <p className="font-semibold text-foreground">{variantDescription}</p>
            <p>
              This action cannot be undone. Variants with order history, cart
              items, or wishlist items cannot be deleted here. Use{" "}
              <span className="font-medium text-foreground">Force delete</span> for those.
            </p>
            {error && (
              <p className="text-sm text-destructive font-medium">{error}</p>
            )}
          </>
        }
        confirmLabel="Delete Variant"
        loading={isDeleting}
        onConfirm={handleDelete}
        footerStart={
          <Button
            type="button"
            variant="ghost"
            className="text-destructive hover:bg-destructive/10 hover:text-destructive"
            onClick={() => {
              setOpen(false)
              setForceOpen(true)
            }}
            disabled={isDeleting}
          >
            Force delete…
          </Button>
        }
      />

      <ForceDeleteDialog
        target={{ kind: "variant", variantId: variant.id }}
        productName={productName ?? ""}
        open={forceOpen}
        onOpenChange={setForceOpen}
        onDeleted={() => router.refresh()}
      />
    </>
  )
}

'use client'

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Pencil, Plus, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import {
  createProductEditionAction,
  deleteProductEditionAction,
  updateProductEditionAction,
} from "@/actions/product_edition"
import {
  EDITION_DESCRIPTION_MAX,
  EDITION_NAME_MAX,
} from "@/lib/validators/product_edition/base"
import { resolveEditionPrice } from "@/lib/pricing/variant-price"
import { formatPrice } from "@/lib/utils"
import type { ProductEdition } from "@/types/product"

interface ProductEditionsManagerProps {
  productId: string
  productPrice: number
  editions: ProductEdition[]
  /** Number of variants per edition id (blocks delete, shown as a badge). */
  variantCountByEdition: Record<string, number>
  /** Variants of the product with no edition (only before the first edition). */
  variantsWithoutEdition: number
}

interface EditionFormState {
  name: string
  description: string
  price: string
  sortOrder: string
}

const EMPTY_FORM: EditionFormState = {
  name: "",
  description: "",
  price: "",
  sortOrder: "",
}

function toFormState(edition: ProductEdition): EditionFormState {
  return {
    name: edition.name,
    description: edition.description ?? "",
    price: edition.price === null ? "" : edition.price.toString(),
    sortOrder: edition.sort_order.toString(),
  }
}

/**
 * Admin card to manage a product's editions (e.g. "Original" / "Copy A").
 * Each edition has its own name, description and optional price.
 */
export function ProductEditionsManager({
  productId,
  productPrice,
  editions,
  variantCountByEdition,
  variantsWithoutEdition,
}: ProductEditionsManagerProps) {
  const router = useRouter()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<ProductEdition | null>(null)
  const [form, setForm] = useState<EditionFormState>(EMPTY_FORM)
  const [formError, setFormError] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [deleting, setDeleting] = useState<ProductEdition | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)

  const isFirstEdition = editions.length === 0

  const openCreate = () => {
    setEditing(null)
    setForm({ ...EMPTY_FORM, sortOrder: editions.length.toString() })
    setFormError(null)
    setDialogOpen(true)
  }

  const openEdit = (edition: ProductEdition) => {
    setEditing(edition)
    setForm(toFormState(edition))
    setFormError(null)
    setDialogOpen(true)
  }

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault()
    setFormError(null)

    const name = form.name.trim()
    if (!name) {
      setFormError("Edition name is required")
      return
    }
    const priceRaw = form.price.trim()
    if (priceRaw !== "" && (!Number.isFinite(Number(priceRaw)) || Number(priceRaw) < 0)) {
      setFormError("Price must be 0 or greater")
      return
    }

    const formData = new FormData()
    formData.set("product_id", productId)
    formData.set("name", name)
    formData.set("description", form.description.trim())
    formData.set("price", priceRaw)
    formData.set("sort_order", form.sortOrder.trim())
    if (editing) formData.set("edition_id", editing.id)

    setIsSaving(true)
    try {
      const result = editing
        ? await updateProductEditionAction(formData)
        : await createProductEditionAction(formData)

      if (!result.success) {
        setFormError(result.error)
        toast.error(result.error)
        return
      }

      toast.success(editing ? "Edition updated" : "Edition added")
      setDialogOpen(false)
      router.refresh()
    } catch (error) {
      console.error("Error saving edition:", error)
      const message = "Failed to save edition. Please try again."
      setFormError(message)
      toast.error(message)
    } finally {
      setIsSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!deleting) return
    setIsDeleting(true)
    try {
      const formData = new FormData()
      formData.set("edition_id", deleting.id)
      const result = await deleteProductEditionAction(formData)
      if (!result.success) {
        toast.error(result.error)
        return
      }
      toast.success("Edition deleted")
      setDeleting(null)
      router.refresh()
    } catch (error) {
      console.error("Error deleting edition:", error)
      toast.error("Failed to delete edition. Please try again.")
    } finally {
      setIsDeleting(false)
    }
  }

  const deletingVariantCount = deleting ? variantCountByEdition[deleting.id] ?? 0 : 0

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Sell this product in several editions (for example Original and Copy A), each
        with its own description and price. Customers pick the edition first, then the
        color and size available for it.
      </p>

      {editions.length === 0 ? (
        <p className="text-sm text-muted-foreground">No editions. This product has a single price.</p>
      ) : (
        <ul className="divide-y rounded-md border">
          {editions.map((edition) => {
            const count = variantCountByEdition[edition.id] ?? 0
            return (
              <li key={edition.id} className="flex items-start justify-between gap-3 p-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium truncate">{edition.name}</span>
                    <span className="text-sm font-semibold text-primary">
                      {formatPrice(resolveEditionPrice(edition.price, productPrice))}
                    </span>
                    {edition.price === null && (
                      <Badge variant="outline" className="text-[10px]">Base price</Badge>
                    )}
                    <Badge variant="secondary" className="text-[10px]">
                      {count} variant{count === 1 ? "" : "s"}
                    </Badge>
                  </div>
                  {edition.description && (
                    <p className="text-xs text-muted-foreground line-clamp-2">
                      {edition.description}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => openEdit(edition)}
                    aria-label={`Edit edition ${edition.name}`}
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => setDeleting(edition)}
                    aria-label={`Delete edition ${edition.name}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      <Button onClick={openCreate} variant="outline" className="w-full sm:w-auto">
        <Plus className="mr-2 h-4 w-4" />
        Add edition
      </Button>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit edition" : "Add edition"}</DialogTitle>
            {!editing && isFirstEdition && variantsWithoutEdition > 0 && (
              <DialogDescription>
                This is the first edition: the {variantsWithoutEdition} existing variant
                {variantsWithoutEdition === 1 ? "" : "s"} of this product will be placed
                under it. You can move them to another edition later.
              </DialogDescription>
            )}
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-4">
            {formError && <p className="text-sm text-destructive">{formError}</p>}

            <div className="space-y-2">
              <Label htmlFor="edition-name">
                Name <span className="text-destructive">*</span>
              </Label>
              <Input
                id="edition-name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. Original, Copy A"
                maxLength={EDITION_NAME_MAX}
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="edition-description">Description</Label>
              <Textarea
                id="edition-description"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="What makes this edition different"
                maxLength={EDITION_DESCRIPTION_MAX}
                rows={3}
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="edition-price">Price</Label>
                <Input
                  id="edition-price"
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.price}
                  onChange={(e) => setForm({ ...form, price: e.target.value })}
                  placeholder={formatPrice(productPrice)}
                />
                <p className="text-xs text-muted-foreground">
                  Empty = base price ({formatPrice(productPrice)}). A variant price
                  override still wins.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="edition-order">Display order</Label>
                <Input
                  id="edition-order"
                  type="number"
                  step="1"
                  min="0"
                  value={form.sortOrder}
                  onChange={(e) => setForm({ ...form, sortOrder: e.target.value })}
                  placeholder="0"
                />
                <p className="text-xs text-muted-foreground">Lower numbers show first.</p>
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
                disabled={isSaving}
              >
                Cancel
              </Button>
              <Button type="submit" loading={isSaving}>
                {editing ? "Save edition" : "Add edition"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Delete edition</DialogTitle>
            <DialogDescription>
              {deletingVariantCount > 0
                ? `"${deleting?.name}" still has ${deletingVariantCount} variant(s). Move them to another edition or delete them first.`
                : `Delete "${deleting?.name}"? Past orders keep the edition name.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(null)} disabled={isDeleting}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={handleDelete}
              loading={isDeleting}
              disabled={deletingVariantCount > 0}
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

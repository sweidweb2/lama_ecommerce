'use client'

import { useState } from "react"
import { useRouter } from "next/navigation"
import { ArrowDown, ArrowUp, Eye, EyeOff, Pencil, Plus, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { ConfirmDialog } from "@/components/common/ConfirmDialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  createProductEditionAction,
  deleteProductEditionAction,
  reorderProductEditionsAction,
  setProductEditionHiddenAction,
  updateProductEditionAction,
} from "@/actions/product_edition"
import {
  EDITION_NAME_MAX,
  FREE_EDITION_CONFIRM_MESSAGE,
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
  /** All variants of the product (moved into the first edition when it is added). */
  totalVariants: number
}

interface EditionFormState {
  name: string
  price: string
  /** Confirms a price of 0 (the edition is sold for free). */
  allowFree: boolean
}

const EMPTY_FORM: EditionFormState = { name: "", price: "", allowFree: false }

/** The price field holds exactly 0 (empty means the product price). */
function isFreePrice(price: string): boolean {
  const trimmed = price.trim()
  return trimmed !== "" && Number(trimmed) === 0
}

/**
 * Admin card for a product's editions (e.g. "Original" / "Copy A"). An
 * edition is a name and an optional price; customers choose it like a color
 * or a size. Every variant of a product with editions belongs to one.
 */
export function ProductEditionsManager({
  productId,
  productPrice,
  editions,
  variantCountByEdition,
  totalVariants,
}: ProductEditionsManagerProps) {
  const router = useRouter()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<ProductEdition | null>(null)
  const [form, setForm] = useState<EditionFormState>(EMPTY_FORM)
  const [formError, setFormError] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [deleting, setDeleting] = useState<ProductEdition | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)

  const isFirstEdition = editions.length === 0

  const openCreate = () => {
    setEditing(null)
    setForm(EMPTY_FORM)
    setFormError(null)
    setDialogOpen(true)
  }

  const openEdit = (edition: ProductEdition) => {
    setEditing(edition)
    setForm({
      name: edition.name,
      price: edition.price === null ? "" : edition.price.toString(),
      allowFree: edition.price === 0,
    })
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
    if (isFreePrice(priceRaw) && !form.allowFree) {
      setFormError(FREE_EDITION_CONFIRM_MESSAGE)
      return
    }

    const formData = new FormData()
    formData.set("product_id", productId)
    formData.set("name", name)
    formData.set("price", priceRaw)
    if (isFreePrice(priceRaw) && form.allowFree) formData.set("allow_free", "true")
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

      toast.success(
        editing
          ? "Edition updated"
          : isFirstEdition && totalVariants > 0
            ? `Edition added. Your ${totalVariants} existing variant${totalVariants === 1 ? " is" : "s are"} now in "${name}".`
            : "Edition added",
      )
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

  const handleToggleHidden = async (edition: ProductEdition) => {
    if (busyId) return
    const hide = !edition.is_hidden
    setBusyId(edition.id)
    try {
      const formData = new FormData()
      formData.set("edition_id", edition.id)
      formData.set("hidden", hide ? "true" : "false")
      const result = await setProductEditionHiddenAction(formData)
      if (!result.success) {
        toast.error(result.error)
        return
      }
      toast.success(
        hide
          ? `"${edition.name}" is hidden from the store`
          : `"${edition.name}" is back in the store`,
      )
      router.refresh()
    } catch (error) {
      console.error("Error changing edition visibility:", error)
      toast.error("Failed to update edition. Please try again.")
    } finally {
      setBusyId(null)
    }
  }

  const handleMove = async (index: number, direction: -1 | 1) => {
    if (busyId) return
    const target = index + direction
    if (target < 0 || target >= editions.length) return
    const ids = editions.map((edition) => edition.id)
    ;[ids[index], ids[target]] = [ids[target], ids[index]]

    setBusyId(editions[index].id)
    try {
      const result = await reorderProductEditionsAction(productId, ids)
      if (!result.success) {
        toast.error(result.error)
        return
      }
      router.refresh()
    } catch (error) {
      console.error("Error reordering editions:", error)
      toast.error("Failed to reorder editions. Please try again.")
    } finally {
      setBusyId(null)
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
        {editions.length === 0
          ? "Optional. Add editions when you sell versions of this product with their own name and price (for example Original and Copy A). Customers pick the edition like a color or size."
          : "Customers pick an edition like a color or size. Each edition has its own price; leave it empty to use the product price."}
      </p>

      {editions.length > 0 && (
        <ul className="divide-y rounded-md border">
          {editions.map((edition, index) => {
            const count = variantCountByEdition[edition.id] ?? 0
            return (
              <li
                key={edition.id}
                className={`flex flex-wrap items-center justify-between gap-3 p-3 ${edition.is_hidden ? "opacity-70" : ""}`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium truncate">{edition.name}</span>
                    <span className="text-sm font-semibold text-primary">
                      {formatPrice(resolveEditionPrice(edition.price, productPrice))}
                    </span>
                    {edition.price === null && (
                      <Badge variant="outline" className="text-[10px]">Product price</Badge>
                    )}
                    <Badge variant="secondary" className="text-[10px]">
                      {count} variant{count === 1 ? "" : "s"}
                    </Badge>
                    {edition.is_hidden && (
                      <Badge variant="destructive" className="text-[10px]">Hidden</Badge>
                    )}
                  </div>
                  {edition.is_hidden && (
                    <p className="text-xs text-muted-foreground">
                      Not shown in the store and can&apos;t be bought. Past orders keep it.
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 gap-1">
                  {editions.length > 1 && (
                    <>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleMove(index, -1)}
                        disabled={busyId !== null || index === 0}
                        aria-label={`Move ${edition.name} up`}
                        title="Move up"
                      >
                        <ArrowUp className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleMove(index, 1)}
                        disabled={busyId !== null || index === editions.length - 1}
                        aria-label={`Move ${edition.name} down`}
                        title="Move down"
                      >
                        <ArrowDown className="h-4 w-4" />
                      </Button>
                    </>
                  )}
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => handleToggleHidden(edition)}
                    disabled={busyId !== null}
                    aria-label={
                      edition.is_hidden
                        ? `Show edition ${edition.name} in the store`
                        : `Hide edition ${edition.name} from the store`
                    }
                    title={edition.is_hidden ? "Show in the store" : "Hide from the store"}
                  >
                    {edition.is_hidden ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => openEdit(edition)}
                    aria-label={`Edit edition ${edition.name}`}
                    title="Edit"
                  >
                    <Pencil className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => setDeleting(edition)}
                    aria-label={`Delete edition ${edition.name}`}
                    title="Delete"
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
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit edition" : "Add edition"}</DialogTitle>
            {!editing && (
              <DialogDescription>
                {isFirstEdition && totalVariants > 0
                  ? `This is the first edition: your ${totalVariants} existing variant${totalVariants === 1 ? "" : "s"} will be put in it. Name it after the version you sell today (for example Original).`
                  : "Then add its variants (colors and sizes) in the Variants section."}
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
                autoFocus
              />
            </div>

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
                Leave empty to use the product price ({formatPrice(productPrice)}).
              </p>
            </div>

            {isFreePrice(form.price) && (
              <label
                className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm"
                data-testid="edition-free-confirm"
              >
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4"
                  checked={form.allowFree}
                  onChange={(e) => setForm({ ...form, allowFree: e.target.checked })}
                />
                <span>
                  Sell this edition for free. Customers will pay 0 for it. Leave the
                  price empty instead to use the product price.
                </span>
              </label>
            )}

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

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        contentClassName="max-w-md"
        title="Delete edition"
        description={
          deletingVariantCount > 0
            ? `"${deleting?.name}" still has ${deletingVariantCount} variant(s), so it can't be deleted. To stop selling it, hide it instead (the eye button): it leaves the store and past orders keep it. Or delete its variants first.`
            : `Delete "${deleting?.name}"? Past orders keep the edition name.`
        }
        confirmLabel="Delete"
        loading={isDeleting}
        confirmDisabled={deletingVariantCount > 0}
        onConfirm={handleDelete}
      />
    </div>
  )
}

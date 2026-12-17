'use client'

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Eye, EyeOff, Pencil, Plus, Trash2 } from "lucide-react"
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
  setProductEditionHiddenAction,
  updateMainEditionLabelAction,
  updateProductEditionAction,
} from "@/actions/product_edition"
import {
  EDITION_DESCRIPTION_MAX,
  EDITION_NAME_MAX,
} from "@/lib/validators/product_edition/base"
import { resolveEditionPrice } from "@/lib/pricing/variant-price"
import {
  DEFAULT_MAIN_EDITION_LABEL,
  mainEditionLabel,
} from "@/lib/products/main-edition"
import { formatPrice } from "@/lib/utils"
import type { ProductEdition } from "@/types/product"

interface ProductEditionsManagerProps {
  productId: string
  productPrice: number
  /** Name of the main product choice (null = "Standard"). */
  mainLabel: string | null
  editions: ProductEdition[]
  /** Number of variants per edition id (blocks delete, shown as a badge). */
  variantCountByEdition: Record<string, number>
  /** Variants of the main product (no edition). */
  variantsWithoutEdition: number
}

interface EditionFormState {
  name: string
  description: string
  price: string
  sortOrder: string
  /** Confirms a price of 0 (the edition is sold for free). */
  allowFree: boolean
}

const EMPTY_FORM: EditionFormState = {
  name: "",
  description: "",
  price: "",
  sortOrder: "",
  allowFree: false,
}

/** The price field holds exactly 0 (empty means the product price). */
function isFreePrice(price: string): boolean {
  const trimmed = price.trim()
  return trimmed !== "" && Number(trimmed) === 0
}

function toFormState(edition: ProductEdition): EditionFormState {
  return {
    name: edition.name,
    description: edition.description ?? "",
    price: edition.price === null ? "" : edition.price.toString(),
    sortOrder: edition.sort_order.toString(),
    allowFree: edition.price === 0,
  }
}

/**
 * Admin card to manage a product's editions (e.g. "Original" / "Copy A").
 * The main product is the first choice, at the product price, with the
 * variants that have no edition. Each edition is an extra choice with its own
 * name, description and optional price.
 */
export function ProductEditionsManager({
  productId,
  productPrice,
  mainLabel,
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
  const [togglingId, setTogglingId] = useState<string | null>(null)

  const [mainDialogOpen, setMainDialogOpen] = useState(false)
  const [mainForm, setMainForm] = useState("")
  const [mainError, setMainError] = useState<string | null>(null)
  const [isSavingMain, setIsSavingMain] = useState(false)

  const mainName = mainEditionLabel(mainLabel)

  const openMainEdit = () => {
    setMainForm(mainLabel ?? "")
    setMainError(null)
    setMainDialogOpen(true)
  }

  const handleSaveMain = async (event: React.FormEvent) => {
    event.preventDefault()
    setMainError(null)

    const formData = new FormData()
    formData.set("product_id", productId)
    formData.set("label", mainForm.trim())

    setIsSavingMain(true)
    try {
      const result = await updateMainEditionLabelAction(formData)
      if (!result.success) {
        setMainError(result.error)
        toast.error(result.error)
        return
      }
      toast.success("Name saved")
      setMainDialogOpen(false)
      router.refresh()
    } catch (error) {
      console.error("Error saving main product name:", error)
      const message = "Failed to save the name. Please try again."
      setMainError(message)
      toast.error(message)
    } finally {
      setIsSavingMain(false)
    }
  }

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
    if (isFreePrice(priceRaw) && !form.allowFree) {
      setFormError(
        "A price of 0 sells this edition for free. Tick the box to confirm, or leave the price empty to use the product price.",
      )
      return
    }

    const formData = new FormData()
    formData.set("product_id", productId)
    formData.set("name", name)
    formData.set("description", form.description.trim())
    formData.set("price", priceRaw)
    formData.set("sort_order", form.sortOrder.trim())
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

  const handleToggleHidden = async (edition: ProductEdition) => {
    if (togglingId) return
    const hide = !edition.is_hidden
    setTogglingId(edition.id)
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
      setTogglingId(null)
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
        The main product is always the first choice, at the product price, with the
        variants that have no edition. Add editions (for example Copy A) to sell extra
        versions beside it, each with its own description and price. Customers pick a
        choice first, then the color and size available for it.
      </p>

      <ul className="divide-y rounded-md border">
        <li className="flex items-start justify-between gap-3 bg-muted/30 p-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium truncate">{mainName}</span>
              <span className="text-sm font-semibold text-primary">
                {formatPrice(productPrice)}
              </span>
              <Badge variant="outline" className="text-[10px]">Main product</Badge>
              <Badge variant="secondary" className="text-[10px]">
                {variantsWithoutEdition} variant{variantsWithoutEdition === 1 ? "" : "s"}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              {editions.length === 0
                ? "Customers see this name only once the product has editions."
                : "Its price is the product price (Basic information)."}
            </p>
          </div>
          <div className="flex shrink-0 gap-1">
            <Button
              variant="ghost"
              size="icon"
              onClick={openMainEdit}
              aria-label="Rename the main product choice"
            >
              <Pencil className="h-4 w-4" />
            </Button>
          </div>
        </li>
          {editions.map((edition) => {
            const count = variantCountByEdition[edition.id] ?? 0
            return (
              <li
                key={edition.id}
                className={`flex items-start justify-between gap-3 p-3 ${edition.is_hidden ? "opacity-70" : ""}`}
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
                    onClick={() => handleToggleHidden(edition)}
                    disabled={togglingId !== null}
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

      <Button onClick={openCreate} variant="outline" className="w-full sm:w-auto">
        <Plus className="mr-2 h-4 w-4" />
        Add edition
      </Button>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit edition" : "Add edition"}</DialogTitle>
            {!editing && (
              <DialogDescription>
                The edition is added beside {mainName}. Existing variants stay with{" "}
                {mainName}; add variants to the new edition from the Variants section.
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
                  Empty = product price ({formatPrice(productPrice)}). A variant price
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

      <Dialog open={mainDialogOpen} onOpenChange={setMainDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Rename main product choice</DialogTitle>
            <DialogDescription>
              The name customers see for the main product next to the editions, for
              example Original. Leave empty to use {DEFAULT_MAIN_EDITION_LABEL}.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveMain} className="space-y-4">
            {mainError && <p className="text-sm text-destructive">{mainError}</p>}
            <div className="space-y-2">
              <Label htmlFor="main-edition-label">Name</Label>
              <Input
                id="main-edition-label"
                value={mainForm}
                onChange={(e) => setMainForm(e.target.value)}
                placeholder={DEFAULT_MAIN_EDITION_LABEL}
                maxLength={EDITION_NAME_MAX}
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setMainDialogOpen(false)}
                disabled={isSavingMain}
              >
                Cancel
              </Button>
              <Button type="submit" loading={isSavingMain}>
                Save name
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
                ? `"${deleting?.name}" still has ${deletingVariantCount} variant(s), so it can't be deleted. To stop selling it, hide it instead (the eye button): it leaves the store and past orders keep it. Or move or delete its variants first.`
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

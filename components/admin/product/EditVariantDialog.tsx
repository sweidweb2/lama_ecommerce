'use client'

import { useState, useEffect } from "react"
import Image from "next/image"
import { useRouter } from "next/navigation"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Edit } from "lucide-react"
import { formatPrice } from "@/lib/utils"
import { updateProductVariantAction } from "@/actions/product"
import { z } from "zod"
import { updateProductVariantSchema } from "@/lib/validators/product_variant/update"
import { COLOR_PALETTE } from "@/lib/constants/color-palette"
import { ChromePicker } from "react-color"
import { toast } from "sonner"
import type { ProductVariant } from "./VariantsTable"
import {
  MAX_SERVER_ACTION_UPLOAD_BYTES,
  MAX_SERVER_ACTION_UPLOAD_LABEL,
} from "@/lib/constants/uploads"
import { cn } from "@/lib/utils"
import { resolveEditionPrice } from "@/lib/pricing/variant-price"
import { MAIN_EDITION_KEY, mainEditionLabel } from "@/lib/products/main-edition"
import { suggestSkuForMove } from "@/lib/products/variant-move"
import type { ProductEdition } from "@/types/product"

interface EditVariantDialogProps {
  variant: ProductVariant
  productPrice: number
  /** Name of the main product choice (shown when the product has editions). */
  mainLabel?: string
  /** Product editions; the variant belongs to one of them or to the main product. */
  editions?: ProductEdition[]
}

const CLOTHING_SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL']
const SHOE_SIZES = ['35', '36', '37', '38', '39', '40', '41', '42', '43', '44', '45', '46', '47']
const NUMERIC_SIZES = ['28', '30', '32', '34', '36', '38', '40', '42', '44', '46']
const ALPHABETIC_SIZES = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL']

export function EditVariantDialog({
  variant,
  productPrice,
  mainLabel,
  editions = [],
}: EditVariantDialogProps) {
  const router = useRouter()
  const hasEditions = editions.length > 0
  // Choices: the main product (no edition, product price) then each edition.
  const choices = [
    { id: MAIN_EDITION_KEY, name: mainEditionLabel(mainLabel), price: productPrice },
    ...editions.map((edition) => ({
      id: edition.id,
      name: edition.name,
      price: resolveEditionPrice(edition.price, productPrice),
    })),
  ]
  // MAIN_EDITION_KEY or an edition id.
  const [editionId, setEditionId] = useState<string>(MAIN_EDITION_KEY)
  const [open, setOpen] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [colorPickerOpen, setColorPickerOpen] = useState(false)
  const [colorHex, setColorHex] = useState<string>("")
  const [customColorHex, setCustomColorHex] = useState<string>("")
  const [size, setSize] = useState<string>("")
  const [customSize, setCustomSize] = useState("")
  const [material, setMaterial] = useState("")
  const [quantityStock, setQuantityStock] = useState("")
  const [skuVariant, setSkuVariant] = useState("")
  const [priceOverride, setPriceOverride] = useState("")
  const [imageFile, setImageFile] = useState<File | null>(null)
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null)
  const [errors, setErrors] = useState<Partial<Record<keyof z.input<typeof updateProductVariantSchema>, string>>>({})
  const [formError, setFormError] = useState<string | null>(null)

  const clearImage = () => {
    if (imagePreviewUrl) {
      URL.revokeObjectURL(imagePreviewUrl)
    }
    setImageFile(null)
    setImagePreviewUrl(null)
  }

  // Initialize form with variant data
  useEffect(() => {
    if (open) {
      setImageFile(null)
      setImagePreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev)
        return null
      })
      const paletteMatch = COLOR_PALETTE.find(
        (c) =>
          c.hex.toUpperCase() === variant.color?.toUpperCase() ||
          c.name.toLowerCase() === variant.color?.toLowerCase(),
      )
      if (paletteMatch) {
        setColorHex(paletteMatch.hex)
        setCustomColorHex("")
      } else if (variant.color) {
        setCustomColorHex(variant.color)
        setColorHex("")
      } else {
        setColorHex("")
        setCustomColorHex("")
      }

      const allSizes = [...CLOTHING_SIZES, ...SHOE_SIZES, ...NUMERIC_SIZES, ...ALPHABETIC_SIZES]
      if (variant.size && allSizes.includes(variant.size)) {
        setSize(variant.size)
        setCustomSize("")
      } else {
        setSize("")
        setCustomSize(variant.size || "")
      }

      setMaterial(variant.material || "")
      setQuantityStock(variant.quantity_stock.toString())
      setSkuVariant(variant.sku_variant || "")
      setPriceOverride(variant.price_override?.toString() || "")
      setEditionId(variant.edition_id ?? MAIN_EDITION_KEY)
      setErrors({})
      setFormError(null)
    }
  }, [open, variant, editions])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrors({})
    setFormError(null)

    const finalSize = customSize.trim() || size || null
    const trimmedMaterial = material.trim() || null
    const trimmedSkuVariant = skuVariant.trim() || null
    const finalColor = customColorHex || colorHex || null

    if (hasEditions && !choices.some((choice) => choice.id === editionId)) {
      setErrors({ edition_id: "Choose an option" })
      return
    }

    const candidate: z.input<typeof updateProductVariantSchema> = {
      product_id: variant.product_id,
      ...(hasEditions
        ? { edition_id: editionId === MAIN_EDITION_KEY ? null : editionId }
        : {}),
      color: finalColor,
      size: finalSize,
      material: trimmedMaterial,
      quantity_stock: quantityStock.trim() === "" ? 0 : Number(quantityStock),
      sku_variant: trimmedSkuVariant,
      price_override: priceOverride.trim() === "" ? null : Number(priceOverride),
    }

    const parsed = updateProductVariantSchema.safeParse(candidate)

    if (!parsed.success) {
      const fieldErrors: Partial<
        Record<keyof z.input<typeof updateProductVariantSchema>, string>
      > = {}

      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as keyof z.input<typeof updateProductVariantSchema>
        if (key && !fieldErrors[key]) {
          fieldErrors[key] = issue.message
        }
      }

      setErrors(fieldErrors)
      return
    }

    if (imageFile && imageFile.size > MAX_SERVER_ACTION_UPLOAD_BYTES) {
      toast.error(`Image must be ${MAX_SERVER_ACTION_UPLOAD_LABEL} or smaller`)
      return
    }

    setIsSubmitting(true)
    try {
      const formData = new FormData()
      formData.set("variant_id", variant.id)
      formData.set("product_id", variant.product_id)
      if (hasEditions) {
        formData.set("edition_id", editionId)
      }
      formData.set("color", parsed.data.color ?? "")
      formData.set("size", parsed.data.size ?? "")
      formData.set("material", parsed.data.material ?? "")
      formData.set(
        "quantity_stock",
        (parsed.data.quantity_stock ?? 0).toString(),
      )
      formData.set("sku_variant", parsed.data.sku_variant ?? "")
      formData.set(
        "price_override",
        parsed.data.price_override?.toString() ?? "",
      )
      if (imageFile && imageFile.size > 0) {
        formData.set("image", imageFile)
      }

      const result = await updateProductVariantAction(formData)

      if (!result.success) {
        setFormError(result.error)
        if (result.error.toLowerCase().includes("stock")) {
          setErrors({ quantity_stock: result.error })
        }
        toast.error(result.error)
        return
      }

      toast.success("Variant updated")
      router.refresh()
      setOpen(false)
    } catch (error) {
      console.error("Error updating variant:", error)
      const message =
        error instanceof Error
          ? error.message
          : "Failed to update variant. Please try again."
      setFormError(message)
      toast.error(message)
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleCancel = () => {
    setOpen(false)
  }

  const fallbackPrice =
    choices.find((choice) => choice.id === editionId)?.price ?? productPrice

  // Moving the variant to another choice changes its price and leaves its SKU
  // suffix behind, so the dialog spells it out and offers a matching SKU.
  const originalEditionKey = variant.edition_id ?? MAIN_EDITION_KEY
  const isMoving = hasEditions && editionId !== originalEditionKey
  const moveSource = isMoving
    ? choices.find((choice) => choice.id === originalEditionKey)
    : undefined
  const moveTarget = isMoving
    ? choices.find((choice) => choice.id === editionId)
    : undefined
  const suggestedSku = isMoving
    ? suggestSkuForMove(skuVariant, originalEditionKey, editionId, editions)
    : null

  const handleSizeSelect = (selectedSize: string) => {
    setSize(selectedSize === size ? "" : selectedSize)
    if (selectedSize !== size) {
      setCustomSize("")
    }
  }

  const handleCustomSizeChange = (value: string) => {
    setCustomSize(value)
    if (value) {
      setSize("")
    }
  }

  return (
    <>
      <Button
        variant="ghost"
        size="icon"
        onClick={() => setOpen(true)}
        aria-label={`Edit variant ${variant.id}`}
      >
        <Edit className="h-4 w-4" />
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit Product Variant</DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-6">
            {formError && (
              <p className="text-sm text-destructive">{formError}</p>
            )}

            {hasEditions && (
              <div className="space-y-2">
                <Label>
                  Sold as <span className="text-destructive">*</span>
                </Label>
                <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Sold as">
                  {choices.map((edition) => {
                    const isSelected = editionId === edition.id
                    return (
                      <button
                        key={edition.id}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        onClick={() => {
                          setEditionId(edition.id)
                          setErrors((current) => ({ ...current, edition_id: undefined }))
                        }}
                        className={cn(
                          "rounded-md border px-3 py-2 text-left text-sm transition-colors",
                          isSelected
                            ? "border-primary bg-primary/10 text-foreground"
                            : "border-border hover:border-primary/50",
                        )}
                      >
                        <span className="block font-medium">
                          {edition.name}
                          {edition.id === MAIN_EDITION_KEY && (
                            <span className="ml-1 text-xs font-normal text-muted-foreground">
                              (main)
                            </span>
                          )}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {formatPrice(edition.price)}
                        </span>
                      </button>
                    )
                  })}
                </div>
                {errors.edition_id && (
                  <p className="text-xs text-destructive">{errors.edition_id}</p>
                )}
                {moveTarget && (
                  <div
                    className="space-y-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs"
                    data-testid="variant-move-warning"
                  >
                    <p className="font-medium text-foreground">
                      Moving this variant from {moveSource?.name} to {moveTarget.name}
                    </p>
                    <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
                      {priceOverride.trim() !== "" ? (
                        <li>
                          It keeps its own price override ({formatPrice(Number(priceOverride))}),
                          not the {moveTarget.name} price ({formatPrice(moveTarget.price)}).
                          Clear the Price Override below to use the {moveTarget.name} price.
                        </li>
                      ) : (
                        <li>
                          Its price changes from {formatPrice(moveSource?.price ?? productPrice)} to{" "}
                          {formatPrice(moveTarget.price)}.
                        </li>
                      )}
                      <li>
                        Shoppers who already have it in their cart will see and pay the new
                        price and choice name. Past orders don&apos;t change.
                      </li>
                      {skuVariant.trim() !== "" && (
                        <li>
                          Its SKU stays &quot;{skuVariant.trim()}&quot; unless you change it.
                        </li>
                      )}
                    </ul>
                    {suggestedSku && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setSkuVariant(suggestedSku)}
                        data-testid="variant-move-sku"
                      >
                        Change SKU to {suggestedSku}
                      </Button>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="space-y-2">
              <Label>Color</Label>
              <div className="grid grid-cols-6 sm:grid-cols-8 md:grid-cols-10 gap-2">
                {COLOR_PALETTE.map((colorOption) => (
                  <button
                    key={colorOption.hex}
                    type="button"
                    onClick={() => {
                      setColorHex(colorHex === colorOption.hex ? "" : colorOption.hex)
                      setCustomColorHex("")
                    }}
                    className={`
                      relative h-8 w-8 rounded-full border-2 transition-all shrink-0
                      ${colorHex === colorOption.hex && !customColorHex
                        ? 'border-primary ring-2 ring-primary ring-offset-1 scale-110' 
                        : 'border-border hover:border-primary/50 hover:scale-105'}
                    `}
                    style={{ backgroundColor: colorOption.hex }}
                    aria-label={colorOption.name}
                    title={`${colorOption.name} (${colorOption.hex})`}
                  >
                    {colorHex === colorOption.hex && !customColorHex && (
                      <div className="absolute inset-0 flex items-center justify-center">
                        <div className="h-2 w-2 rounded-full bg-white shadow-sm" />
                      </div>
                    )}
                  </button>
                ))}
              </div>

              <div className="space-y-2">
                <Label htmlFor="custom-color" className="text-xs text-muted-foreground">
                  Or enter custom hex color
                </Label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setColorPickerOpen(true)}
                    className="w-10 h-10 rounded-md border-2 border-border shrink-0 cursor-pointer hover:border-primary/50 transition-colors"
                    style={{ backgroundColor: customColorHex || "#ffffff" }}
                    title="Click to open color picker"
                  />
                  <Input
                    id="custom-color"
                    type="text"
                    value={customColorHex}
                    onChange={(e) => {
                      let value = e.target.value.trim()
                      if (value && !value.startsWith("#")) {
                        value = "#" + value
                      }
                      if (value === "" || /^#[0-9A-Fa-f]{0,6}$/.test(value)) {
                        setCustomColorHex(value.toUpperCase())
                        if (value) {
                          setColorHex("")
                        }
                      }
                    }}
                    placeholder="#000000"
                    className="font-mono"
                    maxLength={7}
                  />
                </div>
                {customColorHex && (
                  <p className="text-xs text-muted-foreground">
                    Custom color: <span className="font-medium font-mono">{customColorHex}</span>
                  </p>
                )}
              </div>

              {colorPickerOpen && (
                <div
                  className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
                  onClick={() => setColorPickerOpen(false)}
                >
                  <div
                    className="relative"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <ChromePicker
                      color={customColorHex || "#000000"}
                      onChange={(updated: { hex: string }) => {
                        const hex = updated.hex.toUpperCase()
                        setCustomColorHex(hex)
                        setColorHex("")
                      }}
                    />
                  </div>
                </div>
              )}

              {(colorHex || customColorHex) && (
                <p className="text-sm text-muted-foreground">
                  Selected: <span className="font-medium font-mono" style={{ color: customColorHex || colorHex }}>
                    {customColorHex || colorHex}
                  </span>
                </p>
              )}
              {errors.color && (
                <p className="text-xs text-destructive">{errors.color}</p>
              )}
            </div>

            <div className="space-y-4">
              <Label>Size</Label>

              <div className="space-y-2">
                <Label className="text-xs text-muted-foreground">Clothing Sizes</Label>
                <div className="flex flex-wrap gap-2">
                  {CLOTHING_SIZES.map((sizeOption) => (
                    <Button
                      key={sizeOption}
                      type="button"
                      variant={size === sizeOption ? "default" : "outline"}
                      onClick={() => handleSizeSelect(sizeOption)}
                      className="min-w-[50px]"
                    >
                      {sizeOption}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <Label className="text-xs text-muted-foreground">Shoe Sizes</Label>
                <div className="flex flex-wrap gap-2">
                  {SHOE_SIZES.map((sizeOption) => (
                    <Button
                      key={sizeOption}
                      type="button"
                      variant={size === sizeOption ? "default" : "outline"}
                      onClick={() => handleSizeSelect(sizeOption)}
                      className="min-w-[50px]"
                    >
                      {sizeOption}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <Label className="text-xs text-muted-foreground">Numeric Sizes</Label>
                <div className="flex flex-wrap gap-2">
                  {NUMERIC_SIZES.map((sizeOption) => (
                    <Button
                      key={sizeOption}
                      type="button"
                      variant={size === sizeOption ? "default" : "outline"}
                      onClick={() => handleSizeSelect(sizeOption)}
                      className="min-w-[50px]"
                    >
                      {sizeOption}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <Label className="text-xs text-muted-foreground">Alphabetic Sizes</Label>
                <div className="flex flex-wrap gap-2">
                  {ALPHABETIC_SIZES.map((sizeOption) => (
                    <Button
                      key={sizeOption}
                      type="button"
                      variant={size === sizeOption ? "default" : "outline"}
                      onClick={() => handleSizeSelect(sizeOption)}
                      className="min-w-[50px]"
                    >
                      {sizeOption}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="custom-size" className="text-xs text-muted-foreground">Custom Size</Label>
                <Input
                  id="custom-size"
                  value={customSize}
                  onChange={(e) => handleCustomSizeChange(e.target.value)}
                  placeholder="Enter custom size (e.g., 2T, 4T, One Size)"
                  maxLength={20}
                />
              </div>

              {(size || customSize) && (
                <p className="text-sm text-muted-foreground">
                  Selected: <span className="font-medium">{customSize || size}</span>
                </p>
              )}
              {errors.size && (
                <p className="text-xs text-destructive">{errors.size}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="material">Material</Label>
              <Input
                id="material"
                value={material}
                onChange={(e) => setMaterial(e.target.value)}
                placeholder="e.g., Cotton, Polyester, Leather"
                maxLength={100}
              />
              {errors.material && (
                <p className="text-xs text-destructive">{errors.material}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="quantity-stock">
                Stock Quantity <span className="text-destructive">*</span>
              </Label>
              <Input
                id="quantity-stock"
                type="number"
                min="0"
                max="100000"
                value={quantityStock}
                onChange={(e) => setQuantityStock(e.target.value)}
                placeholder="0"
                required
              />
              <p className="text-xs text-muted-foreground">
                If this variant has orders, stock can only be increased. Stock
                also cannot go below units currently in carts.
              </p>
              {errors.quantity_stock && (
                <p className="text-xs text-destructive">{errors.quantity_stock}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="sku-variant">SKU Variant</Label>
              <Input
                id="sku-variant"
                value={skuVariant}
                onChange={(e) => setSkuVariant(e.target.value)}
                placeholder="Variant SKU"
                maxLength={255}
              />
              {errors.sku_variant && (
                <p className="text-xs text-destructive">{errors.sku_variant}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="price-override">Price Override</Label>
              <Input
                id="price-override"
                type="number"
                step="0.01"
                min="0"
                value={priceOverride}
                onChange={(e) => setPriceOverride(e.target.value)}
                placeholder={`Default: ${formatPrice(fallbackPrice)}`}
              />
              <p className="text-xs text-muted-foreground">
                {hasEditions
                  ? `Leave empty to use the price of the choice (${formatPrice(fallbackPrice)})`
                  : `Leave empty to use base product price (${formatPrice(productPrice)})`}
              </p>
              {errors.price_override && (
                <p className="text-xs text-destructive">{errors.price_override}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="edit-variant-image">Add variant image</Label>
              <Input
                id="edit-variant-image"
                type="file"
                accept="image/png,image/jpeg,image/jpg,image/webp,image/gif"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null
                  if (imagePreviewUrl) {
                    URL.revokeObjectURL(imagePreviewUrl)
                  }
                  if (file && file.size > MAX_SERVER_ACTION_UPLOAD_BYTES) {
                    e.target.value = ""
                    setImageFile(null)
                    setImagePreviewUrl(null)
                    toast.error(
                      `Image must be ${MAX_SERVER_ACTION_UPLOAD_LABEL} or smaller`,
                    )
                    return
                  }
                  setImageFile(file)
                  setImagePreviewUrl(file ? URL.createObjectURL(file) : null)
                }}
              />
              <p className="text-xs text-muted-foreground">
                Optional. Adds a new gallery image assigned to this variant. Max{" "}
                {MAX_SERVER_ACTION_UPLOAD_LABEL}.
              </p>
              {imagePreviewUrl && (
                <div className="relative h-20 w-20 overflow-hidden rounded-md border bg-muted">
                  <Image
                    src={imagePreviewUrl}
                    alt="New variant image preview"
                    fill
                    className="object-cover"
                    unoptimized
                  />
                </div>
              )}
              {imageFile && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={clearImage}
                >
                  Clear image
                </Button>
              )}
            </div>

            <DialogFooter className="mt-4 flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={handleCancel}
                disabled={isSubmitting}
              >
                Cancel
              </Button>
              <Button type="submit" loading={isSubmitting}>
                Save changes
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}

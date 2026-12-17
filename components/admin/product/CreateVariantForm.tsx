'use client'

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Plus } from "lucide-react"
import { formatPrice } from "@/lib/utils"
import Image from "next/image"
import { createProductVariantAction } from "@/actions/product"
import { z } from "zod"
import { createProductVariantSchema } from "@/lib/validators/product_variant/create"
import { COLOR_PALETTE } from "@/lib/constants/color-palette"
import { ChromePicker } from "react-color"
import {
  MAX_SERVER_ACTION_UPLOAD_BYTES,
  MAX_SERVER_ACTION_UPLOAD_LABEL,
} from "@/lib/constants/uploads"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import { resolveEditionPrice } from "@/lib/pricing/variant-price"
import { MAIN_EDITION_KEY, mainEditionLabel } from "@/lib/products/main-edition"
import type { ProductEdition } from "@/types/product"

interface CreateVariantFormProps {
  productId: string
  productPrice: number
  /** Name of the main product choice (shown when the product has editions). */
  mainLabel?: string
  /** Product editions; when present the admin picks the main product and/or editions. */
  editions?: ProductEdition[]
  onVariantCreated?: () => void
}

const CLOTHING_SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL']
const SHOE_SIZES = ['35', '36', '37', '38', '39', '40', '41', '42', '43', '44', '45', '46', '47']
const NUMERIC_SIZES = ['28', '30', '32', '34', '36', '38', '40', '42', '44', '46']
const ALPHABETIC_SIZES = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL']

export function CreateVariantForm({
  productId,
  productPrice,
  mainLabel,
  editions = [],
  onVariantCreated,
}: CreateVariantFormProps) {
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
  const [pickedEditionIds, setPickedEditionIds] = useState<string[]>([MAIN_EDITION_KEY])
  // Only ids of current choices count.
  const selectedEditionIds = pickedEditionIds.filter((id) =>
    choices.some((choice) => choice.id === id),
  )
  const [isOpen, setIsOpen] = useState(false)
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
  // With several choices, each gets its own override (key: choice id).
  const [choicePriceOverrides, setChoicePriceOverrides] = useState<Record<string, string>>({})
  const [imageFile, setImageFile] = useState<File | null>(null)
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null)
  const [errors, setErrors] = useState<Partial<Record<keyof z.input<typeof createProductVariantSchema>, string>>>({})

  const clearImage = () => {
    if (imagePreviewUrl) {
      URL.revokeObjectURL(imagePreviewUrl)
    }
    setImageFile(null)
    setImagePreviewUrl(null)
  }

  const resetForm = () => {
    setColorHex("")
    setCustomColorHex("")
    setSize("")
    setCustomSize("")
    setMaterial("")
    setQuantityStock("")
    setSkuVariant("")
    setPriceOverride("")
    setChoicePriceOverrides({})
    setPickedEditionIds([MAIN_EDITION_KEY])
    clearImage()
    setErrors({})
  }

  const toggleEdition = (editionId: string) => {
    setPickedEditionIds((current) =>
      current.includes(editionId)
        ? current.filter((id) => id !== editionId)
        : [...current, editionId],
    )
    setErrors((current) => ({ ...current, edition_id: undefined }))
  }

  const selectedChoices = choices.filter((choice) =>
    selectedEditionIds.includes(choice.id),
  )
  const hasPerChoicePrices = hasEditions && selectedChoices.length > 1
  // Price shown as the fallback hint for "Price Override".
  const fallbackPriceLabel =
    selectedChoices.length === 1
      ? formatPrice(selectedChoices[0].price)
      : selectedChoices.length > 1
        ? "each choice's price"
        : formatPrice(productPrice)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrors({})

    const finalSize = customSize.trim() || size || ""
    const trimmedMaterial = material.trim()
    const trimmedSkuVariant = skuVariant.trim()

    const candidate: z.input<typeof createProductVariantSchema> = {
      product_id: productId,
      color: customColorHex || colorHex || "",
      size: finalSize,
      material: trimmedMaterial,
      quantity_stock: quantityStock ? Number(quantityStock) : 0,
      sku_variant: trimmedSkuVariant,
      // Several choices: each override is checked and sent on its own below.
      price_override: !hasPerChoicePrices && priceOverride ? Number(priceOverride) : null,
    }

    if (hasPerChoicePrices) {
      const invalid = selectedChoices.find((choice) => {
        const raw = choicePriceOverrides[choice.id]?.trim() ?? ""
        return raw !== "" && (!Number.isFinite(Number(raw)) || Number(raw) < 0)
      })
      if (invalid) {
        setErrors({ price_override: `Price override for ${invalid.name} must be 0 or greater` })
        return
      }
    }

    const parsed = createProductVariantSchema.safeParse(candidate)

    if (!parsed.success) {
      const fieldErrors: Partial<
        Record<keyof z.input<typeof createProductVariantSchema>, string>
      > = {}

      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as keyof z.input<typeof createProductVariantSchema>
        if (key && !fieldErrors[key]) {
          fieldErrors[key] = issue.message
        }
      }

      if (hasEditions && selectedEditionIds.length === 0) {
        fieldErrors.edition_id = "Choose at least one option"
      }
      setErrors(fieldErrors)
      return
    }

    if (hasEditions && selectedEditionIds.length === 0) {
      setErrors({ edition_id: "Choose at least one option" })
      return
    }

    if (imageFile && imageFile.size > MAX_SERVER_ACTION_UPLOAD_BYTES) {
      toast.error(`Image must be ${MAX_SERVER_ACTION_UPLOAD_LABEL} or smaller`)
      return
    }

    setIsSubmitting(true)
    try {
      const formData = new FormData()
      formData.set("product_id", parsed.data.product_id)
      formData.set("color", parsed.data.color ?? "")
      formData.set("size", parsed.data.size ?? "")
      formData.set("material", parsed.data.material ?? "")
      formData.set("quantity_stock", parsed.data.quantity_stock.toString())
      formData.set("sku_variant", parsed.data.sku_variant ?? "")
      formData.set("price_override", parsed.data.price_override?.toString() ?? "")
      if (hasEditions) {
        for (const editionId of selectedEditionIds) {
          formData.append("edition_ids", editionId)
          if (hasPerChoicePrices) {
            formData.set(
              `price_override_for:${editionId}`,
              choicePriceOverrides[editionId]?.trim() ?? "",
            )
          }
        }
      }
      if (imageFile && imageFile.size > 0) {
        formData.set("image", imageFile)
      }

      const result = await createProductVariantAction(formData)

      if (!result.success) {
        setErrors({ quantity_stock: result.error })
        toast.error(result.error)
        return
      }

      const createdCount = hasEditions ? Math.max(1, selectedEditionIds.length) : 1
      resetForm()
      setIsOpen(false)
      toast.success(
        createdCount > 1 ? `${createdCount} variants created (one per choice)` : "Variant created",
      )
      router.refresh()

      if (onVariantCreated) {
        onVariantCreated()
      }
    } catch (error) {
      console.error("Error creating variant:", error)
      setErrors({ quantity_stock: "Failed to create variant. Please try again." })
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleCancel = () => {
    resetForm()
    setIsOpen(false)
  }

  const handleSizeSelect = (selectedSize: string) => {
    setSize(selectedSize === size ? "" : selectedSize)
    // Clear custom size when selecting from groups
    if (selectedSize !== size) {
      setCustomSize("")
    }
  }

  const handleCustomSizeChange = (value: string) => {
    setCustomSize(value)
    // Clear selected size when typing custom size
    if (value) {
      setSize("")
    }
  }

  if (!isOpen) {
    return (
      <Button onClick={() => setIsOpen(true)} className="w-full sm:w-auto">
        <Plus className="mr-2 h-4 w-4" />
        Create Customized Product
      </Button>
    )
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle>Create Customized Product</CardTitle>
          <Button variant="ghost" size="sm" onClick={handleCancel}>
            Cancel
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Main product + editions: one variant row per selected choice */}
          {hasEditions && (
            <div className="space-y-2">
              <Label>
                Sold as <span className="text-destructive">*</span>
              </Label>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Sold as">
                {choices.map((edition) => {
                  const isSelected = selectedEditionIds.includes(edition.id)
                  return (
                    <button
                      key={edition.id}
                      type="button"
                      onClick={() => toggleEdition(edition.id)}
                      aria-pressed={isSelected}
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
              <p className="text-xs text-muted-foreground">
                Pick one or more. Each selected choice gets its own variant with its own
                stock and price. The main product keeps the SKU as typed; with several
                choices, each edition&apos;s SKU gets the edition as a suffix (for
                example -COPY-A, or -ED2 for a name without English letters).
              </p>
              {errors.edition_id && (
                <p className="text-xs text-destructive">{errors.edition_id}</p>
              )}
            </div>
          )}

          {/* Color Palette */}
          <div className="space-y-2">
            <Label>Color</Label>
            <div className="grid grid-cols-6 sm:grid-cols-8 md:grid-cols-10 gap-2">
              {COLOR_PALETTE.map((colorOption) => (
                <button
                  key={colorOption.hex}
                  type="button"
                  onClick={() => {
                    setColorHex(colorHex === colorOption.hex ? "" : colorOption.hex)
                    setCustomColorHex("") // Clear custom input when selecting from palette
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
            
            {/* Custom Hex Color Input */}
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
                    // Add # if user types without it
                    if (value && !value.startsWith("#")) {
                      value = "#" + value
                    }
                    // Validate hex format (basic)
                    if (value === "" || /^#[0-9A-Fa-f]{0,6}$/.test(value)) {
                      setCustomColorHex(value.toUpperCase())
                      if (value) {
                        setColorHex("") // Deselect palette color when typing custom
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

            {/* Color Picker Overlay */}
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
                    // `updated` is from react-color (untyped here), treat as any to avoid implicit any error.
                    onChange={(updated: any) => {
                      const hex = updated.hex.toUpperCase()
                      setCustomColorHex(hex)
                      setColorHex("") // Deselect palette color when using picker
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

          {/* Size Selection */}
          <div className="space-y-4">
            <Label>
              Size <span className="text-destructive">*</span>
            </Label>
            
            {/* Clothing Sizes */}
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

            {/* Shoe Sizes */}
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

            {/* Numeric Sizes */}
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

            {/* Alphabetic Sizes */}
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

            {/* Custom Size Input */}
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

          {/* Material */}
          <div className="space-y-2">
            <Label htmlFor="material">
              Material <span className="text-destructive">*</span>
            </Label>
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

          {/* Stock Quantity */}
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
            {errors.quantity_stock && (
              <p className="text-xs text-destructive">{errors.quantity_stock}</p>
            )}
          </div>

          {/* SKU Variant */}
          <div className="space-y-2">
            <Label htmlFor="sku-variant">SKU Variant</Label>
            <Input
              id="sku-variant"
              value={skuVariant}
              onChange={(e) => setSkuVariant(e.target.value)}
              placeholder="Variant SKU"
            />
            {errors.sku_variant && (
              <p className="text-xs text-destructive">{errors.sku_variant}</p>
            )}
          </div>

          {/* Price Override: one per choice when several are selected */}
          {hasPerChoicePrices ? (
            <div className="space-y-2" data-testid="per-choice-price-overrides">
              <Label>Price Override</Label>
              <p className="text-xs text-muted-foreground">
                Each choice has its own price. Leave a field empty to use that
                choice&apos;s price.
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                {selectedChoices.map((choice) => (
                  <div key={choice.id} className="space-y-1">
                    <Label
                      htmlFor={`price-override-${choice.id}`}
                      className="text-xs font-normal text-muted-foreground"
                    >
                      {choice.name}
                    </Label>
                    <Input
                      id={`price-override-${choice.id}`}
                      type="number"
                      step="0.01"
                      min="0"
                      value={choicePriceOverrides[choice.id] ?? ""}
                      onChange={(e) =>
                        setChoicePriceOverrides((current) => ({
                          ...current,
                          [choice.id]: e.target.value,
                        }))
                      }
                      placeholder={`Default: ${formatPrice(choice.price)}`}
                    />
                  </div>
                ))}
              </div>
              {errors.price_override && (
                <p className="text-xs text-destructive">{errors.price_override}</p>
              )}
            </div>
          ) : (
          <div className="space-y-2">
            <Label htmlFor="price-override">Price Override</Label>
            <Input
              id="price-override"
              type="number"
              step="0.01"
              min="0"
              value={priceOverride}
              onChange={(e) => setPriceOverride(e.target.value)}
              placeholder={`Default: ${fallbackPriceLabel}`}
            />
            <p className="text-xs text-muted-foreground">
              {hasEditions
                ? `Leave empty to use the price of the choice (${fallbackPriceLabel})`
                : `Leave empty to use base product price (${formatPrice(productPrice)})`}
            </p>
            {errors.price_override && (
              <p className="text-xs text-destructive">{errors.price_override}</p>
            )}
          </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="variant-image">Variant image</Label>
            <Input
              id="variant-image"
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
              Optional. Assigned to this variant in the product gallery
              {selectedEditionIds.length > 1 ? " (linked to the first selected choice)" : ""}. Max{" "}
              {MAX_SERVER_ACTION_UPLOAD_LABEL}.
            </p>
            {imagePreviewUrl && (
              <div className="relative h-20 w-20 overflow-hidden rounded-md border bg-muted">
                <Image
                  src={imagePreviewUrl}
                  alt="Variant preview"
                  fill
                  className="object-cover"
                  unoptimized
                />
              </div>
            )}
            {imageFile && (
              <Button type="button" variant="ghost" size="sm" onClick={clearImage}>
                Clear image
              </Button>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-4">
            <Button type="button" variant="outline" onClick={handleCancel} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button type="submit" loading={isSubmitting}>
              Create Variant
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}

'use client'

import { useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import { Plus, Sparkles, X } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ChromePicker } from "@/components/ui/lazy-chrome-picker"
import { CustomColorInput } from "@/components/admin/product/CustomColorInput"
import { generateProductVariantsAction } from "@/actions/product"
import {
  COLOR_PALETTE,
  canonicalizeColorForStorage,
  getColorSwatch,
} from "@/lib/constants/color-palette"
import { getColorDisplayName } from "@/lib/colors/color-match"
import { resolveEditionPrice } from "@/lib/pricing/variant-price"
import { editionSkuCodes } from "@/lib/products/edition-sku"
import {
  buildVariantCombinations,
  generatedVariantSku,
  uniqueValues,
  variantComboKey,
} from "@/lib/products/variant-combinations"
import { MAX_GENERATED_VARIANTS } from "@/lib/validators/product_variant/generate"
import { cn, formatPrice } from "@/lib/utils"
import type { ProductEdition } from "@/types/product"

const SIZE_GROUPS: ReadonlyArray<{ label: string; sizes: string[] }> = [
  { label: "Clothing", sizes: ["XS", "S", "M", "L", "XL", "XXL", "3XL"] },
  { label: "Shoes", sizes: ["36", "37", "38", "39", "40", "41", "42", "43", "44", "45", "46"] },
  { label: "Other", sizes: ["One Size"] },
]

interface ExistingVariant {
  edition_id: string | null
  color: string | null
  size: string | null
  material: string | null
}

interface AddVariantsFormProps {
  productId: string
  productPrice: number
  editions: ProductEdition[]
  /** Current variants: combinations that exist are skipped, values are offered as shortcuts. */
  existingVariants: ExistingVariant[]
}

function sameValue(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase()
}

function toggleValue(list: string[], value: string): string[] {
  return list.some((item) => sameValue(item, value))
    ? list.filter((item) => !sameValue(item, value))
    : [...list, value]
}

/** A removable chip for a chosen value. */
function ValueChip({
  label,
  swatch,
  onRemove,
}: {
  label: string
  swatch?: string
  onRemove: () => void
}) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border bg-muted/50 py-1 pl-2.5 pr-1 text-sm">
      {swatch && (
        <span
          className="h-3.5 w-3.5 rounded-full border"
          style={{ backgroundColor: swatch }}
          aria-hidden="true"
        />
      )}
      {label}
      <button
        type="button"
        onClick={onRemove}
        className="rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
        aria-label={`Remove ${label}`}
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </span>
  )
}

/** Text field + "Add" that adds the typed value to a list (Enter works too). */
function AddValueInput({
  id,
  placeholder,
  maxLength,
  onAdd,
}: {
  id: string
  placeholder: string
  maxLength: number
  onAdd: (value: string) => void
}) {
  const [text, setText] = useState("")
  const add = () => {
    const value = text.trim()
    if (!value) return
    onAdd(value)
    setText("")
  }
  return (
    <div className="flex gap-2">
      <Input
        id={id}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault()
            add()
          }
        }}
        placeholder={placeholder}
        maxLength={maxLength}
      />
      <Button type="button" variant="outline" onClick={add} disabled={!text.trim()}>
        Add
      </Button>
    </div>
  )
}

/**
 * "Add variants": choose editions, colors, sizes and materials, and every
 * combination is created at once with the same stock. Combinations that
 * already exist are skipped, so it also adds a new size or color later.
 */
export function AddVariantsForm({
  productId,
  productPrice,
  editions,
  existingVariants,
}: AddVariantsFormProps) {
  const router = useRouter()
  const hasEditions = editions.length > 0
  const defaultEditionIds = () =>
    editions.filter((edition) => !edition.is_hidden).map((edition) => edition.id)

  const [isOpen, setIsOpen] = useState(false)
  const [editionIds, setEditionIds] = useState<string[]>(defaultEditionIds)
  const [colors, setColors] = useState<string[]>([])
  const [sizes, setSizes] = useState<string[]>([])
  const [materials, setMaterials] = useState<string[]>([])
  const [stock, setStock] = useState("10")
  const [skuPrefix, setSkuPrefix] = useState("")
  const [customColor, setCustomColor] = useState("")
  const [pickerOpen, setPickerOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  // Values already used by this product, offered as one-click shortcuts.
  const usedColors = useMemo(
    () => uniqueValues(existingVariants.map((variant) => variant.color)),
    [existingVariants],
  )
  const usedSizes = useMemo(
    () => uniqueValues(existingVariants.map((variant) => variant.size)),
    [existingVariants],
  )
  const usedMaterials = useMemo(
    () => uniqueValues(existingVariants.map((variant) => variant.material)),
    [existingVariants],
  )

  const selectedEditionIds = useMemo(
    () =>
      hasEditions
        ? editions.filter((edition) => editionIds.includes(edition.id)).map((edition) => edition.id)
        : [],
    [hasEditions, editions, editionIds],
  )

  const preview = useMemo(() => {
    const combos = buildVariantCombinations({
      editionIds: hasEditions ? selectedEditionIds : [null],
      colors: uniqueValues(colors.map(canonicalizeColorForStorage)),
      sizes: uniqueValues(sizes),
      materials: uniqueValues(materials),
    })
    const existing = new Set(existingVariants.map(variantComboKey))
    const fresh = combos.filter((combo) => !existing.has(variantComboKey(combo)))
    return { total: combos.length, fresh, skipped: combos.length - fresh.length }
  }, [hasEditions, selectedEditionIds, colors, sizes, materials, existingVariants])

  const skuExample = useMemo(() => {
    const first = preview.fresh[0]
    if (!first || !skuPrefix.trim()) return null
    const codes = editionSkuCodes(editions)
    return generatedVariantSku(skuPrefix, {
      editionCode: first.edition_id && editions.length > 1 ? codes.get(first.edition_id) : null,
      color: first.color,
      size: first.size,
      material: first.material,
    })
  }, [preview.fresh, skuPrefix, editions])

  const reset = () => {
    setEditionIds(defaultEditionIds())
    setColors([])
    setSizes([])
    setMaterials([])
    setStock("10")
    setSkuPrefix("")
    setCustomColor("")
    setError(null)
  }

  const useExistingValues = () => {
    setColors(usedColors)
    setSizes(usedSizes)
    setMaterials(usedMaterials)
    setError(null)
  }

  const addColor = (value: string) => {
    const color = canonicalizeColorForStorage(value)
    if (!color) return
    setColors((current) =>
      current.some((item) => sameValue(item, color)) ? current : [...current, color],
    )
    setError(null)
  }

  const stockNumber = stock.trim() === "" ? NaN : Number(stock)
  const missing: string[] = []
  if (hasEditions && selectedEditionIds.length === 0) missing.push("an edition")
  if (colors.length === 0) missing.push("a color")
  if (sizes.length === 0) missing.push("a size")
  if (materials.length === 0) missing.push("a material")

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setError(null)

    if (missing.length > 0) {
      setError(`Choose at least ${missing.join(", ")}.`)
      return
    }
    if (!Number.isInteger(stockNumber) || stockNumber < 0 || stockNumber > 100000) {
      setError("Stock must be a whole number from 0 to 100000.")
      return
    }
    if (preview.fresh.length === 0) {
      setError("All of these variants already exist. Nothing to add.")
      return
    }
    if (preview.total > MAX_GENERATED_VARIANTS) {
      setError(`That's more than ${MAX_GENERATED_VARIANTS} variants at once. Add them in smaller groups.`)
      return
    }

    setIsSubmitting(true)
    try {
      const result = await generateProductVariantsAction({
        product_id: productId,
        edition_ids: selectedEditionIds,
        colors,
        sizes,
        materials,
        quantity_stock: stockNumber,
        sku_prefix: skuPrefix.trim() || null,
      })
      if (!result.success) {
        setError(result.error)
        toast.error(result.error)
        return
      }
      toast.success(
        `${result.created} variant${result.created === 1 ? "" : "s"} added` +
          (result.skipped > 0 ? ` (${result.skipped} already existed)` : ""),
      )
      reset()
      setIsOpen(false)
      router.refresh()
    } catch (err) {
      console.error("Error adding variants:", err)
      const message = "Failed to add variants. Please try again."
      setError(message)
      toast.error(message)
    } finally {
      setIsSubmitting(false)
    }
  }

  if (!isOpen) {
    return (
      <div className="space-y-2">
        <p className="text-sm text-muted-foreground">
          Choose the colors, sizes and materials{hasEditions ? " for one or more editions" : ""}.
          Every combination is created at once; you can then adjust the stock of each one.
        </p>
        <Button
          onClick={() => {
            reset()
            setIsOpen(true)
          }}
          className="w-full sm:w-auto"
        >
          <Plus className="mr-2 h-4 w-4" />
          Add variants
        </Button>
      </div>
    )
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6" data-testid="add-variants-form">
      {(usedColors.length > 0 || usedSizes.length > 0 || usedMaterials.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed p-3">
          <p className="text-sm text-muted-foreground">
            {hasEditions
              ? "Adding a new edition? Start from the colors, sizes and materials this product already has."
              : "Start from the colors, sizes and materials this product already has."}
          </p>
          <Button type="button" variant="secondary" size="sm" onClick={useExistingValues}>
            <Sparkles className="mr-2 h-4 w-4" />
            Use current values
          </Button>
        </div>
      )}

      {/* 1. Editions */}
      {hasEditions && (
        <section className="space-y-2">
          <Label>
            Editions <span className="text-destructive">*</span>
          </Label>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Editions">
            {editions.map((edition) => {
              const selected = editionIds.includes(edition.id)
              return (
                <button
                  key={edition.id}
                  type="button"
                  onClick={() => setEditionIds((current) => toggleValue(current, edition.id))}
                  aria-pressed={selected}
                  className={cn(
                    "rounded-md border px-3 py-2 text-left text-sm transition-colors",
                    selected
                      ? "border-primary bg-primary/10"
                      : "border-border hover:border-primary/50",
                  )}
                >
                  <span className="block font-medium">
                    {edition.name}
                    {edition.is_hidden && (
                      <span className="ml-1 text-xs font-normal text-muted-foreground">(hidden)</span>
                    )}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {formatPrice(resolveEditionPrice(edition.price, productPrice))}
                  </span>
                </button>
              )
            })}
          </div>
        </section>
      )}

      {/* 2. Colors */}
      <section className="space-y-3">
        <Label>
          Colors <span className="text-destructive">*</span>
        </Label>
        {colors.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {colors.map((color) => (
              <ValueChip
                key={color}
                label={getColorDisplayName(color)}
                swatch={getColorSwatch(color)}
                onRemove={() => setColors((current) => current.filter((item) => item !== color))}
              />
            ))}
          </div>
        )}
        <div className="grid grid-cols-8 gap-2 sm:grid-cols-12">
          {COLOR_PALETTE.map((option) => {
            const selected = colors.some((item) => sameValue(item, option.hex))
            return (
              <button
                key={option.hex}
                type="button"
                onClick={() =>
                  setColors((current) => toggleValue(current, canonicalizeColorForStorage(option.hex)))
                }
                aria-pressed={selected}
                className={cn(
                  "relative h-8 w-8 rounded-full border-2 transition-all",
                  selected
                    ? "border-primary ring-2 ring-primary ring-offset-1"
                    : "border-border hover:border-primary/50",
                )}
                style={{ backgroundColor: option.hex }}
                aria-label={option.name}
                title={option.name}
              />
            )
          })}
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="flex-1">
            <CustomColorInput
              value={customColor}
              onChange={setCustomColor}
              onOpenPicker={() => setPickerOpen(true)}
            />
          </div>
          <Button
            type="button"
            variant="outline"
            disabled={!/^#[0-9A-F]{6}$/i.test(customColor)}
            onClick={() => {
              addColor(customColor)
              setCustomColor("")
            }}
          >
            Add color
          </Button>
        </div>
        {pickerOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
            onClick={() => setPickerOpen(false)}
          >
            <div onClick={(e) => e.stopPropagation()}>
              <ChromePicker
                color={customColor || "#000000"}
                // react-color's change payload is untyped here.
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                onChange={(updated: any) => setCustomColor(String(updated.hex).toUpperCase())}
              />
            </div>
          </div>
        )}
      </section>

      {/* 3. Sizes */}
      <section className="space-y-3">
        <Label>
          Sizes <span className="text-destructive">*</span>
        </Label>
        {sizes.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {sizes.map((size) => (
              <ValueChip
                key={size}
                label={size}
                onRemove={() => setSizes((current) => current.filter((item) => item !== size))}
              />
            ))}
          </div>
        )}
        {SIZE_GROUPS.map((group) => (
          <div key={group.label} className="flex flex-wrap items-center gap-2">
            <span className="w-16 text-xs text-muted-foreground">{group.label}</span>
            {group.sizes.map((size) => {
              const selected = sizes.some((item) => sameValue(item, size))
              return (
                <Button
                  key={size}
                  type="button"
                  size="sm"
                  variant={selected ? "default" : "outline"}
                  onClick={() => setSizes((current) => toggleValue(current, size))}
                  aria-pressed={selected}
                  className="min-w-[44px]"
                >
                  {size}
                </Button>
              )
            })}
          </div>
        ))}
        <AddValueInput
          id="add-size"
          placeholder="Other size (e.g. 2T, 32/34)"
          maxLength={20}
          onAdd={(value) =>
            setSizes((current) =>
              current.some((item) => sameValue(item, value)) ? current : [...current, value],
            )
          }
        />
      </section>

      {/* 4. Materials */}
      <section className="space-y-3">
        <Label htmlFor="add-material">
          Materials <span className="text-destructive">*</span>
        </Label>
        {materials.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {materials.map((material) => (
              <ValueChip
                key={material}
                label={material}
                onRemove={() =>
                  setMaterials((current) => current.filter((item) => item !== material))
                }
              />
            ))}
          </div>
        )}
        {usedMaterials.some((value) => !materials.some((item) => sameValue(item, value))) && (
          <div className="flex flex-wrap gap-2">
            {usedMaterials
              .filter((value) => !materials.some((item) => sameValue(item, value)))
              .map((value) => (
                <Button
                  key={value}
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setMaterials((current) => [...current, value])}
                >
                  <Plus className="mr-1 h-3 w-3" />
                  {value}
                </Button>
              ))}
          </div>
        )}
        <AddValueInput
          id="add-material"
          placeholder="e.g. Cotton, Leather"
          maxLength={100}
          onAdd={(value) =>
            setMaterials((current) =>
              current.some((item) => sameValue(item, value)) ? current : [...current, value],
            )
          }
        />
      </section>

      {/* 5. Stock + SKU */}
      <section className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="variants-stock">
            Stock for each variant <span className="text-destructive">*</span>
          </Label>
          <Input
            id="variants-stock"
            type="number"
            min="0"
            max="100000"
            step="1"
            value={stock}
            onChange={(e) => setStock(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">You can change each one afterwards.</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="variants-sku">SKU prefix (optional)</Label>
          <Input
            id="variants-sku"
            value={skuPrefix}
            onChange={(e) => setSkuPrefix(e.target.value)}
            placeholder="e.g. TSHIRT"
            maxLength={100}
          />
          <p className="text-xs text-muted-foreground">
            {skuExample ? `Example: ${skuExample}` : "Leave empty for no SKU."}
          </p>
        </div>
      </section>

      {/* Summary */}
      <div
        className="rounded-md border bg-muted/30 p-3 text-sm"
        data-testid="add-variants-summary"
        aria-live="polite"
      >
        {missing.length > 0 ? (
          <span className="text-muted-foreground">Choose at least {missing.join(", ")}.</span>
        ) : (
          <>
            <span className="font-medium">
              {preview.fresh.length} new variant{preview.fresh.length === 1 ? "" : "s"}
            </span>
            {preview.skipped > 0 && (
              <span className="text-muted-foreground">
                {" "}
                · {preview.skipped} already exist{preview.skipped === 1 ? "s" : ""} and will be skipped
              </span>
            )}
            <span className="block text-xs text-muted-foreground mt-1">
              {hasEditions
                ? "Each one sells at its edition's price. You can set a special price on a single variant later."
                : `Each one sells at the product price (${formatPrice(productPrice)}). You can set a special price on a single variant later.`}
            </span>
          </>
        )}
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            reset()
            setIsOpen(false)
          }}
          disabled={isSubmitting}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          loading={isSubmitting}
          disabled={missing.length > 0 || preview.fresh.length === 0}
        >
          {preview.fresh.length > 0
            ? `Add ${preview.fresh.length} variant${preview.fresh.length === 1 ? "" : "s"}`
            : "Add variants"}
        </Button>
      </div>
    </form>
  )
}

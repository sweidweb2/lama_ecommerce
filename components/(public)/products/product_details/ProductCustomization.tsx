'use client'

import { useState, useMemo, useEffect, useRef } from 'react'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { ShoppingCart, Heart } from 'lucide-react'
import { toast } from 'sonner'
import { cn, formatPrice } from '@/lib/utils'
import { getColorSwatch } from '@/lib/constants/color-palette'
import { getColorDisplayName, isLightColor } from '@/lib/colors/color-match'
import { useProductVariant } from './ProductVariantProvider'
import { addItemToCartAction } from '@/actions/cart'
import { toggleWishlistAction } from '@/actions/wishlist'
import { useAuth } from '@/providers/AuthProvider'
import { ROLES } from '@/lib/constants/roles'
import { ROUTES } from '@/lib/constants/routes'
import Link from '@/components/ui/link'
import { resolveEditionPrice } from '@/lib/pricing/variant-price'
import type { ProductEdition, ProductVariant } from '@/types/product'

interface ProductCustomizationProps {
  productId: string
  variants: ProductVariant[]
  /** Editions (e.g. Original / Copy A); empty for products without editions. */
  editions?: ProductEdition[]
  /** Product base price, shown for editions without their own price. */
  basePrice?: number
}

/**
 * ProductCustomization Component
 * 
 * Maps to: customised_products table
 * 
 * Features:
 * - Edition selection (when the product has editions); options below are
 *   limited to the selected edition's variants
 * - Color palette selection (visual swatches)
 * - Size selection
 * - Material selection
 * - Quantity selector
 * - Add to cart functionality
 * - Stock validation
 */
export function ProductCustomization({
  productId,
  variants: allVariants,
  editions = [],
  basePrice = 0,
}: ProductCustomizationProps) {
  const {
    setSelectedVariantId,
    setSelectedColor: setContextSelectedColor,
    selectedEditionId,
    setSelectedEditionId,
  } = useProductVariant()
  const hasEditions = editions.length > 0
  const selectedEdition = hasEditions
    ? editions.find((edition) => edition.id === selectedEditionId) ?? null
    : null
  // Only the selected edition's variants can be chosen.
  const variants = useMemo(() => {
    if (!hasEditions) return allVariants
    if (!selectedEdition) return []
    return allVariants.filter((v) => v.edition_id === selectedEdition.id)
  }, [allVariants, hasEditions, selectedEdition])
  const { role } = useAuth()
  const isAdmin = role === ROLES.ADMIN
  const [selectedColor, setSelectedColor] = useState<string | null>(null)
  const [selectedSize, setSelectedSize] = useState<string | null>(null)
  const [selectedMaterial, setSelectedMaterial] = useState<string | null>(null)
  const [quantity, setQuantity] = useState(1)
  const [isAddingToCart, setIsAddingToCart] = useState(false)
  const [showColorAlert, setShowColorAlert] = useState(false)
  const [showSizeAlert, setShowSizeAlert] = useState(false)
  const [showMaterialAlert, setShowMaterialAlert] = useState(false)
  const [showEditionAlert, setShowEditionAlert] = useState(false)
  // Ref to prevent double-click - faster than state updates
  const isProcessingRef = useRef(false)

  // Extract unique attribute values
  const colors = useMemo(() => {
    return Array.from(new Set(variants.map((v) => v.color).filter(Boolean))) as string[]
  }, [variants])

  const sizes = useMemo(() => {
    return Array.from(new Set(variants.map((v) => v.size).filter(Boolean))) as string[]
  }, [variants])

  const materials = useMemo(() => {
    return Array.from(new Set(variants.map((v) => v.material).filter(Boolean))) as string[]
  }, [variants])

  const requiredOptionsLabel = useMemo(() => {
    const parts: string[] = []
    if (hasEditions && !selectedEdition) parts.push('edition')
    if (colors.length > 0) parts.push('color')
    if (sizes.length > 0) parts.push('size')
    if (materials.length > 0) parts.push('material')
    if (parts.length === 0) return 'options'
    if (parts.length === 1) return parts[0]
    if (parts.length === 2) return `${parts[0]} and ${parts[1]}`
    return `${parts.slice(0, -1).join(', ')}, and ${parts[parts.length - 1]}`
  }, [colors.length, sizes.length, materials.length, hasEditions, selectedEdition])

  // Find matching variant based on selections
  // Require each axis only when that axis has values on variants
  const selectedVariant = useMemo(() => {
    const hasRequiredColor = colors.length === 0 || selectedColor !== null
    const hasRequiredSize = sizes.length === 0 || selectedSize !== null
    const hasRequiredMaterial = materials.length === 0 || selectedMaterial !== null

    if (!hasRequiredColor || !hasRequiredSize || !hasRequiredMaterial) {
      return undefined
    }

    return variants.find((v) => {
      const colorMatch = colors.length === 0 || v.color === selectedColor
      const sizeMatch = sizes.length === 0 || v.size === selectedSize
      const materialMatch = materials.length === 0 || v.material === selectedMaterial
      // We intentionally DO NOT filter by stock here so we can
      // show a clear \"Out of stock\" state for the selected variant.
      return colorMatch && sizeMatch && materialMatch
    })
  }, [variants, selectedColor, selectedSize, selectedMaterial, colors.length, sizes.length, materials.length])

  // Check if a variant option is available (for enabling/disabling options)
  const isOptionAvailable = (type: 'color' | 'size' | 'material', value: string) => {
    return variants.some((v) => {
      const matchesType = v[type] === value
      const matchesOtherSelections =
        (colors.length === 0 || !selectedColor || v.color === selectedColor || type === 'color') &&
        (sizes.length === 0 || !selectedSize || v.size === selectedSize || type === 'size') &&
        (materials.length === 0 || !selectedMaterial || v.material === selectedMaterial || type === 'material')
      return matchesType && matchesOtherSelections && v.quantity_stock > 0
    })
  }

  // Stock per edition (an edition with no variants cannot be bought).
  const editionStock = useMemo(() => {
    const stock = new Map<string, { variants: number; inStock: boolean }>()
    for (const variant of allVariants) {
      if (!variant.edition_id) continue
      const current = stock.get(variant.edition_id) ?? { variants: 0, inStock: false }
      current.variants += 1
      current.inStock = current.inStock || variant.quantity_stock > 0
      stock.set(variant.edition_id, current)
    }
    return stock
  }, [allVariants])

  // Switching edition starts the option selection again (options differ).
  const handleEditionChange = (editionId: string) => {
    if (selectedEditionId === editionId) return
    setSelectedEditionId(editionId)
    setSelectedColor(null)
    setContextSelectedColor(null)
    setSelectedSize(null)
    setSelectedMaterial(null)
    setQuantity(1)
    setShowEditionAlert(false)
    setShowColorAlert(false)
    setShowSizeAlert(false)
    setShowMaterialAlert(false)
  }

  // Allow users to change color - clicking a different color will update selection
  const handleColorChange = (color: string) => {
    // If clicking the same color, allow deselecting (toggle)
    if (selectedColor === color) {
      setSelectedColor(null)
      setContextSelectedColor(null)
    } else {
      setSelectedColor(color)
      setContextSelectedColor(color)
    }
    setQuantity(1) // Reset quantity when color changes
    setShowColorAlert(false) // Clear alert when color is selected
  }

  // Allow users to change size - clicking a different size will update selection
  const handleSizeChange = (size: string) => {
    // If clicking the same size, allow deselecting (toggle)
    if (selectedSize === size) {
      setSelectedSize(null)
    } else {
      setSelectedSize(size)
    }
    setQuantity(1) // Reset quantity when size changes
    setShowSizeAlert(false) // Clear alert when size is selected
  }

  const handleMaterialChange = (material: string) => {
    if (selectedMaterial === material) {
      setSelectedMaterial(null)
    } else {
      setSelectedMaterial(material)
    }
    setQuantity(1)
    setShowMaterialAlert(false)
  }

  // Update selected variant ID in context (clear on deselect so price resets)
  useEffect(() => {
    if (selectedVariant) {
      setSelectedVariantId(selectedVariant.id)
    } else {
      setSelectedVariantId(null)
    }
  }, [selectedVariant, setSelectedVariantId])

  // Check if all required selections are made
  const hasRequiredSelections = useMemo(() => {
    if (hasEditions && !selectedEdition) return false
    const hasColor = colors.length === 0 || selectedColor !== null
    const hasSize = sizes.length === 0 || selectedSize !== null
    const hasMaterial = materials.length === 0 || selectedMaterial !== null
    return hasColor && hasSize && hasMaterial
  }, [hasEditions, selectedEdition, colors.length, sizes.length, materials.length, selectedColor, selectedSize, selectedMaterial])

  const isAvailable = hasRequiredSelections && selectedVariant && selectedVariant.quantity_stock > 0
  // An edition shown before it has any variant: its price is visible, but
  // there is nothing to buy yet.
  const selectedEditionUnavailable = Boolean(selectedEdition) && variants.length === 0
  const maxQuantity = selectedVariant?.quantity_stock || 0

  const handleAddToCart = async () => {
    // Double-click protection: check ref immediately (faster than state)
    if (isProcessingRef.current) {
      return // Already processing, ignore this click
    }

    if (selectedEditionUnavailable) {
      toast.error('Unavailable', {
        description: 'This edition is not available yet.',
      })
      return
    }

    // Check for required selections and show awareness messages
    if (!hasRequiredSelections) {
      if (hasEditions && !selectedEdition) {
        setShowEditionAlert(true)
      }
      if (colors.length > 0 && !selectedColor) {
        setShowColorAlert(true)
      }
      if (sizes.length > 0 && !selectedSize) {
        setShowSizeAlert(true)
      }
      if (materials.length > 0 && !selectedMaterial) {
        setShowMaterialAlert(true)
      }
      return
    }

    if (!selectedVariant) {
      toast.error('Please select options', {
        description: `Choose a ${requiredOptionsLabel} to continue.`,
        duration: 4000,
      })
      return
    }

    if (!isAvailable) {
      toast.error('Out of stock', {
        description: 'This variant is currently unavailable.',
      })
      return
    }

    if (quantity > maxQuantity) {
      toast.error('Insufficient stock', {
        description: `Only ${maxQuantity} units available.`,
      })
      return
    }

    // Set both ref and state immediately to prevent double-clicks
    isProcessingRef.current = true
    setIsAddingToCart(true)

    try {
      const result = await addItemToCartAction({
        customised_product_id: selectedVariant.id,
        quantity,
      })

      if (!result.success) {
        toast.error('Error', {
          description: result.error || 'Failed to add item to cart. Please try again.',
        })
        return
      }

      toast.success('Added to cart', {
        description: `${quantity} item(s) added successfully.`,
      })

      // Dispatch event to update floating cart button
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('cart-updated'))
      }
    } catch (error) {
      console.error('Error adding to cart:', error)
      toast.error('Error', {
        description: 'Failed to add item to cart. Please try again.',
      })
    } finally {
      // Reset both ref and state
      isProcessingRef.current = false
      setIsAddingToCart(false)
    }
  }

  const [isTogglingWishlist, setIsTogglingWishlist] = useState(false)
  const [isInWishlist, setIsInWishlist] = useState(false)
  const isProcessingWishlistRef = useRef(false)

  // Known heart state per variant on this page: switching back to a variant
  // already checked costs no request.
  const wishlistStatusRef = useRef(new Map<string, boolean>())

  // Check wishlist status when variant changes
  useEffect(() => {
    const variantId = selectedVariant?.id
    if (!variantId) {
      setIsInWishlist(false)
      return
    }

    const known = wishlistStatusRef.current.get(variantId)
    if (known !== undefined) {
      setIsInWishlist(known)
      return
    }

    // Quick clicks through sizes / colors cancel the request for the
    // variant left behind, so an older answer can't overwrite a newer one.
    const controller = new AbortController()

    const checkWishlistStatus = async () => {
      try {
        // API route (not Server Action) — avoids soft-refresh / scroll jump on PDP.
        const res = await fetch(
          `/api/wishlist/status?customised_product_id=${encodeURIComponent(variantId)}`,
          { cache: "no-store", signal: controller.signal },
        )
        if (!res.ok) return
        const result = (await res.json()) as {
          success?: boolean
          inWishlist?: boolean
        }
        if (result.success && !controller.signal.aborted) {
          const inWishlist = Boolean(result.inWishlist)
          wishlistStatusRef.current.set(variantId, inWishlist)
          setIsInWishlist(inWishlist)
        }
      } catch (error) {
        if (controller.signal.aborted) return
        console.error('Error checking wishlist status:', error)
      }
    }

    void checkWishlistStatus()
    return () => controller.abort()
  }, [selectedVariant?.id])

  const handleWishlistToggle = async () => {
    // Double-click protection
    if (isProcessingWishlistRef.current) {
      return
    }

    if (!selectedVariant) {
      toast.error('Please select options', {
        description: `Choose a ${requiredOptionsLabel} to add to wishlist.`,
      })
      return
    }

    if (!selectedVariant.id || typeof selectedVariant.id !== 'string') {
      toast.error('Invalid product variant', {
        description: 'Please refresh the page and try again.',
      })
      return
    }

    // Set both ref and state immediately to prevent double-clicks
    isProcessingWishlistRef.current = true
    setIsTogglingWishlist(true)

    // Optimistic update
    const previousState = isInWishlist
    setIsInWishlist(!previousState)

    try {
      const result = await toggleWishlistAction(selectedVariant.id)

      if (!result.success) {
        // Revert optimistic update on error
        setIsInWishlist(previousState)
        toast.error(result.error || 'Failed to update wishlist', {
          description: 'Please try again.',
        })
        return
      }

      // The action returns the new state: no second status request needed.
      const nowInWishlist =
        'inWishlist' in result && typeof result.inWishlist === 'boolean'
          ? result.inWishlist
          : !previousState
      wishlistStatusRef.current.set(selectedVariant.id, nowInWishlist)
      setIsInWishlist(nowInWishlist)

      // Show appropriate message
      toast.success(previousState ? 'Removed from wishlist' : 'Added to wishlist', {
        description: previousState
          ? 'Item removed from your wishlist.'
          : 'Item added to your wishlist.',
      })
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('wishlist:updated'))
      }
    } catch (error) {
      // Revert optimistic update on error
      setIsInWishlist(previousState)
      toast.error('An unexpected error occurred', {
        description: 'Please try again later.',
      })
      console.error('Error toggling wishlist:', error)
    } finally {
      // Reset both ref and state
      isProcessingWishlistRef.current = false
      setIsTogglingWishlist(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Edition Selection (e.g. Original / Copy A) */}
      {hasEditions && (
        <div className="space-y-3">
          <Label className="text-base font-semibold">Edition</Label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2" role="radiogroup" aria-label="Edition">
            {editions.map((edition) => {
              const stock = editionStock.get(edition.id)
              const isPurchasable = Boolean(stock && stock.variants > 0)
              const isSelected = selectedEdition?.id === edition.id
              return (
                <button
                  key={edition.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  // Unavailable editions stay selectable so shoppers can see
                  // their price; the buy button explains they can't be bought.
                  onClick={() => handleEditionChange(edition.id)}
                  data-testid="edition-option"
                  className={cn(
                    "rounded-lg border-2 p-3 text-left transition-all",
                    isSelected
                      ? "border-primary bg-primary/5 ring-2 ring-primary/20"
                      : "border-border hover:border-primary/50",
                    !isPurchasable && !isSelected && "opacity-60",
                  )}
                >
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="font-semibold">{edition.name}</span>
                    <span className="text-sm font-bold text-primary">
                      {formatPrice(resolveEditionPrice(edition.price, basePrice))}
                    </span>
                  </span>
                  {!isPurchasable ? (
                    <span className="mt-1 block text-xs text-muted-foreground">Unavailable</span>
                  ) : !stock?.inStock ? (
                    <span className="mt-1 block text-xs text-muted-foreground">Out of stock</span>
                  ) : null}
                </button>
              )
            })}
          </div>
          {selectedEdition?.description && (
            <p className="text-sm text-muted-foreground whitespace-pre-line" data-testid="edition-description">
              {selectedEdition.description}
            </p>
          )}
          {showEditionAlert && (
            <p className="text-sm text-destructive font-medium">Please select an edition</p>
          )}
        </div>
      )}

      {/* Color Palette Selection */}
      {colors.length > 0 && (
        <div className="space-y-3">
          <Label className="text-base font-semibold">Color</Label>
          <div className="flex flex-wrap gap-3">
            {colors.map((color) => {
              const isAvailable = isOptionAvailable('color', color)
              const isSelected = selectedColor === color
              // Stored value stays the HEX (used for matching + the swatch);
              // shoppers see a name from the internal color dictionary.
              const colorHex = getColorSwatch(color)
              const colorName = getColorDisplayName(color)
              const isLight = isLightColor(colorHex)

              return (
                <button
                  key={color}
                  type="button"
                  onClick={() => handleColorChange(color)}
                  disabled={!isAvailable}
                  className={cn(
                    "relative w-12 h-12 rounded-full border-2 transition-all",
                    isSelected
                      ? "border-primary ring-2 ring-primary/20 scale-110"
                      : "border-border hover:border-primary/50",
                    !isAvailable && "opacity-50 cursor-not-allowed"
                  )}
                  style={{ backgroundColor: colorHex }}
                  aria-label={`Select color ${colorName}`}
                  title={colorName}
                >
                  {isSelected && (
                    <div className="absolute inset-0 flex items-center justify-center">
                      <div className={cn(
                        "w-5 h-5 rounded-full border-2",
                        isLight ? "border-gray-800" : "border-white"
                      )}>
                        <div className={cn(
                          "w-full h-full rounded-full",
                          isLight ? "bg-gray-800" : "bg-white"
                        )} />
                      </div>
                    </div>
                  )}
                  {!isAvailable && (
                    <div className="absolute inset-0 flex items-center justify-center">
                      <div className="w-full h-0.5 bg-destructive rotate-45" />
                    </div>
                  )}
                </button>
              )
            })}
          </div>
          {showColorAlert && (
            <p className="text-sm text-destructive font-medium">Please select a color</p>
          )}
          {selectedColor && !showColorAlert && (
            <p className="text-sm text-muted-foreground">Selected: {getColorDisplayName(selectedColor)}</p>
          )}
        </div>
      )}

      {/* Size Selection */}
      {sizes.length > 0 && (
        <div className="space-y-3">
          <Label className="text-base font-semibold">Size</Label>
          <div className="flex flex-wrap gap-2">
            {sizes.map((size) => {
              const isAvailable = isOptionAvailable('size', size)
              const isSelected = selectedSize === size
              return (
                <Button
                  key={size}
                  type="button"
                  variant={isSelected ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => handleSizeChange(size)}
                  disabled={!isAvailable}
                  className={cn(
                    "min-w-[3rem]",
                    !isAvailable && 'opacity-50 cursor-not-allowed'
                  )}
                >
                  {size}
                </Button>
              )
            })}
          </div>
          {showSizeAlert && (
            <p className="text-sm text-destructive font-medium">Please select a size</p>
          )}
        </div>
      )}

      {/* Material Selection */}
      {materials.length > 0 && (
        <div className="space-y-3">
          <Label className="text-base font-semibold">Material</Label>
          <div className="flex flex-wrap gap-2">
            {materials.map((material) => {
              const isAvailable = isOptionAvailable('material', material)
              const isSelected = selectedMaterial === material
              return (
                <Button
                  key={material}
                  type="button"
                  variant={isSelected ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => handleMaterialChange(material)}
                  disabled={!isAvailable}
                  className={cn(
                    "min-w-[3rem]",
                    !isAvailable && 'opacity-50 cursor-not-allowed'
                  )}
                >
                  {material}
                </Button>
              )
            })}
          </div>
          {showMaterialAlert && (
            <p className="text-sm text-destructive font-medium">Please select a material</p>
          )}
        </div>
      )}

      {/* Quantity Selector - Show when variant is selected */}
      {selectedVariant && (
        <div className="space-y-3">
          <Label className="text-base font-semibold">Quantity</Label>
          <div className="flex items-center gap-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setQuantity(Math.max(1, quantity - 1))}
              disabled={quantity <= 1}
              className="h-10 w-10"
            >
              -
            </Button>
            <span className="w-16 text-center text-lg font-semibold">{quantity}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setQuantity(Math.min(maxQuantity, quantity + 1))}
              disabled={quantity >= maxQuantity}
              className="h-10 w-10"
            >
              +
            </Button>
            <span className="text-sm text-muted-foreground">
              ({maxQuantity} available)
            </span>
          </div>
        </div>
      )}

      {/* Stock Status */}
      {selectedVariant && (
        <div className="text-sm">
          {selectedVariant.quantity_stock > 0 ? (
            <p className="text-green-600 font-medium">
              ✓ In Stock ({selectedVariant.quantity_stock} units available)
            </p>
          ) : (
            <p className="text-red-600 font-medium">✗ Out of Stock</p>
          )}
        </div>
      )}

      {/* Add to Cart Button with Wishlist Icon — hidden for admins */}
      {isAdmin ? (
        <div className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
          <p>Admins cannot shop on the user pages.</p>
          <Link
            href={ROUTES.ADMIN_HOME}
            className="mt-2 inline-block font-medium text-primary hover:underline"
          >
            Go to Admin Panel
          </Link>
        </div>
      ) : (
      <div className="flex items-center gap-2">
        <Button
          size="lg"
          className="flex-1 h-12"
          onClick={handleAddToCart}
          loading={isAddingToCart}
          loadingText="Adding to cart"
          variant={!hasRequiredSelections ? 'outline' : 'default'}
          disabled={selectedEditionUnavailable}
        >
          <ShoppingCart className="mr-2 h-5 w-5" />
          {selectedEditionUnavailable
            ? 'Unavailable'
            : !hasRequiredSelections
            ? 'Add to Cart'
            : !isAvailable
            ? 'Out of Stock'
            : 'Add to Cart'}
        </Button>

      {/* Wishlist Button - heart icon with visible label for accessibility & tests */}
      <button
        type="button"
        onClick={handleWishlistToggle}
        disabled={!selectedVariant || isTogglingWishlist}
        className={`
            h-12 px-3 rounded-lg border-2 transition-all duration-300 flex items-center justify-center gap-2 text-sm font-medium
            ${isInWishlist
              ? 'bg-red-500 border-red-500 text-white shadow-lg shadow-red-500/20 hover:bg-red-600'
              : 'bg-background border-border hover:border-red-200 hover:bg-red-50/50 text-muted-foreground'
            }
            ${isTogglingWishlist ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer'}
            ${!selectedVariant ? 'opacity-50 cursor-not-allowed' : ''}
          `}
        aria-label={isInWishlist ? 'Remove from wishlist' : 'Add to wishlist'}
      >
        <Heart
          className={`h-5 w-5 transition-all duration-300 ${
            isInWishlist
              ? 'fill-white text-white scale-110'
              : 'text-muted-foreground'
          } ${isTogglingWishlist ? 'opacity-50 animate-pulse' : ''}`}
        />
        <span>
          {isInWishlist ? 'In wishlist' : 'Add to wishlist'}
        </span>
      </button>
      </div>
      )}
    </div>
  )
}

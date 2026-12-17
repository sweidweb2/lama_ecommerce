'use client'

import { useMemo } from 'react'
import { formatPrice } from '@/lib/utils'
import { resolveEditionPrice, resolveVariantUnitPrice } from '@/lib/pricing/variant-price'
import { useProductVariant } from './ProductVariantProvider'
import type { ProductEdition, ProductVariant } from '@/types/product'

interface ProductPricingProps {
  basePrice: number
  variants: ProductVariant[]
  editions?: ProductEdition[]
}

/**
 * ProductPricing Component
 *
 * Maps to: products.price (base price)
 *          product_editions.price (edition price, e.g. Original / Copy A)
 *          customised_products.price_override (variant-specific pricing)
 *
 * Pricing Logic (same as checkout):
 * - variant price_override, else edition price, else base product price
 * - Before a variant is chosen, shows the selected edition's price
 */
export function ProductPricing({
  basePrice,
  variants,
  editions = [],
}: ProductPricingProps) {
  const { selectedVariantId, selectedEditionId } = useProductVariant()

  const editionById = useMemo(
    () => new Map(editions.map((edition) => [edition.id, edition])),
    [editions],
  )

  const unitPriceOf = useMemo(
    () => (variant: ProductVariant) =>
      resolveVariantUnitPrice({
        priceOverride: variant.price_override,
        editionPrice: variant.edition_id ? editionById.get(variant.edition_id)?.price : null,
        basePrice,
      }),
    [basePrice, editionById],
  )

  const selectedEdition = selectedEditionId ? editionById.get(selectedEditionId) : undefined

  // Variants the shopper is choosing between right now.
  const scopedVariants = useMemo(
    () =>
      selectedEdition
        ? variants.filter((v) => v.edition_id === selectedEdition.id)
        : variants,
    [variants, selectedEdition],
  )

  const displayPrice = useMemo(() => {
    if (selectedVariantId) {
      const variant = variants.find((v) => v.id === selectedVariantId)
      if (variant) return unitPriceOf(variant)
    }
    if (selectedEdition) {
      return resolveEditionPrice(selectedEdition.price, basePrice)
    }
    return basePrice
  }, [basePrice, variants, selectedVariantId, selectedEdition, unitPriceOf])

  // Prices differ between the variants in scope (e.g. a pricier size).
  const hasPriceVariation = useMemo(() => {
    const prices = new Set(scopedVariants.map((v) => unitPriceOf(v).toFixed(2)))
    return prices.size > 1
  }, [scopedVariants, unitPriceOf])

  return (
    <div className="space-y-2">
      <div className="flex items-baseline gap-3">
        <span className="text-4xl font-bold" data-testid="product-price">
          {formatPrice(displayPrice)}
        </span>
        {hasPriceVariation && !selectedVariantId && (
          <span className="text-sm text-muted-foreground">
            (varies by variant)
          </span>
        )}
      </div>
    </div>
  )
}

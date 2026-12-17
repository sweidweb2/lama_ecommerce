'use client'

import { createContext, useContext, useState, ReactNode } from 'react'

interface ProductVariantContextType {
  /** Selected edition (products sold as e.g. Original / Copy A). */
  selectedEditionId: string | null
  setSelectedEditionId: (id: string | null) => void
  selectedVariantId: string | null
  setSelectedVariantId: (id: string | null) => void
  selectedColor: string | null
  setSelectedColor: (color: string | null) => void
}

const ProductVariantContext = createContext<ProductVariantContextType | undefined>(undefined)

export function ProductVariantProvider({
  children,
  initialEditionId = null,
}: {
  children: ReactNode
  /** Edition selected on first render (first available edition). */
  initialEditionId?: string | null
}) {
  const [selectedEditionId, setSelectedEditionId] = useState<string | null>(initialEditionId)
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null)
  const [selectedColor, setSelectedColor] = useState<string | null>(null)

  return (
    <ProductVariantContext.Provider
      value={{
        selectedEditionId,
        setSelectedEditionId,
        selectedVariantId,
        setSelectedVariantId,
        selectedColor,
        setSelectedColor,
      }}
    >
      {children}
    </ProductVariantContext.Provider>
  )
}

export function useProductVariant() {
  const context = useContext(ProductVariantContext)
  if (context === undefined) {
    throw new Error('useProductVariant must be used within ProductVariantProvider')
  }
  return context
}

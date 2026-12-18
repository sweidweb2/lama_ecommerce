'use client'

import { ProductWithRelations } from '@/types/product'
import { ProductCard } from '@/components/common/ProductCard'

/** Cards in the first row at the widest breakpoint (lg:grid-cols-4). */
const FIRST_ROW_COUNT = 4

interface ProductGridProps {
    products: ProductWithRelations[]
}

export function ProductGrid({ products }: ProductGridProps) {
    if (products.length === 0) {
        return (
            <div className="flex flex-col items-center justify-center py-20 text-center">
                <h3 className="text-xl font-semibold">No products found</h3>
                <p className="text-muted-foreground mt-2">
                    Try adjusting your filters or search criteria.
                </p>
            </div>
        )
    }

    return (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-4 gap-4 md:gap-6">
            {products.map((product, index) => (
                // The first row is usually the largest paint on the page.
                <ProductCard
                    key={product.id}
                    product={product}
                    priority={index < FIRST_ROW_COUNT}
                />
            ))}
        </div>
    )
}

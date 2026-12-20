'use client'

import { useState, useMemo } from "react"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Button } from "@/components/ui/button"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { TableWrapper } from "@/components/admin/table-wrapper"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { formatPrice } from "@/lib/utils"
import { EditVariantDialog } from "./EditVariantDialog"
import { DeleteVariantDialog } from "./DeleteVariantDialog"
import { resolveVariantUnitPrice } from "@/lib/pricing/variant-price"
import { displayColorName } from "@/lib/products/variant-label"
import { getColorSwatch } from "@/lib/constants/color-palette"
import type { ProductEdition } from "@/types/product"

export interface ProductVariant {
  id: string
  product_id: string
  edition_id?: string | null
  color: string | null
  size: string | null
  material: string | null
  quantity_stock: number
  sku_variant: string | null
  price_override: number | null
  created_at: string
}

interface VariantsTableProps {
  variants: ProductVariant[]
  productPrice: number
  editions?: ProductEdition[]
}

const VARIANTS_PER_PAGE = 15

function Pagination({
  page,
  totalPages,
  onChange,
}: {
  page: number
  totalPages: number
  onChange: (page: number) => void
}) {
  return (
    <div className="flex items-center justify-center gap-2">
      <Button
        variant="outline"
        size="icon"
        onClick={() => onChange(page - 1)}
        disabled={page <= 1}
        aria-label="Previous page"
      >
        <ChevronLeft className="h-4 w-4" />
      </Button>
      <span className="text-sm text-muted-foreground">
        Page {page} of {totalPages}
      </span>
      <Button
        variant="outline"
        size="icon"
        onClick={() => onChange(page + 1)}
        disabled={page >= totalPages}
        aria-label="Next page"
      >
        <ChevronRight className="h-4 w-4" />
      </Button>
    </div>
  )
}

export function VariantsTable({
  variants,
  productPrice,
  editions = [],
}: VariantsTableProps) {
  const hasEditions = editions.length > 0
  const editionById = useMemo(
    () => new Map(editions.map((edition) => [edition.id, edition])),
    [editions],
  )
  // "all" or an edition id.
  const [editionTab, setEditionTab] = useState<string>("all")
  const [currentPage, setCurrentPage] = useState(1)

  // Variant count per edition tab.
  const countByEdition = useMemo(() => {
    const counts = new Map<string, number>()
    for (const variant of variants) {
      if (!variant.edition_id) continue
      counts.set(variant.edition_id, (counts.get(variant.edition_id) ?? 0) + 1)
    }
    return counts
  }, [variants])

  // Variants of the selected tab.
  const filteredVariants = useMemo(() => {
    if (editionTab === "all") return variants
    return variants.filter((variant) => variant.edition_id === editionTab)
  }, [variants, editionTab])

  // The Edition column only adds information on the "All" tab.
  const showEditionColumn = hasEditions && editionTab === "all"
  const selectedTabName = editionById.get(editionTab)?.name ?? ""

  const totalPages = Math.max(1, Math.ceil(filteredVariants.length / VARIANTS_PER_PAGE))
  const page = Math.min(currentPage, totalPages)

  const paginatedVariants = useMemo(() => {
    const startIndex = (page - 1) * VARIANTS_PER_PAGE
    return filteredVariants.slice(startIndex, startIndex + VARIANTS_PER_PAGE)
  }, [filteredVariants, page])

  const handleTabChange = (value: string) => {
    setEditionTab(value)
    setCurrentPage(1)
  }

  const handlePageChange = (next: number) => {
    setCurrentPage(next)
  }

  if (variants.length === 0) {
    return (
      <div className="text-center py-8 text-muted-foreground">
        <p>No variants yet. Use &quot;Add variants&quot; above to create them.</p>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {/* Variants per edition */}
      {hasEditions && (
        <Tabs value={editionTab} onValueChange={handleTabChange}>
          <TabsList
            aria-label="Variants by edition"
            className="h-auto max-w-full flex-wrap justify-start"
          >
            <TabsTrigger value="all" className="px-3">
              All
              <span className="ml-1.5 text-xs text-muted-foreground">{variants.length}</span>
            </TabsTrigger>
            {editions.map((edition) => (
              <TabsTrigger key={edition.id} value={edition.id} className="px-3">
                {edition.name}
                {edition.is_hidden && (
                  <span className="ml-1 text-xs font-normal text-destructive">(hidden)</span>
                )}
                <span className="ml-1.5 text-xs text-muted-foreground">
                  {countByEdition.get(edition.id) ?? 0}
                </span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      )}

      {totalPages > 1 && (
        <Pagination page={page} totalPages={totalPages} onChange={handlePageChange} />
      )}

      {/* Table */}
      <TableWrapper>
        <Table>
          <TableHeader>
            <TableRow>
              {showEditionColumn && <TableHead>Edition</TableHead>}
              <TableHead>Color</TableHead>
              <TableHead>Size</TableHead>
              <TableHead>Material</TableHead>
              <TableHead>Stock</TableHead>
              <TableHead>SKU Variant</TableHead>
              <TableHead>Price</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {paginatedVariants.length === 0 ? (
              <TableRow>
                <TableCell colSpan={showEditionColumn ? 8 : 7} className="text-center py-8 text-muted-foreground">
                  {filteredVariants.length === 0
                    ? `No variants for ${selectedTabName} yet. Use "Add variants" above, or copy existing variants to it from their edit button.`
                    : "No variants on this page."}
                </TableCell>
              </TableRow>
            ) : (
              paginatedVariants.map((variant) => (
                <TableRow key={variant.id}>
                  {showEditionColumn && (
                    <TableCell className="max-w-[160px] truncate font-medium">
                      {variant.edition_id
                        ? editionById.get(variant.edition_id)?.name ?? "—"
                        : "—"}
                      {variant.edition_id && editionById.get(variant.edition_id)?.is_hidden && (
                        <span className="ml-1 text-xs font-normal text-destructive">(hidden)</span>
                      )}
                    </TableCell>
                  )}
                  <TableCell>
                    {variant.color ? (
                      <div className="flex items-center gap-2 max-w-[200px]">
                        <div
                          className="w-4 h-4 rounded-full border border-border shrink-0"
                          style={{ backgroundColor: getColorSwatch(variant.color) }}
                          title={variant.color}
                        />
                        <span className="truncate" title={variant.color}>
                          {displayColorName(variant.color)}
                        </span>
                      </div>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell className="max-w-[140px] truncate">
                    {variant.size || "—"}
                  </TableCell>
                  <TableCell className="max-w-[180px] truncate">
                    {variant.material || "—"}
                  </TableCell>
                  <TableCell>
                    <span className={variant.quantity_stock === 0 ? "text-destructive" : ""}>
                      {variant.quantity_stock}
                    </span>
                  </TableCell>
                  <TableCell className="font-mono text-sm max-w-[200px] truncate">
                    {variant.sku_variant || "—"}
                  </TableCell>
                  <TableCell>
                    {variant.price_override !== null && variant.price_override !== undefined ? (
                      <span className="inline-flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold">{formatPrice(variant.price_override)}</span>
                        <span className="rounded border px-1 text-[10px] text-muted-foreground">
                          special
                        </span>
                      </span>
                    ) : (
                      <span
                        className="text-muted-foreground"
                        title={variant.edition_id ? "Edition price" : "Product price"}
                      >
                        {formatPrice(
                          resolveVariantUnitPrice({
                            editionPrice: variant.edition_id
                              ? editionById.get(variant.edition_id)?.price
                              : null,
                            basePrice: productPrice,
                          }),
                        )}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-2">
                      <EditVariantDialog
                        variant={variant}
                        productPrice={productPrice}
                        editions={editions}
                      />
                      <DeleteVariantDialog variant={variant} />
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </TableWrapper>

      {totalPages > 1 && (
        <Pagination page={page} totalPages={totalPages} onChange={handlePageChange} />
      )}
    </div>
  )
}

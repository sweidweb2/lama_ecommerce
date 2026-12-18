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
import { MAIN_EDITION_KEY, mainEditionLabel } from "@/lib/products/main-edition"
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
  /** Name of the main product choice (variants with no edition). */
  mainLabel?: string
  editions?: ProductEdition[]
}

const VARIANTS_PER_PAGE = 10
const MAX_PAGES = 10

export function VariantsTable({
  variants,
  productPrice,
  mainLabel,
  editions = [],
}: VariantsTableProps) {
  const hasEditions = editions.length > 0
  const mainName = mainEditionLabel(mainLabel)
  const editionById = useMemo(
    () => new Map(editions.map((edition) => [edition.id, edition])),
    [editions],
  )
  // "all", MAIN_EDITION_KEY, or an edition id.
  const [editionTab, setEditionTab] = useState<string>("all")
  const [currentPage, setCurrentPage] = useState(1)

  // Variant count per tab (main product and each edition).
  const countByEdition = useMemo(() => {
    const counts = new Map<string, number>()
    for (const variant of variants) {
      const key = variant.edition_id ?? MAIN_EDITION_KEY
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    return counts
  }, [variants])

  // Variants of the selected tab.
  const filteredVariants = useMemo(() => {
    if (editionTab === "all") return variants
    return variants.filter(
      (variant) => (variant.edition_id ?? MAIN_EDITION_KEY) === editionTab,
    )
  }, [variants, editionTab])

  // The Edition column only adds information on the "All" tab.
  const showEditionColumn = hasEditions && editionTab === "all"
  const selectedTabName =
    editionTab === MAIN_EDITION_KEY
      ? mainName
      : editionById.get(editionTab)?.name ?? ""

  // Calculate pagination
  const maxVariantsToShow = MAX_PAGES * VARIANTS_PER_PAGE
  const limitedFilteredVariants = useMemo(() => {
    return filteredVariants.slice(0, maxVariantsToShow)
  }, [filteredVariants, maxVariantsToShow])

  const totalPages = useMemo(() => {
    return Math.min(
      Math.ceil(limitedFilteredVariants.length / VARIANTS_PER_PAGE),
      MAX_PAGES
    )
  }, [limitedFilteredVariants.length])

  // Paginate the filtered results
  const paginatedVariants = useMemo(() => {
    const startIndex = (currentPage - 1) * VARIANTS_PER_PAGE
    const endIndex = startIndex + VARIANTS_PER_PAGE
    return limitedFilteredVariants.slice(startIndex, endIndex)
  }, [limitedFilteredVariants, currentPage])

  const handleTabChange = (value: string) => {
    setEditionTab(value)
    setCurrentPage(1)
  }

  const handlePageChange = (page: number) => {
    setCurrentPage(page)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  if (variants.length === 0) {
    return (
      <div className="text-center py-8 text-muted-foreground">
        <p>No product variants available.</p>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {/* Variants per choice: main product and each edition */}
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
            <TabsTrigger value={MAIN_EDITION_KEY} className="px-3">
              {mainName}
              <span className="ml-1 text-xs font-normal text-muted-foreground">(main)</span>
              <span className="ml-1.5 text-xs text-muted-foreground">
                {countByEdition.get(MAIN_EDITION_KEY) ?? 0}
              </span>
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

      {/* Pagination - Top */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-2">
          <Button
            variant="outline"
            size="icon"
            onClick={() => handlePageChange(currentPage - 1)}
            disabled={currentPage <= 1}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>

          <div className="flex items-center gap-1">
            {Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => (
              <Button
                key={page}
                variant={currentPage === page ? 'default' : 'outline'}
                size="sm"
                className="w-9"
                onClick={() => handlePageChange(page)}
              >
                {page}
              </Button>
            ))}
          </div>

          <Button
            variant="outline"
            size="icon"
            onClick={() => handlePageChange(currentPage + 1)}
            disabled={currentPage >= totalPages}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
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
                    ? `No variants for ${selectedTabName} yet. Add one with "Create Customized Product", or tick it under "Also add to" when editing a variant.`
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
                        : mainName}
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
                          style={{ backgroundColor: variant.color }}
                          title={variant.color}
                        />
                        <span className="truncate">{variant.color}</span>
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
                      <span className="font-semibold" title="Variant price override">
                        {formatPrice(variant.price_override)}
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
                        mainLabel={mainLabel}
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

      {/* Pagination - Bottom */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-2 mt-4">
          <Button
            variant="outline"
            size="icon"
            onClick={() => handlePageChange(currentPage - 1)}
            disabled={currentPage <= 1}
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>

          <div className="flex items-center gap-1">
            {Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => (
              <Button
                key={page}
                variant={currentPage === page ? 'default' : 'outline'}
                size="sm"
                className="w-9"
                onClick={() => handlePageChange(page)}
              >
                {page}
              </Button>
            ))}
          </div>

          <Button
            variant="outline"
            size="icon"
            onClick={() => handlePageChange(currentPage + 1)}
            disabled={currentPage >= totalPages}
          >
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      )}
    </div>
  )
}

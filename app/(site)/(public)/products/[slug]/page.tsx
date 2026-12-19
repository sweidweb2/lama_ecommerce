import type { Metadata } from 'next'
import { Suspense } from 'react'
import { notFound } from 'next/navigation'
import { getCurrentAuthUserIdFromComponent } from '@/repositories/auth.repository'
import { getProductVariantsByProductIdService } from '@/services/product_variant.service'
import { getStorefrontProductEditionsService } from '@/services/product_edition.service'
import { getProductBySlugService, getRelatedProductsService } from '@/services/product.service'
import { canUserReviewProductService, getProductReviewsService } from '@/services/review.service'
import { getProductQuestionsService } from '@/services/product_question.service'
import { productToMetadata } from '@/lib/seo/metadata'
import { Breadcrumbs } from '@/components/common/Breadcrumbs'
import { ProductMediaGallery } from '@/components/(public)/products/product_details/ProductMediaGallery'
import { ProductCoreInfo } from '@/components/(public)/products/product_details/ProductCoreInfo'
import { ProductPricing } from '@/components/(public)/products/product_details/ProductPricing'
import { ProductCustomization } from '@/components/(public)/products/product_details/ProductCustomization'
import { ProductVariantProvider } from '@/components/(public)/products/product_details/ProductVariantProvider'
import { ProductReviews } from '@/components/(public)/products/product_details/ProductReviews'
import { ProductComments } from '@/components/(public)/products/product_details/ProductComments'
import { ProductQA } from '@/components/(public)/products/product_details/ProductQA'
import { ProductRelated } from '@/components/(public)/products/product_details/ProductRelated'
import { ProductMetadata } from '@/components/(public)/products/product_details/ProductMetadata'
import { ProductViewTracker } from '@/components/(public)/products/product_details/ProductViewTracker'
import { buildStorefrontChoices } from '@/lib/products/main-edition'
import { Skeleton } from '@/components/ui/skeleton'
import type { ProductEdition, ProductVariant } from '@/types/product'

/**
 * First choice that can be bought (in stock, else with variants, else first).
 * Choices are in display order, so the main product wins when it is in stock.
 */
function pickInitialEdition(
  editions: ProductEdition[],
  variants: ProductVariant[],
): string | null {
  if (editions.length === 0) return null
  const inStock = editions.find((edition) =>
    variants.some((v) => v.edition_id === edition.id && v.quantity_stock > 0),
  )
  if (inStock) return inStock.id
  const withVariants = editions.find((edition) =>
    variants.some((v) => v.edition_id === edition.id),
  )
  return (withVariants ?? editions[0]).id
}

interface ProductPageProps {
  params: Promise<{
    slug: string
  }>
}

/**
 * Product Details Page
 *
 * Architecture:
 * - Single source of truth: Database schema (products, product_images, customised_products)
 * - Component-based: Each section is a self-contained, reusable component
 * - Data-driven: All UI reflects actual database structure
 * - Scalable: Easy to extend with new attributes/variants
 *
 * Component Organization:
 * - ProductMediaGallery: Maps to product_images table
 * - ProductCoreInfo: Maps to products table (name, description, category, brand)
 * - ProductPricing: Maps to products.price, product_editions.price and customised_products.price_override
 * - ProductCustomization: Variant selection, stock, ATC / wishlist
 * - ProductReviews: Maps to reviews table (summary)
 * - ProductComments: Review list + write form
 * - ProductQA: Approved Q&A list + ask form
 * - ProductRelated: Related products by priority (brand+category, then brand, then category, then rest)
 * - ProductMetadata: SKU, timestamps, etc.
 */
export async function generateMetadata({
  params,
}: ProductPageProps): Promise<Metadata> {
  const { slug } = await params
  const product = await getProductBySlugService(slug)

  if (!product) {
    return { title: 'Product not found' }
  }

  return productToMetadata(product)
}

export default async function ProductDetailsPage({ params }: ProductPageProps) {
  const { slug } = await params

  // Fetch product by slug from database
  const product = await getProductBySlugService(slug)
  
  if (!product) {
    notFound()
  }

  // Above-the-fold data only. Reviews, Q&A and related products stream in
  // below (see ProductExtras) so they never hold back the buy box.
  const [realVariants, editionsResult] = await Promise.all([
    getProductVariantsByProductIdService(product.id),
    // A failure must not look like "no editions" (that would mix the
    // variants of every edition with no picker), so it is kept apart.
    getStorefrontProductEditionsService(product.id).then(
      (editions) => ({ editions, failed: false }),
      (error: unknown) => {
        console.error('Failed to load product editions:', error)
        return { editions: [] as ProductEdition[], failed: true }
      },
    ),
  ])

  // Extract related data from product relations
  const category = product.category ?? undefined
  const brand = product.brand ?? undefined
  const images = product.images || []
  
  const productVariants: ProductVariant[] = realVariants.map((variant) => ({
    id: variant.id,
    product_id: variant.product_id,
    edition_id: variant.edition_id ?? null,
    color: variant.color,
    size: variant.size,
    material: variant.material,
    quantity_stock: variant.quantity_stock,
    sku_variant: variant.sku_variant,
    price_override: variant.price_override,
    created_at: variant.created_at,
  }))

  // Editions failed to load while some variants belong to one: the buy box
  // can't tell the choices apart, so the shopper is asked to try again.
  const editionsUnavailable =
    editionsResult.failed && productVariants.some((variant) => variant.edition_id)

  // The main product is a choice of its own beside the editions.
  const { choices: editions, variants } = editionsUnavailable
    ? { choices: [] as ProductEdition[], variants: [] as ProductVariant[] }
    : buildStorefrontChoices(product, editionsResult.editions, productVariants)

  const initialEditionId = pickInitialEdition(editions, variants)

  return (
    <div className="min-h-screen">
      {/* Track product view (client-side) */}
      <ProductViewTracker productId={product.id} />
      
      {/* Breadcrumbs */}
      <div className="container mx-auto px-4 sm:px-6 lg:px-8">
        <Breadcrumbs
          className="py-4 md:py-6"
          items={[
            { label: 'Home', href: '/' },
            { label: 'Products', href: '/products' },
            { label: product.name },
          ]}
        />
      </div>

      {/* Main Content */}
      <div className="container mx-auto px-4 sm:px-6 lg:px-8 pb-8 sm:pb-12 lg:pb-16">
        <ProductVariantProvider initialEditionId={initialEditionId}>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 lg:gap-12 xl:gap-16">
            {/* Left Column: Media Gallery */}
            <div className="lg:sticky lg:top-24 lg:self-start">
              <ProductMediaGallery
                productName={product.name}
                images={images}
                variants={variants}
                isFeatured={product.is_featured}
                isTrending={product.is_trending}
              />
            </div>

            {/* Right Column: Product Information */}
            <div className="space-y-6">
              {/* Core Information */}
              <ProductCoreInfo
                name={product.name}
                description={product.description}
                category={category}
                brand={brand}
                isFeatured={product.is_featured}
                isTrending={product.is_trending}
              />

              {/* Pricing */}
              <ProductPricing
                basePrice={product.price}
                variants={variants}
                editions={editions}
              />

              {/* Product Customization (Color, Size, Quantity, Add to Cart) */}
              {editionsUnavailable ? (
                <div
                  className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 space-y-3"
                  data-testid="editions-load-error"
                >
                  <p className="text-sm font-medium">
                    We couldn&apos;t load the options for this product.
                  </p>
                  <a
                    href={`/products/${encodeURIComponent(product.slug)}`}
                    className="inline-flex h-9 items-center rounded-md border px-4 text-sm font-medium hover:bg-muted"
                  >
                    Try again
                  </a>
                </div>
              ) : variants.length > 0 || editions.length > 0 ? (
                // Editions show even before they have variants (name + price,
                // marked Unavailable), so the picker renders for them too.
                <ProductCustomization
                  productId={product.id}
                  variants={variants}
                  editions={editions}
                  basePrice={product.price}
                />
              ) : (
                <p className="text-sm text-muted-foreground">
                  No purchase options available for this product.
                </p>
              )}

              {/* Metadata */}
              <ProductMetadata
                sku={product.sku}
                slug={product.slug}
              />
            </div>
          </div>
        </ProductVariantProvider>

        <Suspense fallback={<ProductExtrasSkeleton />}>
          <ProductExtras
            product={{
              id: product.id,
              slug: product.slug,
              brand_id: product.brand_id,
              category_id: product.category_id,
              stats: product.stats,
            }}
          />
        </Suspense>
      </div>
    </div>
  )
}

type ProductExtrasProps = {
  product: {
    id: string
    slug: string
    brand_id: string | null
    category_id: string | null
    stats?: Parameters<typeof ProductReviews>[0]['stats'] | null
  }
}

/** Reviews, Q&A and related products, streamed after the buy box. */
async function ProductExtras({ product }: ProductExtrasProps) {
  const [user, relatedProducts, reviews, questions, canReview] = await Promise.all([
    getCurrentAuthUserIdFromComponent(),
    getRelatedProductsService(
      {
        id: product.id,
        brand_id: product.brand_id,
        category_id: product.category_id,
      },
      12,
    ),
    getProductReviewsService(product.id),
    getProductQuestionsService(product.id),
    // Reviews need a delivered order (auth lookup is cached per request).
    getCurrentAuthUserIdFromComponent().then((viewer) =>
      viewer ? canUserReviewProductService(viewer.id, product.id) : false,
    ),
  ])

  return (
    <>
      {/* Reviews Section */}
      <div className="mt-6 sm:mt-8 pt-4 sm:pt-6 border-t">
        <ProductReviews
          productId={product.id}
          reviews={reviews}
          stats={product.stats || undefined}
        />
      </div>

      {/* Comments Section */}
      <div className="mt-6 sm:mt-8 pt-4 sm:pt-6 border-t">
        <ProductComments
          productId={product.id}
          productSlug={product.slug}
          reviews={reviews}
          isAuthenticated={!!user}
          canReview={canReview}
        />
      </div>

      {/* Q&A Section */}
      <div className="mt-6 sm:mt-8 pt-4 sm:pt-6 border-t">
        <ProductQA
          productId={product.id}
          productSlug={product.slug}
          questions={questions}
          isAuthenticated={!!user}
        />
      </div>

      {/* Related Products */}
      {relatedProducts.length > 0 && (
        <div className="mt-6 sm:mt-8 pt-4 sm:pt-6 border-t">
          <ProductRelated products={relatedProducts} />
        </div>
      )}
    </>
  )
}

function ProductExtrasSkeleton() {
  return (
    <div className="mt-6 sm:mt-8 pt-4 sm:pt-6 border-t space-y-4" aria-hidden="true">
      <Skeleton className="h-7 w-48" />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    </div>
  )
}

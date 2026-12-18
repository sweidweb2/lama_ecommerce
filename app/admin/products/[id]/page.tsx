import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { EditProductDialog, type AdminProduct } from '@/components/admin/product/edit_form'
import { DeleteProductDialog } from '@/components/admin/product/delete_dialog'
import { VariantsTable, type ProductVariant } from '@/components/admin/product/VariantsTable'
import { CreateVariantForm } from '@/components/admin/product/CreateVariantForm'
import { ProductEditionsManager } from '@/components/admin/product/ProductEditionsManager'
import { AddImageForm } from '@/components/admin/product/AddImageForm'
import { ChangePrimaryImageDialog } from '@/components/admin/product/ChangePrimaryImageDialog'
import { ProductImageGallery } from '@/components/admin/product/ProductImageGallery'
import { Breadcrumbs } from "@/components/common/Breadcrumbs"
import { ProductViewsTable } from '@/components/admin/product/ProductViewsTable'
import { StatCard } from '@/components/admin/stat-card'
import { formatPrice } from '@/lib/utils'
import { mainEditionLabel } from '@/lib/products/main-edition'
import { decryptOrderId } from '@/lib/utils/encryption'
import { Eye, ShoppingCart, ShoppingBag } from 'lucide-react'
import { getAdminProductByIdService } from '@/services/product.service'
import { getBrandsService } from '@/services/brand.service'
import { getAdminCategoriesService } from '@/services/category.service'
import { getProductVariantsByProductIdService } from '@/services/product_variant.service'
import { getProductEditionsService } from '@/services/product_edition.service'
import { getProductStatsService } from '@/services/product_view.service'
import { notFound } from 'next/navigation'
import type { ProductWithRelations } from '@/types/product'

interface ProductDetailsPageProps {
  params: Promise<{
    id: string
  }>
}

// Convert ProductWithRelations to AdminProduct format
function toAdminProduct(product: ProductWithRelations): AdminProduct {
  return {
    id: product.id,
    name: product.name,
    description: product.description,
    slug: product.slug,
    brand_id: product.brand_id,
    category_id: product.category_id,
    sku: product.sku,
    price: product.price,
    is_featured: product.is_featured,
    is_trending: product.is_trending,
    is_active: product.is_active,
    image: product.images?.[0]?.url_image,
  }
}

export default async function ProductDetailsPage({ params }: ProductDetailsPageProps) {
  const { id: encryptedId } = await params

  // Decrypt the product ID
  let productId: string
  try {
    productId = decryptOrderId(encryptedId)
  } catch (error) {
    console.error('Failed to decrypt product ID:', error)
    notFound()
  }

  // Load product + supporting data (brands & categories) from the database.
  const [product, brands, categories, productStats] = await Promise.all([
    getAdminProductByIdService(productId),
    getBrandsService(),
    getAdminCategoriesService(),
    getProductStatsService(productId),
  ])

  if (!product) {
    notFound()
  }

  const adminProduct = toAdminProduct(product)
  const productImages = product.images || []
  const category = product.category
  const brand = product.brand

  // Fetch real variants and editions for this product
  const [realVariants, editions] = await Promise.all([
    getProductVariantsByProductIdService(product.id),
    getProductEditionsService(product.id),
  ])

  const mainName = mainEditionLabel(product.main_edition_label)

  const variantCountByEdition: Record<string, number> = {}
  let variantsWithoutEdition = 0
  for (const variant of realVariants) {
    if (variant.edition_id) {
      variantCountByEdition[variant.edition_id] =
        (variantCountByEdition[variant.edition_id] ?? 0) + 1
    } else {
      variantsWithoutEdition += 1
    }
  }

  // Convert ProductVariant from types to the format expected by VariantsTable
  const variants: ProductVariant[] = realVariants.map((variant) => ({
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

  // Get real product stats (defaults to 0 if no stats exist)
  const stats = productStats || {
    product_id: productId,
    views_count: 0,
    add_to_cart_count: 0,
    purchase_count: 0,
  }

  return (
    <div>
      {/* Breadcrumbs */}
      <Breadcrumbs
        className="pb-2"
        items={[
          { label: "Admin", href: "/admin" },
          { label: "Products", href: "/admin/products" },
          { label: product.name },
        ]}
      />

      <div className="container mx-auto px-4 py-6 space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold">Product Details</h1>
            <p className="text-muted-foreground text-sm sm:text-base mt-1">
              View and manage product information
            </p>
          </div>
          <div className="flex gap-2">
            <EditProductDialog
              product={adminProduct}
              showText
              brands={brands}
              categories={categories}
              mainEditionName={editions.length > 0 ? mainName : undefined}
            />
            <DeleteProductDialog product={adminProduct} showText />
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left Column - Main Info */}
          <div className="lg:col-span-2 space-y-6">
            {/* Statistics */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <StatCard
                title="Product Views"
                value={stats.views_count.toLocaleString()}
                description="Total views"
                icon={Eye}
              />
              <StatCard
                title="Purchases"
                value={stats.purchase_count.toLocaleString()}
                description="Total purchases"
                icon={ShoppingCart}
              />
              <StatCard
                title="Added to Cart"
                value={stats.add_to_cart_count.toLocaleString()}
                description="Total cart additions"
                icon={ShoppingBag}
              />
            </div>

            {/* Basic Information */}
            <Card>
              <CardHeader>
                <CardTitle>Basic Information</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="grid gap-4 lg:grid-cols-2">
                  {/* Left column */}
                  <div className="space-y-4">
                    <div>
                      <label className="text-sm font-medium text-muted-foreground">
                        Product Name
                      </label>
                      <p className="text-lg font-semibold mt-1 truncate">{product.name}</p>
                    </div>
                    <div>
                      <label className="text-sm font-medium text-muted-foreground">SKU</label>
                      <p className="text-sm font-medium mt-1 truncate">{product.sku || '—'}</p>
                    </div>
                    <div>
                      <label className="text-sm font-medium text-muted-foreground">
                        {editions.length > 0 ? `Price (${mainName})` : 'Price'}
                      </label>
                      <p className="text-2xl font-bold text-primary mt-1">
                        {formatPrice(product.price)}
                      </p>
                      {editions.length > 0 && (
                        <p className="text-xs text-muted-foreground mt-1">
                          Price of the {mainName} choice. Editions without their own
                          price use it too.
                        </p>
                      )}
                    </div>
                    
                  </div>

                  {/* Right column */}
                  <div className="space-y-4">
                    <div>
                      <label className="text-sm font-medium text-muted-foreground">
                        Description
                      </label>
                      <p className="text-sm mt-1 text-foreground line-clamp-3">
                        {product.description || 'No description available'}
                      </p>
                    </div>
                    <div>
                      <label className="text-sm font-medium text-muted-foreground">Slug</label>
                      <p className="text-sm font-medium mt-1 truncate">{product.slug}</p>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Editions (e.g. Original / Copy A) */}
            <Card>
              <CardHeader>
                <CardTitle>Editions</CardTitle>
              </CardHeader>
              <CardContent>
                <ProductEditionsManager
                  productId={product.id}
                  productPrice={product.price}
                  mainLabel={product.main_edition_label ?? null}
                  editions={editions}
                  variantCountByEdition={variantCountByEdition}
                  variantsWithoutEdition={variantsWithoutEdition}
                />
              </CardContent>
            </Card>

            {/* Create Customized Product */}
            <Card>
              <CardHeader>
                <CardTitle>Create Customized Product</CardTitle>
              </CardHeader>
              <CardContent>
                <CreateVariantForm
                  productId={product.id}
                  productPrice={product.price}
                  mainLabel={mainName}
                  editions={editions}
                />
              </CardContent>
            </Card>

            {/* Customized Products (Variants) */}
            <Card>
              <CardHeader>
                <CardTitle>Product Variants</CardTitle>
              </CardHeader>
              <CardContent>
                <VariantsTable
                  variants={variants}
                  productPrice={product.price}
                  mainLabel={mainName}
                  editions={editions}
                />
              </CardContent>
            </Card>

            {/* Product Views */}
            <ProductViewsTable productId={product.id} />
          </div>

          {/* Right Column - Metadata */}
          <div className="space-y-6">
            {/* Product Image */}
            <Card>
              <CardHeader>
                <CardTitle>Product Image</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <ProductImageGallery
                  productId={product.id}
                  productName={product.name}
                  images={productImages}
                  variants={variants.map((v) => ({
                    id: v.id,
                    color: v.color,
                    size: v.size,
                  }))}
                />
                <AddImageForm productId={product.id} />
                <ChangePrimaryImageDialog productId={product.id} images={productImages} />
              </CardContent>
            </Card>

            {/* Status & Flags */}
            <Card>
              <CardHeader>
                <CardTitle>Status & Flags</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <label className="text-sm font-medium text-muted-foreground mb-2 block">
                    Status
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {product.is_active ? (
                      <Badge variant="default">Active</Badge>
                    ) : (
                      <Badge variant="secondary">Inactive</Badge>
                    )}
                    {product.is_featured && <Badge variant="outline">Featured</Badge>}
                    {product.is_trending && <Badge variant="outline">Trending</Badge>}
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Category & Brand */}
            <Card>
              <CardHeader>
                <CardTitle>Category & Brand</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <label className="text-sm font-medium text-muted-foreground">Category</label>
                  <p className="text-sm font-medium mt-1 truncate">
                    {category?.name || 'Uncategorized'}
                  </p>
                </div>
                <div>
                  <label className="text-sm font-medium text-muted-foreground">Brand</label>
                  <p className="text-sm font-medium mt-1 truncate">
                    {brand?.name || 'No brand'}
                  </p>
                </div>
              </CardContent>
            </Card>

            {/* Additional Info */}
            <Card>
              <CardHeader>
                <CardTitle>Additional Information</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <label className="text-sm font-medium text-muted-foreground">Product ID</label>
                  <p className="text-sm font-mono mt-1 truncate break-all">{product.id}</p>
                </div>
                <div>
                  <label className="text-sm font-medium text-muted-foreground">Created At</label>
                  <p className="text-sm mt-1">
                    {new Date(product.created_at).toLocaleDateString()}
                  </p>
                </div>
                <div>
                  <label className="text-sm font-medium text-muted-foreground">Updated At</label>
                  <p className="text-sm mt-1">
                    {new Date(product.updated_at).toLocaleDateString()}
                  </p>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  )
}

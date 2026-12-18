import Link from "@/components/ui/link"
import { ChevronRight } from "lucide-react"
import { cn } from "@/lib/utils"

export type BreadcrumbItem = {
  label: string
  href?: string
  /** Extra classes for this item's label (e.g. `font-mono text-xs` for ids). */
  className?: string
}

interface BreadcrumbsProps {
  items: BreadcrumbItem[]
  className?: string
}

/**
 * Shared breadcrumb trail for storefront and admin pages.
 * The last item (or any item without `href`) renders as the current page.
 * Layout (container, padding, background) belongs to the caller.
 */
export function Breadcrumbs({ items, className }: BreadcrumbsProps) {
  if (items.length === 0) return null

  return (
    <nav
      aria-label="Breadcrumb"
      className={cn(
        "flex items-center gap-2 text-[10px] font-bold text-muted-foreground uppercase tracking-widest overflow-hidden",
        className,
      )}
    >
      {items.map((item, index) => {
        const isLast = index === items.length - 1
        return (
          <div key={`${item.label}-${index}`} className="flex items-center gap-2 min-w-0">
            {index > 0 && <ChevronRight className="h-3 w-3 shrink-0" />}
            {isLast || !item.href ? (
              <span
                aria-current={isLast ? "page" : undefined}
                className={cn("text-foreground truncate opacity-50", item.className)}
              >
                {item.label}
              </span>
            ) : (
              <Link href={item.href} className="hover:text-primary transition-colors shrink-0">
                {item.label}
              </Link>
            )}
          </div>
        )
      })}
    </nav>
  )
}

/** Shared trail for admin pages under the Products sidebar group. */
export function ProductsSectionBreadcrumbs({ current }: { current: string }) {
  return (
    <Breadcrumbs
      items={[
        { label: "Admin", href: "/admin" },
        { label: "Products", href: "/admin/products" },
        { label: current },
      ]}
    />
  )
}

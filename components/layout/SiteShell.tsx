import { Navbar } from "@/components/common/Navbar"
import { Footer } from "@/components/common/Footer"

/**
 * Storefront chrome (skip link, Navbar, main, Footer).
 * Rendered by the `(site)` route group layout on the server, so admin
 * routes never receive it and no client-side pathname check is needed.
 */
export function SiteShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-background focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:shadow-md focus:outline-none focus:ring-2 focus:ring-ring"
      >
        Skip to main content
      </a>
      <Navbar />
      <main id="main-content" className="flex flex-1 flex-col" tabIndex={-1}>
        {children}
      </main>
      <Footer />
    </div>
  )
}

import { NotFoundContent } from "@/components/feedback/NotFoundContent";
import { SiteShell } from "@/components/layout/SiteShell";

// Unmatched URLs and notFound() from storefront pages render here, outside
// the (site) layout, so the storefront chrome is added explicitly.
export default function NotFound() {
  return (
    <SiteShell>
      <NotFoundContent />
    </SiteShell>
  );
}

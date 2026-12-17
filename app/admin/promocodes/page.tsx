import { getPromoCodesAction } from "@/actions/promo"
import { PromoCodesPageClient } from "@/components/admin/promo/PromoCodesPageClient"
import type { AdminPromoCode } from "@/components/admin/promo/create_form"

export default async function PromoCodesPage() {
  // Load on the server so the table shows with the page, not after it.
  let initialPromoCodes: AdminPromoCode[] | null = null
  try {
    initialPromoCodes = await getPromoCodesAction()
  } catch (error) {
    console.error("Error loading promo codes:", error)
  }

  return <PromoCodesPageClient initialPromoCodes={initialPromoCodes} />
}

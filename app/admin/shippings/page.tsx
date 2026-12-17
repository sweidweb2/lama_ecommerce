import { getShippingZonesAction } from "@/actions/shipping"
import { ShippingsPageClient } from "@/components/admin/shipping/ShippingsPageClient"
import type { AdminShippingZone } from "@/components/admin/shipping/create_form"

export default async function ShippingsPage() {
  // Load on the server so the table shows with the page, not after it.
  let initialZones: AdminShippingZone[] | null = null
  try {
    initialZones = await getShippingZonesAction()
  } catch (error) {
    console.error("Error loading shipping zones:", error)
  }

  return <ShippingsPageClient initialZones={initialZones} />
}

import { getLeadsPageAction } from "@/actions/lead"
import { LeadsPageClient } from "@/components/admin/lead/LeadsPageClient"
import { LEADS_PER_PAGE } from "@/lib/admin/leads-list-params"
import type { AdminLead } from "@/components/admin/lead/create_form"

export default async function LeadsPage() {
  // Load page 1 on the server so the table shows with the page, not after it.
  let initialPage: { items: AdminLead[]; total: number } | null = null
  try {
    initialPage = await getLeadsPageAction({ page: 1, pageSize: LEADS_PER_PAGE })
  } catch (error) {
    console.error("Error loading leads:", error)
  }

  return <LeadsPageClient initialPage={initialPage} />
}

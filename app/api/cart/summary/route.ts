import { NextResponse } from "next/server";
import { resolveStorefrontSession } from "@/lib/auth/session-context";
import { getCartSummaryForSession } from "@/services/cart.service";

/**
 * GET /api/cart/summary
 * Item count + total for the floating cart button. An API route (not a
 * Server Action) so it never queues behind or interrupts page navigation.
 */
export async function GET() {
  try {
    const session = await resolveStorefrontSession();
    if (!session) {
      return NextResponse.json({ itemCount: 0, total: 0 });
    }

    const summary = await getCartSummaryForSession(session);
    return NextResponse.json(summary, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("Error in GET /api/cart/summary:", error);
    return NextResponse.json({ itemCount: 0, total: 0 });
  }
}

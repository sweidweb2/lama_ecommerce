import { cache } from "react";
import { headers } from "next/headers";
import { canAccessAdmin } from "@/lib/auth/permissions";
import {
  SESSION_PROFILE_HEADER,
  verifySessionProfile,
  type SessionProfile,
} from "@/lib/auth/session-profile-header";
import { createSupabaseServerComponentClient } from "@/lib/supabase/server";
import { getCurrentUserProfile } from "@/services/profile.service";
import type { RoleValue } from "@/lib/constants/roles";
import type { Profile } from "@/types/user";

/** The fields admin callers rely on. */
export type AdminSession = Pick<Profile, "id" | "user_id" | "role" | "is_active">;

function isActiveAdmin(profile: {
  role: RoleValue | string | null | undefined;
  is_active: boolean | null | undefined;
}): boolean {
  return canAccessAdmin(profile.role as RoleValue) && profile.is_active === true;
}

/**
 * Profile forwarded by middleware in a signed header (admin routes only).
 * Verified against the user id in the caller's JWT. Returns null when the
 * header is missing or invalid, so callers fall back to a database lookup.
 */
async function getForwardedProfile(): Promise<SessionProfile | null> {
  try {
    const value = (await headers()).get(SESSION_PROFILE_HEADER);
    if (!value) return null;

    const supabase = await createSupabaseServerComponentClient();
    const { data } = await supabase.auth.getClaims();
    const userId = data?.claims?.sub;
    if (!userId) return null;

    return await verifySessionProfile(value, userId);
  } catch {
    // Outside a request scope (e.g. tests) or no session.
    return null;
  }
}

/**
 * Ensure the current user is an authenticated, active admin.
 * Throws "Unauthorized" if not — same pattern as admin product actions.
 * Cached per request so action + service double-gates share one check.
 *
 * On admin routes middleware has already loaded role + is_active; reuse that
 * signed result instead of querying Auth and profiles again.
 */
export const requireAdmin = cache(async (): Promise<AdminSession> => {
  const forwarded = await getForwardedProfile();
  if (forwarded) {
    if (!isActiveAdmin(forwarded)) throw new Error("Unauthorized");
    return forwarded as AdminSession;
  }

  const profile = await getCurrentUserProfile();
  if (!profile || !isActiveAdmin(profile)) {
    throw new Error("Unauthorized");
  }
  return profile;
});

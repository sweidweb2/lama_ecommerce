import { cache } from "react";
import type { Profile, ProfileRole } from "@/types/user";
import {
  getProfileByUserId,
  getProfileByUserIdAdmin,
  getAllProfilesForAdmin,
  getProfileByIdAdmin,
  listProfilesForAdmin,
  listActiveProfilesExcludingUserIds,
  updateProfileById,
  createUserAndProfile,
  updateAuthUserPassword,
  setAuthUserBlocked,
  type AdminProfileRow,
  type ListProfilesForAdminParams,
  type ListProfilesForAdminResult,
} from "@/repositories/profile.repository";
import type { DataResult, Result } from "@/lib/types/result";
import { getUserIdsWithActiveCarts } from "@/repositories/cart.repository";
import { getCurrentAuthUserFromComponent } from "@/repositories/auth.repository";
import { requireAdmin } from "@/lib/auth/require-admin";
import {
  ADMIN_CANNOT_SHOP_MESSAGE,
  INACTIVE_ACCOUNT_MESSAGE,
  canAccessAdmin,
} from "@/lib/auth/permissions";

export type { ListProfilesForAdminParams, ListProfilesForAdminResult };

/**
 * Get the current authenticated user's profile (including `role`).
 *
 * - Uses the auth repository to get the current user (Server Component context).
 * - If no user is authenticated, returns `null`.
 * - Otherwise loads the profile for `user.id` from the profile repository.
 * - Cached per request so repeated admin gates share one auth+profile load.
 */
export const getCurrentUserProfile = cache(
  async (): Promise<Profile | null> => {
    try {
      const user = await getCurrentAuthUserFromComponent();
      if (!user) return null;

      const profile = await getProfileByUserId(user.id);
      if (!profile) return null;

      const role = profile.role as ProfileRole;
      return { ...profile, role };
    } catch (error) {
      const isDynamicRenderingError =
        error instanceof Error &&
        (error.message.includes("Dynamic server usage") ||
          error.message.includes("couldn't be rendered statically") ||
          error.message.includes("used `cookies`") ||
          (error as any).digest === "DYNAMIC_SERVER_USAGE");

      if (isDynamicRenderingError) return null;
      console.error("Unexpected error in getCurrentUserProfile:", error);
      return null;
    }
  },
);

/**
 * If this auth user id is an admin, return the storefront shop-block message.
 * Also blocks inactive customer accounts from commerce.
 */
export async function getAdminShopBlockForUserId(
  userId: string,
): Promise<string | null> {
  const profile = await getProfileByUserIdAdmin(userId);
  if (!profile) return null;
  if (canAccessAdmin(profile.role)) {
    return ADMIN_CANNOT_SHOP_MESSAGE;
  }
  if (profile.is_active !== true) {
    return INACTIVE_ACCOUNT_MESSAGE;
  }
  return null;
}

/**
 * Get all profiles with email for admin. Returns empty if caller is not admin.
 * Prefer listProfilesForAdminService for paged UI lists.
 */
export async function getProfilesForAdmin(): Promise<AdminProfileRow[]> {
  try {
    await requireAdmin();
  } catch {
    return [];
  }
  return getAllProfilesForAdmin();
}

/** Max results for admin user look-ups (searchable dropdowns). */
const ADMIN_USER_SEARCH_LIMIT = 20;

/**
 * Users matching a search (name or email), as dropdown options keyed by
 * auth user id. Backs searchable admin dropdowns.
 */
export async function searchAdminUserOptionsService(
  query: string,
): Promise<Array<{ id: string; name: string }>> {
  const { items } = await listProfilesForAdminService({
    page: 1,
    pageSize: ADMIN_USER_SEARCH_LIMIT,
    query: query.trim() || undefined,
  });
  return items
    .filter((row) => Boolean(row.user_id))
    .map((row) => ({
      id: row.user_id as string,
      name: row.full_name ?? row.email ?? "Unknown",
    }));
}

/**
 * Paginated profiles with email for admin users table.
 */
export async function listProfilesForAdminService(
  params: ListProfilesForAdminParams,
): Promise<ListProfilesForAdminResult> {
  try {
    await requireAdmin();
  } catch {
    return { items: [], total: 0 };
  }
  return listProfilesForAdmin(params);
}

/**
 * Get users (profiles) without active carts for admin.
 * Returns empty if caller is not admin.
 */
export async function getUsersWithoutActiveCarts(): Promise<AdminProfileRow[]> {
  try {
    await requireAdmin();
  } catch {
    return [];
  }

  const userIdsWithActiveCarts = await getUserIdsWithActiveCarts();
  return listActiveProfilesExcludingUserIds(userIdsWithActiveCarts);
}

/**
 * Update the current user's own profile (`full_name` only).
 * Returns null if unauthenticated or update fails.
 */
export async function updateOwnProfile(
  fullName: string,
): Promise<Profile | null> {
  const profile = await getCurrentUserProfile();
  if (!profile) return null;
  return updateProfileById(profile.id, { full_name: fullName });
}

/** Shown when the profile saved but Supabase Auth could not be updated to match. */
export const AUTH_SYNC_WARNING =
  "Saved, but sign-in access could not be updated. Toggle the status again to retry.";

export type UpdateProfileAdminResult = {
  profile: Profile;
  /** Set when is_active saved but the Auth ban could not be synced. */
  warning?: string;
};

/**
 * Update a profile (full_name, role, is_active/status) as admin. Returns null
 * if the caller is not admin or the update failed.
 *
 * When is_active changes, Supabase Auth is kept in sync: inactive accounts are
 * banned (no sign-in or token refresh), reactivated ones are unbanned. If that
 * sync fails the profile change is kept and a warning is returned for the UI.
 */
export async function updateProfileAdmin(
  profileId: string,
  updates: {
    full_name?: string | null;
    role?: ProfileRole;
    is_active?: boolean;
  },
): Promise<UpdateProfileAdminResult | null> {
  try {
    await requireAdmin();
  } catch {
    return null;
  }
  const profile = await updateProfileById(profileId, updates);
  if (!profile) return null;

  if (updates.is_active !== undefined && profile.user_id) {
    const sync = await setAuthUserBlocked(profile.user_id, !updates.is_active);
    if (!sync.ok) {
      console.error(
        `Profile ${profileId} is_active=${updates.is_active} saved, but auth ban sync failed: ${sync.error}`,
      );
      return { profile, warning: AUTH_SYNC_WARNING };
    }
  }

  return { profile };
}

export type CreateUserAdminResult =
  | (Extract<DataResult<AdminProfileRow>, { ok: true }> & { warning?: string })
  | Extract<DataResult<AdminProfileRow>, { ok: false }>;

/**
 * Create a new user (auth + profile) as admin. Fails if caller is not admin.
 */
export async function createUserAdmin(params: {
  email: string;
  password: string;
  full_name: string;
  role: ProfileRole;
  status: "active" | "inactive";
}): Promise<CreateUserAdminResult> {
  try {
    await requireAdmin();
  } catch {
    return { ok: false, error: "Forbidden" };
  }

  const is_active = params.status === "active";

  const result = await createUserAndProfile({
    email: params.email,
    password: params.password,
    full_name: params.full_name,
    role: params.role,
    is_active,
  });

  if (!result.ok) return { ok: false, error: result.error };

  let warning: string | undefined;
  if (!is_active) {
    const sync = await setAuthUserBlocked(result.user_id, true);
    if (!sync.ok) {
      console.error(
        `User ${result.user_id} created inactive, but auth ban failed: ${sync.error}`,
      );
      warning = AUTH_SYNC_WARNING;
    }
  }

  return {
    ok: true,
    ...(warning ? { warning } : {}),
    data: {
      id: result.profile.id,
      user_id: result.user_id,
      full_name: result.profile.full_name,
      role: result.profile.role,
      created_at: result.profile.created_at,
      is_active: result.profile.is_active,
      email: params.email.trim().toLowerCase(),
    },
  };
}

export type ResetUserPasswordAdminResult = Result;

/**
 * Set a user's auth password as admin. Fails if caller is not admin.
 * Resolves auth user id from profile id (never trusts client-supplied auth id).
 */
export async function resetUserPasswordAdmin(
  profileId: string,
  password: string,
): Promise<ResetUserPasswordAdminResult> {
  try {
    await requireAdmin();
  } catch {
    return { ok: false, error: "Forbidden" };
  }

  const target = await getProfileByIdAdmin(profileId);
  if (!target?.user_id) {
    return { ok: false, error: "User not found" };
  }

  return updateAuthUserPassword(target.user_id, password);
}

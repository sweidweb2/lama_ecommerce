/**
 * Client-side sign-out. Kept apart from auth.service.ts so components shown
 * on every page (navbar, idle watcher, admin header) don't bundle the auth
 * form schemas (Zod) with it.
 */

import { signOut as repoSignOut } from "@/repositories/auth.client.repository";

/**
 * Sign out the current user. Call from a client component.
 */
export async function logoutService(): Promise<{
  success: boolean;
  error?: string;
}> {
  try {
    const { error } = await repoSignOut();
    if (error) return { success: false, error: error.message };
    return { success: true };
  } catch (error) {
    return {
      success: false,
      error:
        error instanceof Error ? error.message : "An unexpected error occurred",
    };
  }
}

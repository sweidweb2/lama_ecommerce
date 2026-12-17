import {
  createSupabaseServerComponentClient,
  createSupabaseServerActionClient,
} from "@/lib/supabase/server";
import { cache } from "react";
import type { User } from "@supabase/supabase-js";

/**
 * Get the current authenticated user from a Server Component context.
 * Uses the server component client (read-only cookies).
 * Cached per request: pages, layouts and services that each ask for the
 * user share one Auth call instead of making one each.
 */
export const getCurrentAuthUserFromComponent = cache(async function getCurrentAuthUserFromComponent(): Promise<User | null> {
  try {
    const client = await createSupabaseServerComponentClient();
    const {
      data: { user },
      error,
    } = await client.auth.getUser();
    if (error || !user) return null;
    return user;
  } catch {
    return null;
  }
});

/**
 * Current signed-in user's id from the verified session token (Server
 * Component context). Uses getClaims, which checks the token signature
 * locally when the project uses asymmetric signing keys (no Auth round trip;
 * it falls back to an Auth check otherwise), the same check middleware uses.
 * Use when only the id is needed; use getCurrentAuthUserFromComponent for
 * the full user (email, metadata).
 */
export const getCurrentAuthUserIdFromComponent = cache(
  async function getCurrentAuthUserIdFromComponent(): Promise<{ id: string } | null> {
    try {
      const client = await createSupabaseServerComponentClient();
      const { data, error } = await client.auth.getClaims();
      const userId = data?.claims?.sub;
      if (error || typeof userId !== "string" || !userId) return null;
      return { id: userId };
    } catch {
      return null;
    }
  },
);

/**
 * Get the current authenticated user from a Server Action / Route Handler context.
 * Uses the server action client (read-write cookies) so session can be refreshed.
 */
export async function getCurrentAuthUserFromAction(): Promise<User | null> {
  try {
    const client = await createSupabaseServerActionClient();
    const {
      data: { user },
      error,
    } = await client.auth.getUser();
    if (error || !user) return null;
    return user;
  } catch {
    return null;
  }
}

// Note: client-side auth helpers (signIn, signUp, signOut) live in
// `auth.client.repository.ts` to keep this file server-only.

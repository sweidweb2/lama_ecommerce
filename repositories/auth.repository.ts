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

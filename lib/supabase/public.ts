import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/types/supabase";

/**
 * Cookie-less Supabase client with the anon key (public RLS only).
 *
 * Use only for public storefront data that is the same for every visitor
 * (categories, price bounds, filter facets). Because it does not read the
 * request's cookies, its results can be cached across requests.
 */
export function createSupabasePublicClient() {
  return createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    },
  );
}

/**
 * Supabase's API (PostgREST) returns at most this many rows per request by
 * default ("max rows" in the API settings). Page through anything larger.
 */
export const POSTGREST_MAX_ROWS = 1000;

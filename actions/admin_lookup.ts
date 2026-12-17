"use server";

import { searchAdminProductOptionsService } from "@/services/product.service";
import { searchAdminUserOptionsService } from "@/services/profile.service";

export type AdminLookupOption = { id: string; name: string };

/** Longest search text accepted from the dropdown. */
const MAX_QUERY_LENGTH = 100;

function normalizeQuery(query: unknown): string {
  return typeof query === "string" ? query.trim().slice(0, MAX_QUERY_LENGTH) : "";
}

/**
 * Searchable admin dropdown: products by name (admin only, max 20).
 */
export async function searchAdminProductOptionsAction(
  query: string,
): Promise<AdminLookupOption[]> {
  return searchAdminProductOptionsService(normalizeQuery(query));
}

/**
 * Searchable admin dropdown: users by name or email (admin only, max 20).
 * Option id is the auth user id.
 */
export async function searchAdminUserOptionsAction(
  query: string,
): Promise<AdminLookupOption[]> {
  return searchAdminUserOptionsService(normalizeQuery(query));
}

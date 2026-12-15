-- Admin portal security pass
--
-- 1) get_user_role(): an inactive account no longer counts as 'admin'.
--    Every admin RLS policy and admin RPC goes through this function, so a
--    deactivated admin with a still-valid JWT can no longer use admin rights
--    by calling the Supabase API directly (the app middleware already blocks
--    them; this closes the direct-API path).
-- 2) Revoke EXECUTE from anon/authenticated on internal/admin functions that
--    only had PUBLIC revoked. Supabase grants EXECUTE to anon/authenticated
--    directly by default, so REVOKE ... FROM PUBLIC alone left them callable.

---------------------------------------------------
-- 1) get_user_role respects is_active
---------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_user_role()
RETURNS profile_role
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  user_role profile_role;
BEGIN
  SELECT role INTO user_role
  FROM public.profiles
  WHERE user_id = auth.uid()
    AND is_active = true
  LIMIT 1;

  RETURN coalesce(user_role, 'user'::profile_role);
END;
$$;

---------------------------------------------------
-- 2) Lock down internal / admin-only functions
---------------------------------------------------
-- Admin analytics (called by the server with the service role only)
REVOKE ALL ON FUNCTION public.admin_order_status_counts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_order_status_counts() TO service_role;

REVOKE ALL ON FUNCTION public.admin_payment_status_counts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_payment_status_counts() TO service_role;

REVOKE ALL ON FUNCTION public.admin_users_by_month(timestamptz, timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_users_by_month(timestamptz, timestamptz) TO service_role;

-- Cron job (runs as postgres)
REVOKE ALL ON FUNCTION public.expire_promo_codes() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_promo_codes() TO postgres, service_role;

-- Internal price refresh helper (called from triggers, which run as the
-- function owner, not the API role)
REVOKE ALL ON FUNCTION public.refresh_product_effective_prices(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.refresh_product_effective_prices(uuid) TO service_role;

-- Trigger-only functions: never meant to be called through the API
REVOKE ALL ON FUNCTION public.customised_products_refresh_effective_prices() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.products_refresh_effective_prices_on_price_update() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.products_set_effective_prices_on_insert() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.restock_order_inventory() FROM PUBLIC, anon, authenticated;

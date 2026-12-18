-- Aggregates computed in SQL instead of paging rows into the app server.
--
-- 1. admin_review_stats(): review counts by status + average approved rating
--    in one query (replaced 4 count queries + a loop reading every approved
--    rating in 1000-row pages to average them in JS).
-- 2. storefront_variant_facets(): distinct color / size values for the
--    storefront filters (replaced paging through every variant row).

-- -----------------------------------------------------------------------------
-- 1. Admin review stats (service_role only; the service calls requireAdmin()).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_review_stats()
RETURNS TABLE (
  total bigint,
  pending bigint,
  approved bigint,
  rejected bigint,
  avg_approved_rating numeric
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    count(*)::bigint AS total,
    count(*) FILTER (WHERE review_status = 'pending')::bigint AS pending,
    count(*) FILTER (WHERE review_status = 'approved')::bigint AS approved,
    count(*) FILTER (WHERE review_status = 'rejected')::bigint AS rejected,
    avg(rating) FILTER (WHERE review_status = 'approved') AS avg_approved_rating
  FROM public.reviews;
$$;

REVOKE ALL ON FUNCTION public.admin_review_stats() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.admin_review_stats() FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_review_stats() TO service_role;

-- -----------------------------------------------------------------------------
-- 2. Storefront variant facets.
--    SECURITY INVOKER: the caller's RLS applies, so anon sees exactly the
--    variants it could read before ("Public can read product variants":
--    variants of active products). Values are trimmed and de-duplicated
--    case-insensitively, keeping the spelling of the lowest variant id, as
--    the previous JS did. One jsonb row, so the API row cap never applies.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.storefront_variant_facets()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH colors AS (
    SELECT DISTINCT ON (upper(btrim(color))) btrim(color) AS value
    FROM public.customised_products
    WHERE color IS NOT NULL AND btrim(color) <> ''
    ORDER BY upper(btrim(color)), id
  ),
  sizes AS (
    SELECT DISTINCT ON (upper(btrim(size))) btrim(size) AS value
    FROM public.customised_products
    WHERE size IS NOT NULL AND btrim(size) <> ''
    ORDER BY upper(btrim(size)), id
  )
  SELECT jsonb_build_object(
    'colors', COALESCE((SELECT jsonb_agg(value) FROM colors), '[]'::jsonb),
    'sizes',  COALESCE((SELECT jsonb_agg(value) FROM sizes),  '[]'::jsonb)
  );
$$;

REVOKE ALL ON FUNCTION public.storefront_variant_facets() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.storefront_variant_facets() TO anon, authenticated, service_role;

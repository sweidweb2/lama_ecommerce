-- Admin portal performance pass
--
-- 1) RLS: wrap auth.uid(), auth.role() and get_user_role() in (select ...)
--    so Postgres evaluates them once per query (initPlan) instead of once per
--    row. Same logic, same results — Supabase's recommended pattern.
-- 2) Trigram indexes for admin "contains" searches (ilike '%q%').
-- 3) created_at indexes for admin list sorting that had no supporting index.

---------------------------------------------------
-- 1) RLS initPlan rewrite (public schema policies)
---------------------------------------------------
CREATE OR REPLACE FUNCTION pg_temp.wrap_auth_calls(expr text)
RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
  out_expr text := expr;
BEGIN
  IF out_expr IS NULL THEN
    RETURN NULL;
  END IF;

  -- Protect calls that are already wrapped, so this is idempotent.
  out_expr := regexp_replace(out_expr, '\(\s*SELECT\s+auth\.uid\(\)\s+AS\s+uid\s*\)', '@@UID@@', 'gi');
  out_expr := regexp_replace(out_expr, '\(\s*SELECT\s+auth\.uid\(\)\s*\)', '@@UID@@', 'gi');
  out_expr := regexp_replace(out_expr, '\(\s*SELECT\s+auth\.role\(\)\s+AS\s+role\s*\)', '@@ROLE@@', 'gi');
  out_expr := regexp_replace(out_expr, '\(\s*SELECT\s+auth\.role\(\)\s*\)', '@@ROLE@@', 'gi');
  out_expr := regexp_replace(out_expr, '\(\s*SELECT\s+(public\.)?get_user_role\(\)\s+AS\s+get_user_role\s*\)', '@@GUR@@', 'gi');
  out_expr := regexp_replace(out_expr, '\(\s*SELECT\s+(public\.)?get_user_role\(\)\s*\)', '@@GUR@@', 'gi');

  -- Wrap bare calls.
  out_expr := regexp_replace(out_expr, 'auth\.uid\(\)', '@@UID@@', 'g');
  out_expr := regexp_replace(out_expr, 'auth\.role\(\)', '@@ROLE@@', 'g');
  out_expr := regexp_replace(out_expr, '(public\.)?get_user_role\(\)', '@@GUR@@', 'g');

  out_expr := replace(out_expr, '@@UID@@', '(SELECT auth.uid())');
  out_expr := replace(out_expr, '@@ROLE@@', '(SELECT auth.role())');
  out_expr := replace(out_expr, '@@GUR@@', '(SELECT public.get_user_role())');
  RETURN out_expr;
END;
$$;

DO $$
DECLARE
  pol record;
  new_qual text;
  new_check text;
  stmt text;
BEGIN
  FOR pol IN
    SELECT schemaname, tablename, policyname, qual, with_check
    FROM pg_policies
    WHERE schemaname = 'public'
      AND (
        coalesce(qual, '') ~ '(auth\.uid|auth\.role|get_user_role)\(\)'
        OR coalesce(with_check, '') ~ '(auth\.uid|auth\.role|get_user_role)\(\)'
      )
  LOOP
    new_qual := pg_temp.wrap_auth_calls(pol.qual);
    new_check := pg_temp.wrap_auth_calls(pol.with_check);

    IF new_qual IS NOT DISTINCT FROM pol.qual
       AND new_check IS NOT DISTINCT FROM pol.with_check THEN
      CONTINUE;
    END IF;

    stmt := format('ALTER POLICY %I ON %I.%I', pol.policyname, pol.schemaname, pol.tablename);
    IF new_qual IS NOT NULL THEN
      stmt := stmt || format(' USING (%s)', new_qual);
    END IF;
    IF new_check IS NOT NULL THEN
      stmt := stmt || format(' WITH CHECK (%s)', new_check);
    END IF;
    EXECUTE stmt;
  END LOOP;
END;
$$;

---------------------------------------------------
-- 2) Trigram indexes for admin searches
---------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA extensions;

-- pg_trgm may already be installed in another schema (e.g. public), so look
-- up where its operator class lives instead of hard-coding "extensions".
DO $$
DECLARE
  trgm_schema text;
  idx record;
BEGIN
  SELECT n.nspname INTO trgm_schema
  FROM pg_extension e
  JOIN pg_namespace n ON n.oid = e.extnamespace
  WHERE e.extname = 'pg_trgm';

  FOR idx IN
    SELECT * FROM (VALUES
      -- Products: admin search ORs name / description / sku
      -- (all three need an index for a bitmap OR)
      ('idx_products_name_trgm',        'products',   'name'),
      ('idx_products_sku_trgm',         'products',   'sku'),
      ('idx_products_description_trgm', 'products',   'description'),
      -- Users, leads, contact messages
      ('idx_profiles_full_name_trgm',   'profiles',   'full_name'),
      ('idx_leads_email_trgm',          'leads',      'email'),
      ('idx_contact_us_full_name_trgm', 'contact_us', 'full_name'),
      ('idx_contact_us_email_trgm',     'contact_us', 'email')
    ) AS t(index_name, table_name, column_name)
  LOOP
    EXECUTE format(
      'CREATE INDEX IF NOT EXISTS %I ON public.%I USING gin (%I %I.gin_trgm_ops)',
      idx.index_name, idx.table_name, idx.column_name, trgm_schema
    );
  END LOOP;
END;
$$;

---------------------------------------------------
-- 3) created_at indexes for admin list sorting
---------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_products_created_at
  ON public.products (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reviews_created_at
  ON public.reviews (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_product_questions_created_at
  ON public.product_questions (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_profiles_created_at
  ON public.profiles (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_carts_created_at
  ON public.carts (created_at DESC);

-- Force delete for products and variants (customised_products)
--
-- An admin can permanently delete a product, or a single variant, together with
-- everything that depends on it. The only thing that blocks it is an OPEN order
-- (pending, processing, packed, shipped) containing one of the affected variants.
--
-- Orders:
--   * An order whose lines are ALL affected is deleted entirely (its order_items,
--     payment and shipment rows cascade).
--   * An order that still has other lines keeps them. The removed lines are
--     recorded in order_deleted_items, and the order's amounts are NOT changed.
--
-- 1) order_deleted_items   - record of lines removed from surviving orders
-- 2) admin_force_delete_preview(product_id | variant_id) - what would be lost
-- 3) admin_force_delete(product_id | variant_id, confirm_name, admin_id) - does it,
--    atomically, and returns the storage paths of deleted images for cleanup.
-- Both functions are service_role only (called by the server after requireAdmin).

---------------------------------------------------
-- 1) order_deleted_items
---------------------------------------------------
CREATE TABLE IF NOT EXISTS public.order_deleted_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  -- Ids of what was deleted; no FK on purpose (the rows no longer exist).
  product_id uuid,
  customised_product_id uuid,
  product_name text,
  size text,
  color text,
  material text,
  quantity integer NOT NULL,
  price_snapshot numeric(10,2),
  deleted_at timestamptz NOT NULL DEFAULT now(),
  deleted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS order_deleted_items_order_id_idx
  ON public.order_deleted_items (order_id);

ALTER TABLE public.order_deleted_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can read order deleted items" ON public.order_deleted_items;
CREATE POLICY "Admins can read order deleted items"
  ON public.order_deleted_items
  FOR SELECT
  TO authenticated
  USING ((SELECT public.get_user_role()) = 'admin'::profile_role);

-- Writes happen only inside admin_force_delete (SECURITY DEFINER).
REVOKE ALL ON public.order_deleted_items FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.order_deleted_items TO authenticated;
GRANT ALL ON public.order_deleted_items TO service_role;

---------------------------------------------------
-- Shared: resolve the target and its variant ids
---------------------------------------------------
-- Returns the product id and the affected variant ids for exactly one of
-- p_product_id / p_variant_id. Raises when neither/both are given or not found.
CREATE OR REPLACE FUNCTION public.force_delete_resolve_target(
  p_product_id uuid,
  p_variant_id uuid,
  OUT product_id uuid,
  OUT variant_ids uuid[]
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF (p_product_id IS NULL) = (p_variant_id IS NULL) THEN
    RAISE EXCEPTION 'FORCE_DELETE_BAD_INPUT: pass exactly one of product id or variant id';
  END IF;

  IF p_product_id IS NOT NULL THEN
    PERFORM 1 FROM public.products p WHERE p.id = p_product_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'FORCE_DELETE_NOT_FOUND: product not found';
    END IF;
    product_id := p_product_id;
    SELECT coalesce(array_agg(cp.id), '{}'::uuid[])
      INTO variant_ids
      FROM public.customised_products cp
     WHERE cp.product_id = p_product_id;
  ELSE
    SELECT cp.product_id INTO product_id
      FROM public.customised_products cp
     WHERE cp.id = p_variant_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'FORCE_DELETE_NOT_FOUND: variant not found';
    END IF;
    variant_ids := ARRAY[p_variant_id];
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.force_delete_resolve_target(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.force_delete_resolve_target(uuid, uuid) TO service_role;

---------------------------------------------------
-- 2) Preview
---------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_force_delete_preview(
  p_product_id uuid DEFAULT NULL,
  p_variant_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_product_id uuid;
  v_variant_ids uuid[];
  v_is_product boolean := p_product_id IS NOT NULL;
  v_product public.products;
  v_variant public.customised_products;
  v_blocking jsonb;
  v_orders_total integer;
  v_orders_to_delete integer;
  v_order_lines integer;
  v_total_variants integer;
BEGIN
  SELECT t.product_id, t.variant_ids INTO v_product_id, v_variant_ids
    FROM public.force_delete_resolve_target(p_product_id, p_variant_id) t;

  SELECT * INTO v_product FROM public.products WHERE id = v_product_id;
  IF NOT v_is_product THEN
    SELECT * INTO v_variant FROM public.customised_products WHERE id = p_variant_id;
  END IF;

  -- Open orders block the delete
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', o.id,
           'status', o.status,
           'payment_status', o.payment_status,
           'created_at', o.created_at
         ) ORDER BY o.created_at DESC), '[]'::jsonb)
    INTO v_blocking
    FROM public.orders o
   WHERE o.status IN ('pending', 'processing', 'packed', 'shipped')
     AND EXISTS (
       SELECT 1 FROM public.order_items oi
        WHERE oi.order_id = o.id
          AND oi.customised_product_id = ANY (v_variant_ids)
     );

  -- Closed orders that contain affected lines
  SELECT count(*)::integer,
         count(*) FILTER (WHERE NOT EXISTS (
           SELECT 1 FROM public.order_items other
            WHERE other.order_id = o.id
              AND (other.customised_product_id IS NULL
                   OR other.customised_product_id <> ALL (v_variant_ids))
         ))::integer
    INTO v_orders_total, v_orders_to_delete
    FROM public.orders o
   WHERE o.status NOT IN ('pending', 'processing', 'packed', 'shipped')
     AND EXISTS (
       SELECT 1 FROM public.order_items oi
        WHERE oi.order_id = o.id
          AND oi.customised_product_id = ANY (v_variant_ids)
     );

  SELECT count(*)::integer INTO v_order_lines
    FROM public.order_items oi
   WHERE oi.customised_product_id = ANY (v_variant_ids);

  SELECT count(*)::integer INTO v_total_variants
    FROM public.customised_products cp
   WHERE cp.product_id = v_product_id;

  RETURN jsonb_build_object(
    'kind', CASE WHEN v_is_product THEN 'product' ELSE 'variant' END,
    'product_id', v_product.id,
    'product_name', v_product.name,
    'variant', CASE WHEN v_is_product THEN NULL ELSE jsonb_build_object(
      'id', v_variant.id,
      'size', v_variant.size,
      'color', v_variant.color,
      'material', v_variant.material,
      'sku', v_variant.sku_variant
    ) END,
    'can_delete', jsonb_array_length(v_blocking) = 0,
    'blocking_orders', v_blocking,
    'orders_affected', v_orders_total,
    'orders_to_delete', v_orders_to_delete,
    'orders_to_annotate', v_orders_total - v_orders_to_delete,
    'order_lines', v_order_lines,
    'cart_items', (SELECT count(*)::integer FROM public.cart_items c
                    WHERE c.customised_product_id = ANY (v_variant_ids)),
    'wishlist_items', (SELECT count(*)::integer FROM public.wishlists w
                        WHERE w.customised_product_id = ANY (v_variant_ids)),
    'variants', cardinality(v_variant_ids),
    'is_last_variant', (NOT v_is_product) AND v_total_variants = 1,
    'images', CASE WHEN v_is_product
      THEN (SELECT count(*)::integer FROM public.product_images i WHERE i.product_id = v_product_id)
      ELSE (SELECT count(*)::integer FROM public.product_images i WHERE i.customised_product_id = p_variant_id)
    END,
    'reviews', CASE WHEN v_is_product
      THEN (SELECT count(*)::integer FROM public.reviews r WHERE r.product_id = v_product_id) ELSE 0 END,
    'questions', CASE WHEN v_is_product
      THEN (SELECT count(*)::integer FROM public.product_questions q WHERE q.product_id = v_product_id) ELSE 0 END,
    'answers', CASE WHEN v_is_product
      THEN (SELECT count(*)::integer FROM public.product_answers a
              JOIN public.product_questions q ON q.id = a.product_question_id
             WHERE q.product_id = v_product_id) ELSE 0 END,
    'views', CASE WHEN v_is_product
      THEN (SELECT count(*)::integer FROM public.product_views pv WHERE pv.product_id = v_product_id) ELSE 0 END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_force_delete_preview(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_force_delete_preview(uuid, uuid) TO service_role;

---------------------------------------------------
-- 3) Force delete (atomic)
---------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_force_delete(
  p_product_id uuid DEFAULT NULL,
  p_variant_id uuid DEFAULT NULL,
  p_confirm_name text DEFAULT NULL,
  p_admin_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_product_id uuid;
  v_variant_ids uuid[];
  v_is_product boolean := p_product_id IS NOT NULL;
  v_product public.products;
  v_open_count integer;
  v_affected_orders uuid[];
  v_orders_to_delete uuid[];
  v_annotated integer := 0;
  v_lines_removed integer := 0;
  v_image_urls text[];
  v_next_primary uuid;
BEGIN
  SELECT t.product_id, t.variant_ids INTO v_product_id, v_variant_ids
    FROM public.force_delete_resolve_target(p_product_id, p_variant_id) t;

  -- Lock the product and the affected variants. Checkout references variants
  -- (FK + stock update), so it waits on these locks: an order can't be placed
  -- for them between our check and our delete.
  SELECT * INTO v_product FROM public.products WHERE id = v_product_id FOR UPDATE;
  PERFORM 1 FROM public.customised_products
   WHERE id = ANY (v_variant_ids)
   ORDER BY id
   FOR UPDATE;

  IF p_confirm_name IS NULL
     OR btrim(p_confirm_name) <> btrim(coalesce(v_product.name, '')) THEN
    RAISE EXCEPTION 'FORCE_DELETE_CONFIRM_MISMATCH: confirmation name does not match the product name';
  END IF;

  -- Lock every order that contains an affected line, so its status can't change
  -- under us, then re-check for open orders.
  SELECT coalesce(array_agg(o.id ORDER BY o.id), '{}'::uuid[])
    INTO v_affected_orders
    FROM (
      SELECT o.id FROM public.orders o
       WHERE EXISTS (
         SELECT 1 FROM public.order_items oi
          WHERE oi.order_id = o.id
            AND oi.customised_product_id = ANY (v_variant_ids)
       )
       ORDER BY o.id
       FOR UPDATE
    ) o;

  SELECT count(*)::integer INTO v_open_count
    FROM public.orders o
   WHERE o.id = ANY (v_affected_orders)
     AND o.status IN ('pending', 'processing', 'packed', 'shipped');

  IF v_open_count > 0 THEN
    RAISE EXCEPTION 'FORCE_DELETE_BLOCKED: % open order(s) still contain this item', v_open_count;
  END IF;

  -- Orders where every line is affected -> delete the whole order.
  SELECT coalesce(array_agg(o.id), '{}'::uuid[])
    INTO v_orders_to_delete
    FROM public.orders o
   WHERE o.id = ANY (v_affected_orders)
     AND NOT EXISTS (
       SELECT 1 FROM public.order_items other
        WHERE other.order_id = o.id
          AND (other.customised_product_id IS NULL
               OR other.customised_product_id <> ALL (v_variant_ids))
     );

  -- Surviving orders -> record the removed lines (amounts stay untouched).
  INSERT INTO public.order_deleted_items (
    order_id, product_id, customised_product_id, product_name,
    size, color, material, quantity, price_snapshot, deleted_by
  )
  SELECT oi.order_id,
         v_product_id,
         oi.customised_product_id,
         coalesce(oi.product_name_snapshot, v_product.name),
         coalesce(oi.size_snapshot, cp.size),
         coalesce(oi.color_snapshot, cp.color),
         coalesce(oi.material_snapshot, cp.material),
         oi.quantity,
         oi.price_snapshot,
         p_admin_id
    FROM public.order_items oi
    LEFT JOIN public.customised_products cp ON cp.id = oi.customised_product_id
   WHERE oi.customised_product_id = ANY (v_variant_ids)
     AND oi.order_id = ANY (v_affected_orders)
     AND oi.order_id <> ALL (v_orders_to_delete);
  GET DIAGNOSTICS v_annotated = ROW_COUNT;

  -- Whole orders (order_items, payments, shipments cascade).
  DELETE FROM public.orders WHERE id = ANY (v_orders_to_delete);

  -- Remaining affected lines in surviving orders.
  DELETE FROM public.order_items WHERE customised_product_id = ANY (v_variant_ids);
  GET DIAGNOSTICS v_lines_removed = ROW_COUNT;

  DELETE FROM public.cart_items WHERE customised_product_id = ANY (v_variant_ids);
  DELETE FROM public.wishlists  WHERE customised_product_id = ANY (v_variant_ids);

  IF v_is_product THEN
    SELECT coalesce(array_agg(i.url_image), '{}'::text[]) INTO v_image_urls
      FROM public.product_images i WHERE i.product_id = v_product_id;

    -- product_answers cascade from product_questions.
    DELETE FROM public.product_questions WHERE product_id = v_product_id;
    DELETE FROM public.product_views     WHERE product_id = v_product_id;
    DELETE FROM public.product_stats     WHERE product_id = v_product_id;
    -- product_images, customised_products and reviews cascade.
    DELETE FROM public.products WHERE id = v_product_id;
  ELSE
    SELECT coalesce(array_agg(i.url_image), '{}'::text[]) INTO v_image_urls
      FROM public.product_images i WHERE i.customised_product_id = p_variant_id;

    DELETE FROM public.product_images WHERE customised_product_id = p_variant_id;
    DELETE FROM public.customised_products WHERE id = p_variant_id;

    -- Keep a cover image if the deleted variant owned the primary one.
    IF NOT EXISTS (
      SELECT 1 FROM public.product_images
       WHERE product_id = v_product_id AND is_primary
    ) THEN
      SELECT id INTO v_next_primary
        FROM public.product_images
       WHERE product_id = v_product_id
       ORDER BY created_at ASC, id ASC
       LIMIT 1;
      IF v_next_primary IS NOT NULL THEN
        UPDATE public.product_images SET is_primary = true WHERE id = v_next_primary;
      END IF;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'kind', CASE WHEN v_is_product THEN 'product' ELSE 'variant' END,
    'product_id', v_product_id,
    'orders_deleted', cardinality(v_orders_to_delete),
    'orders_annotated', (
      SELECT count(DISTINCT order_id)::integer FROM public.order_deleted_items
       WHERE order_id = ANY (v_affected_orders)
         AND customised_product_id = ANY (v_variant_ids)
    ),
    'lines_recorded', v_annotated,
    'image_urls', to_jsonb(v_image_urls)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_force_delete(uuid, uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_force_delete(uuid, uuid, text, uuid) TO service_role;

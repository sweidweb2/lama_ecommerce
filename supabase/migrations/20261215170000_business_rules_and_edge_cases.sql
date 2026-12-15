-- Business-rule fixes and edge cases (review of 2026-12-15)
--
--  1) Force delete keeps every order: closed orders keep all their lines and
--     amounts; the deleted variant's lines are only detached (their snapshot of
--     name / options / price stays). A note is still recorded per line.
--  2) Stock on cancel / return:
--       cancel before shipping  -> restock + release promo use
--       cancel after shipping   -> no restock (goods already left), release promo
--       return                  -> restock + release promo use
--  3) admin_update_order:
--       - enforces the status transitions (same rules as the admin UI)
--       - keeps total = subtotal + shipping_fee - discount
--       - a paid order that becomes cancelled/returned is marked refunded
--       - a pending payment follows the order total
--  4) Products in an inactive category are not sellable (storefront, cart,
--     checkout): is_sellable(products) computed column.
--  5) Stock flags as computed columns (a product with no variants counts as
--     out of stock): has_out_of_stock(products), has_low_stock(products).
--  6) Shipping fee is required (0 = free). Existing NULL / missing fees become 0
--     so current behaviour is kept; checkout no longer treats "no fee" as free.
--  7) Reviews need a delivered order containing the product.
--  8) Promo codes: optional per-customer limit (max_uses_per_customer).
--  9) Newsletter lead follows the account's email after an email change.
-- 10) Accounts that were already inactive get the same sign-in ban the app now
--     applies on deactivation.

---------------------------------------------------
-- 4) / 5) Computed product flags
---------------------------------------------------
-- Usable as columns through the API: ?is_sellable=eq.true
CREATE OR REPLACE FUNCTION public.is_sellable(p public.products)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT coalesce(p.is_active, false)
     AND (
       p.category_id IS NULL
       OR EXISTS (
         SELECT 1 FROM public.categories c
          WHERE c.id = p.category_id
            AND c.is_active IS NOT FALSE
       )
     );
$$;

COMMENT ON FUNCTION public.is_sellable(public.products) IS
  'True when the product is active and its category (if any) is active.';

-- Low stock bounds match LOW_STOCK_MIN / LOW_STOCK_MAX in lib/admin/metric-definitions.ts
CREATE OR REPLACE FUNCTION public.has_out_of_stock(p public.products)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT NOT EXISTS (
           SELECT 1 FROM public.customised_products cp WHERE cp.product_id = p.id
         )
      OR EXISTS (
           SELECT 1 FROM public.customised_products cp
            WHERE cp.product_id = p.id AND cp.quantity_stock <= 0
         );
$$;

CREATE OR REPLACE FUNCTION public.has_low_stock(p public.products)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.customised_products cp
     WHERE cp.product_id = p.id
       AND cp.quantity_stock BETWEEN 1 AND 10
  );
$$;

---------------------------------------------------
-- 6) Shipping fee required
---------------------------------------------------
UPDATE public.shipping_fees SET fee = 0 WHERE fee IS NULL;

INSERT INTO public.shipping_fees (zone_id, fee)
SELECT sz.id, 0
  FROM public.shipping_zones sz
 WHERE NOT EXISTS (SELECT 1 FROM public.shipping_fees sf WHERE sf.zone_id = sz.id);

ALTER TABLE public.shipping_fees ALTER COLUMN fee SET DEFAULT 0;
ALTER TABLE public.shipping_fees ALTER COLUMN fee SET NOT NULL;

---------------------------------------------------
-- 8) Per-customer promo limit
---------------------------------------------------
ALTER TABLE public.promo_codes
  ADD COLUMN IF NOT EXISTS max_uses_per_customer integer;

ALTER TABLE public.promo_codes
  DROP CONSTRAINT IF EXISTS promo_codes_max_uses_per_customer_check;
ALTER TABLE public.promo_codes
  ADD CONSTRAINT promo_codes_max_uses_per_customer_check
  CHECK (max_uses_per_customer IS NULL OR max_uses_per_customer >= 1);

COMMENT ON COLUMN public.promo_codes.max_uses_per_customer IS
  'Max orders per customer (by account, or by email for guests). NULL = unlimited.';

---------------------------------------------------
-- 4) / 6) / 8) Checkout
---------------------------------------------------
CREATE OR REPLACE FUNCTION public.process_checkout(
  p_cart_id            uuid,
  p_shipping_zone_id   uuid,
  p_user_id            uuid       DEFAULT NULL,
  p_session_id         text       DEFAULT NULL,
  p_phone              text       DEFAULT NULL,
  p_email              text       DEFAULT NULL,
  p_address_snapshot   jsonb      DEFAULT NULL,
  p_promo_code         text       DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cart           RECORD;
  v_item           RECORD;
  v_promo          RECORD;
  v_subtotal       numeric := 0;
  v_shipping_fee   numeric := NULL;
  v_zone_name      text := NULL;
  v_zone_found     boolean := false;
  v_discount       numeric := 0;
  v_promo_id       uuid := NULL;
  v_total          numeric;
  v_order_id       uuid;
  v_price          numeric;
  v_item_count     integer := 0;
  v_code           text;
  v_deleted        integer := 0;
  v_customer_uses  integer := 0;
  v_email          text := NULLIF(lower(trim(COALESCE(p_email, ''))), '');
BEGIN
  SELECT * INTO v_cart
  FROM public.carts
  WHERE id = p_cart_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cart not found';
  END IF;

  IF v_cart.user_id IS NOT NULL THEN
    IF p_user_id IS NULL OR v_cart.user_id <> p_user_id THEN
      RAISE EXCEPTION 'Cart does not belong to this user';
    END IF;
    IF auth.uid() IS NOT NULL AND auth.uid() <> p_user_id THEN
      RAISE EXCEPTION 'Cart does not belong to this user';
    END IF;
  ELSIF v_cart.session_id IS NOT NULL THEN
    IF p_session_id IS NULL OR v_cart.session_id <> p_session_id THEN
      RAISE EXCEPTION 'Cart does not belong to this session';
    END IF;
  ELSE
    RAISE EXCEPTION 'Cart has no owner';
  END IF;

  FOR v_item IN
    SELECT
      ci.id            AS ci_id,
      ci.customised_product_id,
      ci.quantity,
      cp.quantity_stock,
      cp.color,
      cp.size,
      cp.material,
      cp.price_override,
      p.price          AS base_price,
      p.name           AS product_name,
      public.is_sellable(p) AS sellable
    FROM public.cart_items ci
    JOIN public.customised_products cp ON cp.id = ci.customised_product_id
    JOIN public.products p ON p.id = cp.product_id
    WHERE ci.cart_id = p_cart_id
    FOR UPDATE OF ci, cp
  LOOP
    v_item_count := v_item_count + 1;

    IF v_item.quantity IS NULL OR v_item.quantity < 1 THEN
      RAISE EXCEPTION 'Invalid quantity for "%"', v_item.product_name;
    END IF;

    IF v_item.sellable IS NOT TRUE THEN
      RAISE EXCEPTION 'Product "%" is no longer available', v_item.product_name;
    END IF;

    IF v_item.quantity > v_item.quantity_stock THEN
      RAISE EXCEPTION 'Insufficient stock for "%": requested %, available %',
        v_item.product_name, v_item.quantity, v_item.quantity_stock;
    END IF;

    v_price := COALESCE(v_item.price_override, v_item.base_price);
    v_subtotal := v_subtotal + (v_price * v_item.quantity);
  END LOOP;

  IF v_item_count = 0 THEN
    RAISE EXCEPTION 'Cart is empty';
  END IF;

  SELECT true, sf.fee, sz.name
  INTO v_zone_found, v_shipping_fee, v_zone_name
  FROM public.shipping_zones sz
  LEFT JOIN LATERAL (
    SELECT fee
    FROM public.shipping_fees
    WHERE zone_id = sz.id
    ORDER BY created_at ASC
    LIMIT 1
  ) sf ON true
  WHERE sz.id = p_shipping_zone_id;

  IF v_zone_found IS NOT TRUE THEN
    RAISE EXCEPTION 'Invalid shipping zone';
  END IF;

  -- A zone without a fee is a configuration error, not free shipping.
  IF v_shipping_fee IS NULL THEN
    RAISE EXCEPTION 'Shipping is not available for this zone';
  END IF;

  v_code := NULLIF(upper(trim(COALESCE(p_promo_code, ''))), '');
  IF v_code IS NOT NULL THEN
    SELECT *
    INTO v_promo
    FROM public.promo_codes
    WHERE code = v_code
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Invalid promo code';
    END IF;

    IF v_promo.is_active IS NOT TRUE THEN
      RAISE EXCEPTION 'Promo code is inactive';
    END IF;

    IF v_promo.expires_at IS NOT NULL AND v_promo.expires_at <= now() THEN
      RAISE EXCEPTION 'Promo code has expired';
    END IF;

    IF v_promo.max_uses IS NOT NULL AND v_promo.use_count >= v_promo.max_uses THEN
      RAISE EXCEPTION 'Promo code has reached its usage limit';
    END IF;

    -- Per-customer limit: by account, or by checkout email (covers guests and
    -- the same person checking out logged in and as a guest). The promo row
    -- lock above serialises concurrent checkouts with the same code.
    IF v_promo.max_uses_per_customer IS NOT NULL THEN
      SELECT count(*)::integer INTO v_customer_uses
      FROM public.orders o
      WHERE o.promo_code_id = v_promo.id
        AND o.status NOT IN ('cancelled', 'returned')
        AND (
          (p_user_id IS NOT NULL AND o.user_id = p_user_id)
          OR (v_email IS NOT NULL AND lower(trim(o.email)) = v_email)
        );

      IF v_customer_uses >= v_promo.max_uses_per_customer THEN
        RAISE EXCEPTION 'You have already used this promo code';
      END IF;
    END IF;

    IF v_promo.discount_type = 'percentage' THEN
      v_discount := round(v_subtotal * LEAST(COALESCE(v_promo.discount_value, 0), 100) / 100.0, 2);
    ELSE
      v_discount := LEAST(COALESCE(v_promo.discount_value, 0), v_subtotal);
    END IF;

    IF v_discount < 0 THEN
      v_discount := 0;
    END IF;

    v_promo_id := v_promo.id;
  END IF;

  v_total := v_subtotal + v_shipping_fee - v_discount;
  IF v_total < 0 THEN
    v_total := 0;
  END IF;

  INSERT INTO public.orders (
    user_id, session_id, status,
    subtotal, shipping_fee, discount, total,
    payment_status,
    address_snapshot, phone, email,
    promo_code_id,
    shipping_zone_id, shipping_zone_name
  )
  VALUES (
    p_user_id, p_session_id, 'pending',
    v_subtotal, v_shipping_fee, v_discount, v_total,
    'pending',
    p_address_snapshot, p_phone, p_email,
    v_promo_id,
    p_shipping_zone_id, v_zone_name
  )
  RETURNING id INTO v_order_id;

  IF v_promo_id IS NOT NULL THEN
    UPDATE public.promo_codes
    SET use_count = use_count + 1
    WHERE id = v_promo_id;
  END IF;

  FOR v_item IN
    SELECT
      ci.customised_product_id,
      ci.quantity,
      cp.color,
      cp.size,
      cp.material,
      cp.price_override,
      p.price AS base_price,
      p.name AS product_name
    FROM public.cart_items ci
    JOIN public.customised_products cp ON cp.id = ci.customised_product_id
    JOIN public.products p ON p.id = cp.product_id
    WHERE ci.cart_id = p_cart_id
  LOOP
    v_price := COALESCE(v_item.price_override, v_item.base_price);

    INSERT INTO public.order_items (
      order_id, customised_product_id, quantity,
      price_snapshot, product_name_snapshot,
      size_snapshot, material_snapshot, color_snapshot
    )
    VALUES (
      v_order_id, v_item.customised_product_id, v_item.quantity,
      v_price, v_item.product_name,
      v_item.size, v_item.material, v_item.color
    );

    UPDATE public.customised_products
    SET quantity_stock = quantity_stock - v_item.quantity
    WHERE id = v_item.customised_product_id
      AND quantity_stock >= v_item.quantity;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Stock race condition for "%": stock changed since validation',
        v_item.product_name;
    END IF;
  END LOOP;

  INSERT INTO public.payments (
    order_id,
    status,
    amount,
    currency
  )
  VALUES (
    v_order_id,
    'pending',
    v_total,
    'USD'
  );

  DELETE FROM public.carts WHERE id = p_cart_id;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  IF v_deleted = 0 THEN
    RAISE EXCEPTION 'Cart already consumed by another checkout';
  END IF;

  RETURN v_order_id;
END;
$$;

REVOKE ALL ON FUNCTION public.process_checkout(uuid, uuid, uuid, text, text, text, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_checkout(uuid, uuid, uuid, text, text, text, jsonb, text) TO service_role;

---------------------------------------------------
-- 4) Add to cart: same sellable rule
---------------------------------------------------
CREATE OR REPLACE FUNCTION public.upsert_cart_item(
  p_cart_id uuid,
  p_customised_product_id uuid,
  p_quantity integer
)
RETURNS SETOF cart_items
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_available_stock integer;
  v_product_sellable boolean;
  v_cart_user_id uuid;
  v_result RECORD;
BEGIN
  IF p_quantity IS NULL OR p_quantity < 1 THEN
    RAISE EXCEPTION 'Quantity must be at least 1';
  END IF;

  SELECT c.user_id INTO v_cart_user_id
  FROM public.carts c
  WHERE c.id = p_cart_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cart not found';
  END IF;

  -- Authenticated callers may only mutate their own cart.
  -- Service-role / guest paths call with auth.uid() NULL.
  IF auth.uid() IS NOT NULL THEN
    IF v_cart_user_id IS NULL OR v_cart_user_id <> auth.uid() THEN
      RAISE EXCEPTION 'Cart does not belong to this user';
    END IF;
  END IF;

  SELECT cp.quantity_stock, public.is_sellable(p)
  INTO v_available_stock, v_product_sellable
  FROM public.customised_products cp
  JOIN public.products p ON p.id = cp.product_id
  WHERE cp.id = p_customised_product_id;

  IF v_available_stock IS NULL THEN
    RAISE EXCEPTION 'Product variant not found';
  END IF;

  IF v_product_sellable IS NOT TRUE THEN
    RAISE EXCEPTION 'Product is not active';
  END IF;

  IF v_available_stock <= 0 THEN
    RAISE EXCEPTION 'Product variant is out of stock';
  END IF;

  UPDATE public.cart_items
  SET quantity = quantity + p_quantity
  WHERE cart_id = p_cart_id
    AND customised_product_id = p_customised_product_id
  RETURNING * INTO v_result;

  IF NOT FOUND THEN
    IF p_quantity > v_available_stock THEN
      RAISE EXCEPTION 'Insufficient stock. Available: %, Requested: %',
        v_available_stock, p_quantity;
    END IF;

    INSERT INTO public.cart_items (cart_id, customised_product_id, quantity)
    VALUES (p_cart_id, p_customised_product_id, p_quantity)
    RETURNING * INTO v_result;
  ELSE
    IF v_result.quantity > v_available_stock THEN
      RAISE EXCEPTION 'Insufficient stock. Available: %, Requested: %',
        v_available_stock, v_result.quantity;
    END IF;
  END IF;

  RETURN QUERY
  SELECT *
  FROM public.cart_items
  WHERE id = v_result.id;
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_cart_item(uuid, uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_cart_item(uuid, uuid, integer) TO authenticated, service_role;

---------------------------------------------------
-- 2) Restock rules on cancel / return
---------------------------------------------------
CREATE OR REPLACE FUNCTION public.restock_order_inventory()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_restock boolean := false;
  v_release_promo boolean := false;
BEGIN
  IF OLD.stock_restored THEN
    NEW.stock_restored := true;
    RETURN NEW;
  END IF;

  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  IF NEW.status = 'cancelled' THEN
    -- Goods still in the warehouse go back on the shelf; once shipped they
    -- have left, so a later cancel does not add them back.
    v_restock := OLD.status IN ('pending', 'processing', 'packed');
    v_release_promo := true;
  ELSIF NEW.status = 'returned' THEN
    -- The goods came back.
    v_restock := true;
    v_release_promo := true;
  END IF;

  IF v_restock THEN
    UPDATE public.customised_products cp
    SET quantity_stock = cp.quantity_stock + oi.quantity
    FROM public.order_items oi
    WHERE oi.order_id = NEW.id
      AND oi.customised_product_id IS NOT NULL
      AND cp.id = oi.customised_product_id;
  END IF;

  IF v_release_promo AND NEW.promo_code_id IS NOT NULL THEN
    UPDATE public.promo_codes
    SET use_count = GREATEST(use_count - 1, 0)
    WHERE id = NEW.promo_code_id;
  END IF;

  -- Marks the order as settled (stock and promo handled) so it never runs twice.
  IF v_restock OR v_release_promo THEN
    NEW.stock_restored := true;
  END IF;

  RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.restock_order_inventory() IS
  'On cancel before shipping or on return: restock items. On any cancel or return: release the promo use. Runs once per order (orders.stock_restored).';

REVOKE ALL ON FUNCTION public.restock_order_inventory() FROM PUBLIC, anon, authenticated;

---------------------------------------------------
-- 3) Admin order update
---------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_update_order(
  p_order_id uuid,
  p_patch jsonb DEFAULT '{}'::jsonb,
  p_carrier_name text DEFAULT NULL,
  p_tracking_number text DEFAULT NULL
)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old public.orders;
  v_order public.orders;
  v_shipment_count integer;
  v_payment_status payment_status;
  v_new_status order_status;
  v_allowed order_status[];
  v_subtotal numeric;
  v_shipping numeric;
  v_discount numeric;
  v_total numeric;
  v_expected numeric;
  v_amounts_patched boolean;
  v_paid_at timestamptz;
BEGIN
  IF p_order_id IS NULL THEN
    RAISE EXCEPTION 'p_order_id is required';
  END IF;

  SELECT * INTO v_old
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found';
  END IF;

  -- Status transitions (mirror of lib/admin/order-status-transitions.ts).
  -- Checked here too, under the row lock, so two admins can't race past it.
  v_new_status := CASE
    WHEN p_patch ? 'status' THEN (p_patch->>'status')::order_status
    ELSE v_old.status
  END;

  IF v_new_status IS DISTINCT FROM v_old.status THEN
    v_allowed := CASE v_old.status
      WHEN 'pending'    THEN ARRAY['processing', 'cancelled']::order_status[]
      WHEN 'processing' THEN ARRAY['packed', 'cancelled']::order_status[]
      WHEN 'packed'     THEN ARRAY['shipped', 'cancelled']::order_status[]
      WHEN 'shipped'    THEN ARRAY['delivered', 'returned', 'cancelled']::order_status[]
      WHEN 'delivered'  THEN ARRAY['returned']::order_status[]
      ELSE ARRAY[]::order_status[]
    END;
    IF NOT (v_new_status = ANY (v_allowed)) THEN
      RAISE EXCEPTION 'Cannot change status from "%" to "%"', v_old.status, v_new_status;
    END IF;
  END IF;

  -- Amounts must stay consistent: total = subtotal + shipping_fee - discount.
  v_amounts_patched := p_patch ?| ARRAY['subtotal', 'shipping_fee', 'discount', 'total'];
  v_subtotal := CASE WHEN p_patch ? 'subtotal' THEN (p_patch->>'subtotal')::numeric ELSE v_old.subtotal END;
  v_shipping := CASE WHEN p_patch ? 'shipping_fee' THEN (p_patch->>'shipping_fee')::numeric ELSE v_old.shipping_fee END;
  v_discount := CASE WHEN p_patch ? 'discount' THEN (p_patch->>'discount')::numeric ELSE v_old.discount END;
  v_total    := CASE WHEN p_patch ? 'total' THEN (p_patch->>'total')::numeric ELSE v_old.total END;

  IF v_amounts_patched THEN
    IF coalesce(v_subtotal, 0) < 0 OR coalesce(v_shipping, 0) < 0
       OR coalesce(v_discount, 0) < 0 OR coalesce(v_total, 0) < 0 THEN
      RAISE EXCEPTION 'Amounts cannot be negative';
    END IF;

    IF coalesce(v_discount, 0) > coalesce(v_subtotal, 0) + coalesce(v_shipping, 0) THEN
      RAISE EXCEPTION 'Discount cannot be more than subtotal plus shipping fee';
    END IF;

    v_expected := round(coalesce(v_subtotal, 0) + coalesce(v_shipping, 0) - coalesce(v_discount, 0), 2);

    IF p_patch ? 'total' THEN
      IF abs(coalesce(v_total, 0) - v_expected) > 0.005 THEN
        RAISE EXCEPTION 'Total must equal subtotal + shipping fee - discount (expected %)', v_expected;
      END IF;
    END IF;
    v_total := v_expected;
  END IF;

  UPDATE public.orders
  SET
    user_id = CASE
      WHEN p_patch ? 'user_id' THEN NULLIF(p_patch->>'user_id', '')::uuid
      ELSE user_id
    END,
    status = v_new_status,
    payment_status = CASE
      WHEN p_patch ? 'payment_status' THEN (p_patch->>'payment_status')::payment_status
      ELSE payment_status
    END,
    subtotal = v_subtotal,
    shipping_fee = v_shipping,
    discount = v_discount,
    total = v_total,
    phone = CASE
      WHEN p_patch ? 'phone' THEN NULLIF(trim(p_patch->>'phone'), '')
      ELSE phone
    END,
    email = CASE
      WHEN p_patch ? 'email' THEN NULLIF(trim(p_patch->>'email'), '')
      ELSE email
    END
  WHERE id = p_order_id
  RETURNING * INTO v_order;

  -- If marking shipped and no shipment yet, create one in the same transaction
  IF v_new_status = 'shipped' AND v_old.status IS DISTINCT FROM 'shipped' THEN
    SELECT count(*)::integer INTO v_shipment_count
    FROM public.shipments
    WHERE order_id = p_order_id;

    IF v_shipment_count = 0 THEN
      IF NULLIF(trim(p_carrier_name), '') IS NULL
         OR NULLIF(trim(p_tracking_number), '') IS NULL THEN
        RAISE EXCEPTION 'Carrier and tracking number are required to mark as shipped';
      END IF;

      INSERT INTO public.shipments (order_id, carrier_name, tracking_number)
      VALUES (
        p_order_id,
        trim(p_carrier_name),
        trim(p_tracking_number)
      );
    END IF;
  END IF;

  -- Payment status: a paid order that is now cancelled or returned has been
  -- refunded; otherwise use what the admin set.
  v_payment_status := v_order.payment_status;
  IF v_new_status IN ('cancelled', 'returned')
     AND v_old.status IS DISTINCT FROM v_new_status
     AND v_payment_status = 'paid' THEN
    v_payment_status := 'refunded';
  END IF;

  IF p_patch ? 'payment_status' OR v_payment_status IS DISTINCT FROM v_order.payment_status THEN
    -- Keep the original paid time when moving to refunded.
    SELECT pay.paid_at INTO v_paid_at FROM public.payments pay WHERE pay.order_id = p_order_id;
    PERFORM public.upsert_payment_for_order(
      p_order_id,
      v_payment_status,
      v_order.total,
      'USD',
      NULL,
      CASE
        WHEN v_payment_status = 'paid' THEN coalesce(v_paid_at, now())
        WHEN v_payment_status = 'refunded' THEN v_paid_at
        ELSE NULL
      END,
      NULL,
      NULL,
      NULL
    );
    -- Re-read order (payment upsert also touches payment_status)
    SELECT * INTO v_order FROM public.orders WHERE id = p_order_id;
  ELSIF v_amounts_patched AND v_order.total IS DISTINCT FROM v_old.total THEN
    -- A not-yet-paid payment follows the order total.
    UPDATE public.payments
    SET amount = v_order.total
    WHERE order_id = p_order_id AND status = 'pending';
  END IF;

  RETURN v_order;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_order(uuid, jsonb, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_order(uuid, jsonb, text, text) TO service_role;

---------------------------------------------------
-- 1) Force delete keeps orders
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

  -- Closed orders that contain the item (all are kept)
  SELECT count(*)::integer
    INTO v_orders_total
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
    -- Orders are never deleted any more; kept for API compatibility.
    'orders_to_delete', 0,
    'orders_to_annotate', v_orders_total,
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
  v_annotated integer := 0;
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

  -- Note on each order that one of its products no longer exists.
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
   WHERE oi.customised_product_id = ANY (v_variant_ids);
  GET DIAGNOSTICS v_annotated = ROW_COUNT;

  -- Keep the order lines: fill any missing snapshot from the variant, then
  -- detach them from the variant that is about to be deleted.
  UPDATE public.order_items oi
     SET product_name_snapshot = coalesce(oi.product_name_snapshot, v_product.name),
         size_snapshot         = coalesce(oi.size_snapshot, cp.size),
         color_snapshot        = coalesce(oi.color_snapshot, cp.color),
         material_snapshot     = coalesce(oi.material_snapshot, cp.material),
         customised_product_id = NULL
    FROM public.customised_products cp
   WHERE cp.id = oi.customised_product_id
     AND oi.customised_product_id = ANY (v_variant_ids);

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
    'orders_deleted', 0,
    'orders_annotated', cardinality(v_affected_orders),
    'lines_recorded', v_annotated,
    'image_urls', to_jsonb(v_image_urls)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_force_delete(uuid, uuid, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_force_delete(uuid, uuid, text, uuid) TO service_role;

---------------------------------------------------
-- 7) Reviews need a delivered purchase
---------------------------------------------------
CREATE OR REPLACE FUNCTION public.has_received_product(p_user_id uuid, p_product_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p_user_id IS NOT NULL AND EXISTS (
    SELECT 1
      FROM public.orders o
      JOIN public.order_items oi ON oi.order_id = o.id
      JOIN public.customised_products cp ON cp.id = oi.customised_product_id
     WHERE o.user_id = p_user_id
       AND o.status = 'delivered'
       AND cp.product_id = p_product_id
  );
$$;

REVOKE ALL ON FUNCTION public.has_received_product(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_received_product(uuid, uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS "Users can insert own reviews" ON public.reviews;
CREATE POLICY "Users can insert own reviews"
  ON public.reviews
  FOR INSERT
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND review_status = 'pending'::review_status
    AND public.has_received_product((SELECT auth.uid()), product_id)
  );

---------------------------------------------------
-- 9) / 10) Auth-linked fixes (best effort: never fail the migration)
---------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_lead_email_on_auth_email_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.email IS DISTINCT FROM OLD.email AND NEW.email IS NOT NULL THEN
    UPDATE public.leads l
       SET email = lower(trim(NEW.email))
     WHERE l.user_id = NEW.id
       AND NOT EXISTS (
         SELECT 1 FROM public.leads x
          WHERE x.id <> l.id
            AND lower(trim(x.email)) = lower(trim(NEW.email))
       );
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- Never block an Auth email change because of the newsletter list.
  RAISE WARNING 'sync_lead_email_on_auth_email_change: %', SQLERRM;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_lead_email_on_auth_email_change() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  DROP TRIGGER IF EXISTS on_auth_user_email_changed_sync_lead ON auth.users;
  CREATE TRIGGER on_auth_user_email_changed_sync_lead
    AFTER UPDATE OF email ON auth.users
    FOR EACH ROW
    EXECUTE FUNCTION public.sync_lead_email_on_auth_email_change();
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Could not create auth.users email trigger: %', SQLERRM;
END;
$$;

-- Ban accounts that were inactive before the app started banning on
-- deactivation (same ~100-year ban the app sets).
DO $$
BEGIN
  UPDATE auth.users u
     SET banned_until = now() + interval '876000 hours'
    FROM public.profiles p
   WHERE p.user_id = u.id
     AND p.is_active = false
     AND (u.banned_until IS NULL OR u.banned_until < now());
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Could not ban inactive accounts: %', SQLERRM;
END;
$$;

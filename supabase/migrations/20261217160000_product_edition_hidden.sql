-- Hidden editions
--
-- An edition that has sold can't be deleted (its variants are kept for order
-- history). Admins can now hide it instead:
--
--   * Hidden editions and their variants are not shown in the store.
--   * Their variants can't be added to a cart, and checkout refuses them.
--   * Listing prices, the price filter and sorting ignore them.
--   * Past orders keep their edition name and links, as before.
--
-- Additive only: every existing edition stays visible (is_hidden = false).

---------------------------------------------------
-- 1) Column
---------------------------------------------------
ALTER TABLE public.product_editions
  ADD COLUMN IF NOT EXISTS is_hidden boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.product_editions.is_hidden IS
  'Hidden from the store: its variants cannot be bought. Kept for order history.';

---------------------------------------------------
-- 2) Effective prices ignore hidden editions
---------------------------------------------------
CREATE OR REPLACE FUNCTION public.refresh_product_effective_prices(p_product_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.products p
  SET
    min_effective_price = COALESCE(
      (
        SELECT MIN(COALESCE(cp.price_override, e.price, p.price))
        FROM public.customised_products cp
        LEFT JOIN public.product_editions e ON e.id = cp.edition_id
        WHERE cp.product_id = p.id
          AND (e.id IS NULL OR e.is_hidden = false)
      ),
      p.price
    ),
    max_effective_price = COALESCE(
      (
        SELECT MAX(COALESCE(cp.price_override, e.price, p.price))
        FROM public.customised_products cp
        LEFT JOIN public.product_editions e ON e.id = cp.edition_id
        WHERE cp.product_id = p.id
          AND (e.id IS NULL OR e.is_hidden = false)
      ),
      p.price
    )
  WHERE p.id = p_product_id;
END;
$$;

-- Hiding or showing an edition changes the listing price too.
DROP TRIGGER IF EXISTS trg_product_editions_b_refresh_effective_prices ON public.product_editions;
CREATE TRIGGER trg_product_editions_b_refresh_effective_prices
  AFTER INSERT OR UPDATE OF price, is_hidden OR DELETE ON public.product_editions
  FOR EACH ROW EXECUTE FUNCTION public.product_editions_refresh_effective_prices();

---------------------------------------------------
-- 3) Add to cart: refuse variants of hidden editions (same signature and grants)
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
  v_edition_hidden boolean;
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

  SELECT cp.quantity_stock, public.is_sellable(p), COALESCE(e.is_hidden, false)
  INTO v_available_stock, v_product_sellable, v_edition_hidden
  FROM public.customised_products cp
  JOIN public.products p ON p.id = cp.product_id
  LEFT JOIN public.product_editions e ON e.id = cp.edition_id
  WHERE cp.id = p_customised_product_id;

  IF v_available_stock IS NULL THEN
    RAISE EXCEPTION 'Product variant not found';
  END IF;

  IF v_product_sellable IS NOT TRUE THEN
    RAISE EXCEPTION 'Product is not active';
  END IF;

  IF v_edition_hidden THEN
    RAISE EXCEPTION 'This edition is no longer available';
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
-- 4) Checkout: refuse variants of hidden editions (same signature and grants)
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
      e.price          AS edition_price,
      COALESCE(e.is_hidden, false) AS edition_hidden,
      e.name           AS edition_name,
      p.price          AS base_price,
      p.name           AS product_name,
      public.is_sellable(p) AS sellable
    FROM public.cart_items ci
    JOIN public.customised_products cp ON cp.id = ci.customised_product_id
    JOIN public.products p ON p.id = cp.product_id
    LEFT JOIN public.product_editions e ON e.id = cp.edition_id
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

    IF v_item.edition_hidden THEN
      RAISE EXCEPTION '"%" (%) is no longer available', v_item.product_name, v_item.edition_name;
    END IF;

    IF v_item.quantity > v_item.quantity_stock THEN
      RAISE EXCEPTION 'Insufficient stock for "%": requested %, available %',
        v_item.product_name, v_item.quantity, v_item.quantity_stock;
    END IF;

    v_price := COALESCE(v_item.price_override, v_item.edition_price, v_item.base_price);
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
      e.price AS edition_price,
      e.name AS edition_name,
      p.price AS base_price,
      p.main_edition_label AS main_label,
      EXISTS (
        SELECT 1 FROM public.product_editions pe WHERE pe.product_id = p.id
      ) AS has_editions,
      p.name AS product_name
    FROM public.cart_items ci
    JOIN public.customised_products cp ON cp.id = ci.customised_product_id
    JOIN public.products p ON p.id = cp.product_id
    LEFT JOIN public.product_editions e ON e.id = cp.edition_id
    WHERE ci.cart_id = p_cart_id
  LOOP
    v_price := COALESCE(v_item.price_override, v_item.edition_price, v_item.base_price);

    INSERT INTO public.order_items (
      order_id, customised_product_id, quantity,
      price_snapshot, product_name_snapshot,
      size_snapshot, material_snapshot, color_snapshot,
      edition_snapshot
    )
    VALUES (
      v_order_id, v_item.customised_product_id, v_item.quantity,
      v_price, v_item.product_name,
      v_item.size, v_item.material, v_item.color,
      CASE
        WHEN v_item.edition_name IS NOT NULL THEN v_item.edition_name
        WHEN v_item.has_editions THEN COALESCE(NULLIF(btrim(v_item.main_label), ''), 'Standard')
        ELSE NULL
      END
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


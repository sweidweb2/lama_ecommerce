-- Main product as its own choice beside its editions
--
-- Before: adding the first edition moved every existing variant under it, and
-- once a product had editions every variant had to pick one.
--
-- Now the product itself stays a choice at its own price ("Standard" by
-- default, or the name in products.main_edition_label, e.g. "Original").
-- Variants with edition_id NULL belong to that main choice, even when the
-- product has editions. Editions are extra choices beside it.
--
--   * Adding an edition no longer touches existing variants.
--   * A variant may have no edition on any product.
--   * Price rule is unchanged: variant override -> edition price -> product price.
--     A NULL edition means the product price, which is the main choice's price.
--   * order_items.edition_snapshot records the main label for main variants of
--     products that have editions, so orders show "Original" vs "Copy A".
--     Products without editions keep NULL, as before.

---------------------------------------------------
-- 1) Stop forcing / moving variants into editions
---------------------------------------------------
DROP TRIGGER IF EXISTS trg_customised_products_require_edition ON public.customised_products;
DROP FUNCTION IF EXISTS public.customised_products_require_edition();

DROP TRIGGER IF EXISTS trg_product_editions_a_adopt_variants ON public.product_editions;
DROP FUNCTION IF EXISTS public.product_editions_adopt_variants();

COMMENT ON COLUMN public.customised_products.edition_id IS
  'Edition this variant belongs to. NULL means the main product (sold at the product price).';

---------------------------------------------------
-- 2) Name of the main choice
---------------------------------------------------
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS main_edition_label text;

ALTER TABLE public.products
  DROP CONSTRAINT IF EXISTS products_main_edition_label_check;
ALTER TABLE public.products
  ADD CONSTRAINT products_main_edition_label_check
  CHECK (
    main_edition_label IS NULL
    OR (btrim(main_edition_label) <> '' AND char_length(main_edition_label) <= 60)
  );

COMMENT ON COLUMN public.products.main_edition_label IS
  'Name shown for the main product choice when the product has editions (NULL = "Standard").';

COMMENT ON COLUMN public.order_items.edition_snapshot IS
  'Edition name at checkout time. For a main-product variant of a product with editions, the main label. NULL for products without editions.';

---------------------------------------------------
-- 3) Checkout: snapshot the main label (same signature and grants)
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

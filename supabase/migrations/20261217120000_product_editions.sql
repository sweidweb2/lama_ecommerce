-- Product editions (e.g. "Original" / "Copy A")
--
-- A product can be sold in several editions. Each edition has its own name,
-- description and (optional) price. Variants (customised_products) belong to
-- at most one edition of their own product.
--
-- Additive only: existing products, variants, carts, wishlists and orders keep
-- edition NULL and behave exactly as before.
--
-- Price rule (checkout, effective prices, storefront):
--   variant price_override -> edition price -> product price
--
-- Rules enforced here:
--   1) An edition belongs to one product; a variant can only use an edition of
--      its own product (composite FK).
--   2) Adding the first edition to a product moves its existing variants under
--      that edition, so a product is either fully "with editions" or not.
--   3) Once a product has editions, every variant must have one.
--   4) An edition that still has variants cannot be deleted (FK, no action).
--   5) Same edition + color + size + material cannot exist twice.
--   6) order_items keep the edition name as a snapshot.

---------------------------------------------------
-- 1) Table
---------------------------------------------------
CREATE TABLE IF NOT EXISTS public.product_editions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text,
  price numeric(10,2),
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT product_editions_name_not_blank CHECK (btrim(name) <> ''),
  CONSTRAINT product_editions_name_length CHECK (char_length(name) <= 60),
  CONSTRAINT product_editions_description_length
    CHECK (description IS NULL OR char_length(description) <= 1000),
  CONSTRAINT product_editions_price_check CHECK (price IS NULL OR price >= 0),
  CONSTRAINT product_editions_product_id_id_key UNIQUE (product_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS product_editions_product_name_uidx
  ON public.product_editions (product_id, lower(btrim(name)));

CREATE INDEX IF NOT EXISTS product_editions_product_sort_idx
  ON public.product_editions (product_id, sort_order, created_at);

COMMENT ON TABLE public.product_editions IS
  'Editions of a product (e.g. Original / Copy A), each with its own description and optional price.';
COMMENT ON COLUMN public.product_editions.price IS
  'Edition price. NULL = product base price. A variant price_override still wins.';

DROP TRIGGER IF EXISTS update_product_editions_updated_at ON public.product_editions;
CREATE TRIGGER update_product_editions_updated_at
  BEFORE UPDATE ON public.product_editions
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

---------------------------------------------------
-- 2) Edition on variants + order snapshot
---------------------------------------------------
ALTER TABLE public.customised_products
  ADD COLUMN IF NOT EXISTS edition_id uuid;

ALTER TABLE public.customised_products
  DROP CONSTRAINT IF EXISTS customised_products_edition_fk;
-- MATCH SIMPLE: a NULL edition_id is not checked. ON DELETE NO ACTION blocks
-- deleting an edition that still has variants, but still lets a product delete
-- cascade to both tables in the same statement.
ALTER TABLE public.customised_products
  ADD CONSTRAINT customised_products_edition_fk
  FOREIGN KEY (product_id, edition_id)
  REFERENCES public.product_editions (product_id, id);

CREATE INDEX IF NOT EXISTS idx_customised_products_edition_id
  ON public.customised_products (edition_id)
  WHERE edition_id IS NOT NULL;

COMMENT ON COLUMN public.customised_products.edition_id IS
  'Edition this variant belongs to. NULL only when the product has no editions.';

ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS edition_snapshot text;

COMMENT ON COLUMN public.order_items.edition_snapshot IS
  'Edition name at checkout time (NULL for products without editions).';

-- 5) Unique attributes now include the edition. The new index is strictly
-- looser than the old one, so existing rows always satisfy it.
CREATE UNIQUE INDEX IF NOT EXISTS customised_products_product_edition_attrs_uidx
  ON public.customised_products (
    product_id,
    coalesce(edition_id::text, ''),
    coalesce(color, ''),
    coalesce(size, ''),
    coalesce(material, '')
  );

DROP INDEX IF EXISTS public.customised_products_product_attrs_uidx;

---------------------------------------------------
-- 3) Variants must have an edition once the product has editions
---------------------------------------------------
CREATE OR REPLACE FUNCTION public.customised_products_require_edition()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.edition_id IS NULL
     AND EXISTS (
       SELECT 1 FROM public.product_editions e
        WHERE e.product_id = NEW.product_id
     ) THEN
    RAISE EXCEPTION 'EDITION_REQUIRED: this product has editions, choose an edition for the variant'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_customised_products_require_edition ON public.customised_products;
CREATE TRIGGER trg_customised_products_require_edition
  BEFORE INSERT OR UPDATE OF edition_id, product_id ON public.customised_products
  FOR EACH ROW EXECUTE FUNCTION public.customised_products_require_edition();

---------------------------------------------------
-- 2) First edition adopts the product's existing variants
---------------------------------------------------
CREATE OR REPLACE FUNCTION public.product_editions_adopt_variants()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.customised_products
     SET edition_id = NEW.id
   WHERE product_id = NEW.product_id
     AND edition_id IS NULL;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_product_editions_a_adopt_variants ON public.product_editions;
CREATE TRIGGER trg_product_editions_a_adopt_variants
  AFTER INSERT ON public.product_editions
  FOR EACH ROW EXECUTE FUNCTION public.product_editions_adopt_variants();

-- An edition cannot move to another product (its variants would point at the
-- wrong product).
CREATE OR REPLACE FUNCTION public.product_editions_lock_product()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.product_id IS DISTINCT FROM OLD.product_id THEN
    RAISE EXCEPTION 'An edition cannot be moved to another product'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_product_editions_lock_product ON public.product_editions;
CREATE TRIGGER trg_product_editions_lock_product
  BEFORE UPDATE OF product_id ON public.product_editions
  FOR EACH ROW EXECUTE FUNCTION public.product_editions_lock_product();

---------------------------------------------------
-- Effective prices (listing price, price filter, sorting)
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
      ),
      p.price
    ),
    max_effective_price = COALESCE(
      (
        SELECT MAX(COALESCE(cp.price_override, e.price, p.price))
        FROM public.customised_products cp
        LEFT JOIN public.product_editions e ON e.id = cp.edition_id
        WHERE cp.product_id = p.id
      ),
      p.price
    )
  WHERE p.id = p_product_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.product_editions_refresh_effective_prices()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.refresh_product_effective_prices(OLD.product_id);
    RETURN OLD;
  END IF;
  PERFORM public.refresh_product_effective_prices(NEW.product_id);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_product_editions_b_refresh_effective_prices ON public.product_editions;
CREATE TRIGGER trg_product_editions_b_refresh_effective_prices
  AFTER INSERT OR UPDATE OF price OR DELETE ON public.product_editions
  FOR EACH ROW EXECUTE FUNCTION public.product_editions_refresh_effective_prices();

REVOKE ALL ON FUNCTION public.customised_products_require_edition() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.product_editions_adopt_variants() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.product_editions_lock_product() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.product_editions_refresh_effective_prices() FROM PUBLIC, anon, authenticated;

---------------------------------------------------
-- RLS
---------------------------------------------------
ALTER TABLE public.product_editions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can read product editions" ON public.product_editions;
CREATE POLICY "Public can read product editions"
ON public.product_editions FOR SELECT
USING (
  EXISTS (
    SELECT 1 FROM public.products
     WHERE products.id = product_editions.product_id
       AND products.is_active = true
  )
  OR (SELECT public.get_user_role()) = 'admin'::profile_role
);

DROP POLICY IF EXISTS "Admins can manage product editions" ON public.product_editions;
CREATE POLICY "Admins can manage product editions"
ON public.product_editions
FOR ALL
USING ((SELECT public.get_user_role()) = 'admin'::profile_role)
WITH CHECK ((SELECT public.get_user_role()) = 'admin'::profile_role);

GRANT SELECT ON public.product_editions TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.product_editions TO authenticated;
GRANT ALL ON public.product_editions TO service_role;

---------------------------------------------------
-- Checkout: edition price + edition snapshot (same signature and grants)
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
      v_item.edition_name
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

-- Simpler product options
--
-- Products now follow the usual store model: a product, optional editions
-- (name + optional price, e.g. "Original" / "Copy A"), and variants (edition /
-- color / size / material, each with its own stock).
--
--   1) No more "main product as a choice beside its editions". A product
--      either has no editions, or every one of its variants belongs to one.
--      Existing main-product variants of products with editions are moved to
--      a real edition named after the old main choice ("Standard" by default),
--      priced at the product price (price NULL), shown first. Same name, same
--      price, same stock and same variant ids, so carts, wishlists and orders
--      are untouched.
--   2) Adding the first edition to a product puts its existing variants under
--      it, and a variant must have an edition once the product has editions.
--   3) Photos link to a color instead of one variant: a photo of "Red" shows
--      for every red variant, whatever the edition or size. Existing links are
--      converted to the linked variant's color. The old variant link column is
--      kept (unused, NULL) because force-delete counts still read it.
--
-- Price rule is unchanged: variant price_override -> edition price -> product
-- price. Checkout, cart, order snapshot and listing price functions are not
-- modified.

---------------------------------------------------
-- 1) Main-product variants become a real edition
---------------------------------------------------
DO $$
DECLARE
  v_product record;
  v_name text;
  v_edition_id uuid;
BEGIN
  FOR v_product IN
    SELECT p.id, p.main_edition_label
      FROM public.products p
     WHERE EXISTS (SELECT 1 FROM public.product_editions e WHERE e.product_id = p.id)
       AND (
         EXISTS (
           SELECT 1 FROM public.customised_products cp
            WHERE cp.product_id = p.id AND cp.edition_id IS NULL
         )
         OR NULLIF(btrim(p.main_edition_label), '') IS NOT NULL
       )
  LOOP
    v_name := COALESCE(NULLIF(btrim(v_product.main_edition_label), ''), 'Standard');

    -- Names are unique per product (case-insensitive). The app already kept
    -- the main name apart from edition names; this is only a safety net.
    IF EXISTS (
      SELECT 1 FROM public.product_editions e
       WHERE e.product_id = v_product.id
         AND lower(btrim(e.name)) = lower(v_name)
    ) THEN
      v_name := left(v_name, 50) || ' (main)';
    END IF;

    -- The old main choice was always shown first.
    UPDATE public.product_editions
       SET sort_order = sort_order + 1
     WHERE product_id = v_product.id;

    INSERT INTO public.product_editions (product_id, name, description, price, sort_order, is_hidden)
    VALUES (v_product.id, v_name, NULL, NULL, 0, false)
    RETURNING id INTO v_edition_id;

    UPDATE public.customised_products
       SET edition_id = v_edition_id
     WHERE product_id = v_product.id
       AND edition_id IS NULL;
  END LOOP;
END;
$$;

-- The main choice name now lives on its edition.
UPDATE public.products SET main_edition_label = NULL WHERE main_edition_label IS NOT NULL;

COMMENT ON COLUMN public.products.main_edition_label IS
  'Deprecated (always NULL). The old main choice is now a regular edition.';

COMMENT ON COLUMN public.customised_products.edition_id IS
  'Edition this variant belongs to. NULL only when the product has no editions.';

COMMENT ON TABLE public.product_editions IS
  'Editions of a product (e.g. Original / Copy A): a name and an optional price. Every variant of a product with editions belongs to one.';

---------------------------------------------------
-- 2) Variants must have an edition once the product has editions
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

-- First edition adopts the product's existing variants.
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

REVOKE ALL ON FUNCTION public.customised_products_require_edition() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.product_editions_adopt_variants() FROM PUBLIC, anon, authenticated;

---------------------------------------------------
-- 3) Photos link to a color
---------------------------------------------------
ALTER TABLE public.product_images
  ADD COLUMN IF NOT EXISTS color text;

ALTER TABLE public.product_images
  DROP CONSTRAINT IF EXISTS product_images_color_length;
ALTER TABLE public.product_images
  ADD CONSTRAINT product_images_color_length
  CHECK (color IS NULL OR (btrim(color) <> '' AND char_length(color) <= 100));

COMMENT ON COLUMN public.product_images.color IS
  'Color this photo shows (same value as customised_products.color). NULL = a general product photo.';

UPDATE public.product_images i
   SET color = cp.color
  FROM public.customised_products cp
 WHERE cp.id = i.customised_product_id
   AND i.color IS NULL
   AND NULLIF(btrim(cp.color), '') IS NOT NULL;

UPDATE public.product_images
   SET customised_product_id = NULL
 WHERE customised_product_id IS NOT NULL;

COMMENT ON COLUMN public.product_images.customised_product_id IS
  'Deprecated (always NULL). Photos link to a color, see product_images.color.';

CREATE INDEX IF NOT EXISTS idx_product_images_product_color
  ON public.product_images (product_id, color)
  WHERE color IS NOT NULL;

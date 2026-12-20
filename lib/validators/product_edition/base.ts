import { z } from "zod";

// Admin CRUD for product_editions: an edition is a name ("Original",
// "Copy A") and an optional price (empty = the product price).

export const EDITION_NAME_MAX = 60;

const editionName = z
  .string()
  .trim()
  .min(1, "Edition name is required")
  .max(EDITION_NAME_MAX, `Edition name must be at most ${EDITION_NAME_MAX} characters`);

const editionPrice = z
  .number({ message: "Price must be a number" })
  .nonnegative("Price must be 0 or greater")
  .max(99999999.99, "Price is too large");

export const FREE_EDITION_CONFIRM_MESSAGE =
  "A price of 0 sells this edition for free. Tick the box to confirm, or leave the price empty to use the product price.";

/** A price of exactly 0 must be confirmed (empty = product price). */
function isFreeConfirmed(value: {
  price?: number | null;
  allow_free?: boolean;
}): boolean {
  return value.price !== 0 || value.allow_free === true;
}

const sortOrder = z
  .number()
  .int("Order must be a whole number")
  .min(0, "Order must be 0 or greater")
  .max(10000, "Order is too large");

export const createProductEditionSchema = z.object({
  product_id: z.string().uuid("Product ID must be a valid UUID"),
  name: editionName,
  price: editionPrice
    .nullable()
    .optional()
    .transform((value) => (value === undefined ? null : value)),
  sort_order: sortOrder.optional().default(0),
  is_hidden: z.boolean().optional(),
  allow_free: z.boolean().optional(),
}).refine(isFreeConfirmed, { message: FREE_EDITION_CONFIRM_MESSAGE, path: ["price"] });

// Partial update: a missing key leaves the column unchanged.
export const updateProductEditionSchema = z.object({
  name: editionName.optional(),
  price: editionPrice.nullable().optional(),
  sort_order: sortOrder.optional(),
  is_hidden: z.boolean().optional(),
  allow_free: z.boolean().optional(),
}).refine(isFreeConfirmed, { message: FREE_EDITION_CONFIRM_MESSAGE, path: ["price"] });

/** New display order: every edition id of the product, first to last. */
export const reorderProductEditionsSchema = z.object({
  product_id: z.string().uuid("Product ID must be a valid UUID"),
  edition_ids: z
    .array(z.string().uuid("Edition ID must be a valid UUID"))
    .min(1, "Nothing to reorder")
    .max(200, "Too many editions"),
});

export type CreateProductEditionInput = z.output<typeof createProductEditionSchema>;
export type UpdateProductEditionInput = z.output<typeof updateProductEditionSchema>;
export type ReorderProductEditionsInput = z.output<typeof reorderProductEditionsSchema>;

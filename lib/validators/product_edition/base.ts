import { z } from "zod";

// Admin CRUD for product_editions (e.g. "Original" / "Copy A").

export const EDITION_NAME_MAX = 60;
export const EDITION_DESCRIPTION_MAX = 1000;

const editionName = z
  .string()
  .trim()
  .min(1, "Edition name is required")
  .max(EDITION_NAME_MAX, `Edition name must be at most ${EDITION_NAME_MAX} characters`);

const editionDescription = z
  .string()
  .trim()
  .max(
    EDITION_DESCRIPTION_MAX,
    `Description must be at most ${EDITION_DESCRIPTION_MAX} characters`,
  )
  .nullable()
  .optional()
  .transform((value) => (value ? value : null));

const editionPrice = z
  .number({ message: "Price must be a number" })
  .nonnegative("Price must be 0 or greater")
  .max(99999999.99, "Price is too large")
  .nullable()
  .optional()
  .transform((value) => (value === undefined ? null : value));

const sortOrder = z
  .number()
  .int("Order must be a whole number")
  .min(0, "Order must be 0 or greater")
  .max(10000, "Order is too large");

export const createProductEditionSchema = z.object({
  product_id: z.string().uuid("Product ID must be a valid UUID"),
  name: editionName,
  description: editionDescription,
  price: editionPrice,
  sort_order: sortOrder.optional().default(0),
});

// Partial update: a missing key leaves the column unchanged.
export const updateProductEditionSchema = z.object({
  name: editionName.optional(),
  description: z
    .string()
    .trim()
    .max(
      EDITION_DESCRIPTION_MAX,
      `Description must be at most ${EDITION_DESCRIPTION_MAX} characters`,
    )
    .nullable()
    .optional()
    .transform((value) => (value === "" ? null : value)),
  price: z
    .number({ message: "Price must be a number" })
    .nonnegative("Price must be 0 or greater")
    .max(99999999.99, "Price is too large")
    .nullable()
    .optional(),
  sort_order: sortOrder.optional(),
});

export type CreateProductEditionInput = z.output<typeof createProductEditionSchema>;
export type UpdateProductEditionInput = z.output<typeof updateProductEditionSchema>;

// Name of the main product choice shown beside the editions. Empty -> null
// (displayed as "Standard").
export const mainEditionLabelSchema = z.object({
  product_id: z.string().uuid("Product ID must be a valid UUID"),
  label: z
    .string()
    .trim()
    .max(EDITION_NAME_MAX, `Name must be at most ${EDITION_NAME_MAX} characters`)
    .nullable()
    .optional()
    .transform((value) => (value ? value : null)),
});

export type MainEditionLabelInput = z.output<typeof mainEditionLabelSchema>;

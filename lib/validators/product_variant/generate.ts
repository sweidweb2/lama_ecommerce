import { z } from "zod";

// Admin "Add variants": every edition x color x size x material combination
// is created at once (combinations that already exist are skipped).

export const MAX_GENERATED_VARIANTS = 200;

const valueList = (label: string, max: number) =>
  z
    .array(
      z
        .string()
        .trim()
        .min(1, `${label} can't be empty`)
        .max(max, `${label} must be at most ${max} characters`),
    )
    .min(1, `Add at least one ${label.toLowerCase()}`)
    .max(50, `Too many ${label.toLowerCase()} values`);

export const generateProductVariantsSchema = z
  .object({
    product_id: z.string().uuid("Product ID must be a valid UUID"),
    /** Required (at least one) when the product has editions; checked by the service. */
    edition_ids: z.array(z.string().uuid("Edition ID must be a valid UUID")).max(100),
    colors: valueList("Color", 30),
    sizes: valueList("Size", 20),
    materials: valueList("Material", 100),
    quantity_stock: z
      .number({ message: "Stock must be a number" })
      .int("Stock quantity must be a whole number")
      .min(0, "Stock quantity must be 0 or greater")
      .max(100000, "Stock quantity is too large"),
    sku_prefix: z
      .string()
      .trim()
      .max(100, "SKU prefix must be at most 100 characters")
      .nullable()
      .optional()
      .transform((value) => (value ? value : null)),
  })
  .refine(
    (value) =>
      Math.max(1, value.edition_ids.length) *
        value.colors.length *
        value.sizes.length *
        value.materials.length <=
      MAX_GENERATED_VARIANTS,
    {
      message: `That's more than ${MAX_GENERATED_VARIANTS} variants at once. Add them in smaller groups.`,
      path: ["colors"],
    },
  );

export type GenerateProductVariantsInput = z.output<typeof generateProductVariantsSchema>;

import { z } from 'zod';

export const addProductImageSchema = z.object({
  product_id: z.string().uuid('Product ID must be a valid UUID'),
  /** Color the photo shows (empty = a general product photo). */
  color: z
    .string()
    .trim()
    .max(30, 'Color must be at most 30 characters')
    .nullable()
    .optional()
    .transform((value) => (value ? value : null)),
});

export type AddProductImageInput = z.infer<typeof addProductImageSchema>;

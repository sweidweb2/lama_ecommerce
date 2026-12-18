import { z } from "zod";
import { productBaseSchema } from "./base";
import { productVariantDraftSchema } from "@/lib/validators/product_variant/draft";
import {
  EDITION_DESCRIPTION_MAX,
  EDITION_NAME_MAX,
  FREE_EDITION_CONFIRM_MESSAGE,
} from "@/lib/validators/product_edition/base";
import { MAIN_EDITION_KEY, mainEditionLabel } from "@/lib/products/main-edition";

/** Most editions that can be defined while creating a product. */
export const CREATE_FORM_MAX_EDITIONS = 20;

function variantAttrKey(color: string, size: string, material: string): string {
  return `${color.trim().toLowerCase()}|${size.trim().toLowerCase()}|${material.trim().toLowerCase()}`;
}

function sameName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/**
 * An edition drafted in the create form. `key` is a temporary id chosen by
 * the form so variant rows can point at the edition before it exists.
 */
export const productEditionDraftSchema = z
  .object({
    key: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .refine((key) => key !== MAIN_EDITION_KEY, "Invalid edition key"),
    name: z
      .string()
      .trim()
      .min(1, "Edition name is required")
      .max(EDITION_NAME_MAX, `Edition name must be at most ${EDITION_NAME_MAX} characters`),
    description: z
      .string()
      .trim()
      .max(
        EDITION_DESCRIPTION_MAX,
        `Description must be at most ${EDITION_DESCRIPTION_MAX} characters`,
      )
      .nullable()
      .optional()
      .transform((value) => (value ? value : null)),
    price: z
      .number({ message: "Price must be a number" })
      .nonnegative("Price must be 0 or greater")
      .max(99999999.99, "Price is too large")
      .nullable()
      .optional()
      .transform((value) => (value === undefined ? null : value)),
    allow_free: z.boolean().optional(),
  })
  .refine((edition) => edition.price !== 0 || edition.allow_free === true, {
    message: FREE_EDITION_CONFIRM_MESSAGE,
    path: ["price"],
  });

export type ProductEditionDraft = z.output<typeof productEditionDraftSchema>;

/**
 * A variant row of the create form. With editions, `edition_keys` lists the
 * choices it is sold as (MAIN_EDITION_KEY and/or edition keys); one variant
 * is created per choice, like "Create Customized Product".
 */
const createFormVariantSchema = z
  .object({
    edition_keys: z.array(z.string().trim().min(1).max(64)).max(CREATE_FORM_MAX_EDITIONS + 1).optional().default([]),
  })
  .and(productVariantDraftSchema);

/**
 * Create product together with one or more variants, and optionally its
 * editions (admin create form).
 */
export const createProductWithVariantsSchema = productBaseSchema
  .extend({
    main_edition_label: z
      .string()
      .trim()
      .max(EDITION_NAME_MAX, `Name must be at most ${EDITION_NAME_MAX} characters`)
      .nullable()
      .optional()
      .transform((value) => (value ? value : null)),
    editions: z
      .array(productEditionDraftSchema)
      .max(CREATE_FORM_MAX_EDITIONS, `Add at most ${CREATE_FORM_MAX_EDITIONS} editions`)
      .optional()
      .default([]),
    variants: z
      .array(createFormVariantSchema)
      .min(1, "Add at least one product variant"),
  })
  .superRefine((data, ctx) => {
    const hasEditions = data.editions.length > 0;
    const mainName = mainEditionLabel(data.main_edition_label);

    // Editions: unique keys and names, none named like the main product.
    const seenKeys = new Set<string>();
    const seenNames: string[] = [];
    data.editions.forEach((edition, index) => {
      if (seenKeys.has(edition.key)) {
        ctx.addIssue({
          code: "custom",
          message: "Duplicate edition",
          path: ["editions", index, "name"],
        });
      }
      seenKeys.add(edition.key);

      if (sameName(edition.name, mainName)) {
        ctx.addIssue({
          code: "custom",
          message: `"${edition.name}" is already the name of the main product. Use another name.`,
          path: ["editions", index, "name"],
        });
      } else if (seenNames.some((name) => sameName(name, edition.name))) {
        ctx.addIssue({
          code: "custom",
          message: "Each edition needs a different name",
          path: ["editions", index, "name"],
        });
      }
      seenNames.push(edition.name);
    });

    const validChoices = new Set([MAIN_EDITION_KEY, ...seenKeys]);
    const seenAttrs = new Set<string>();
    const seenSkus = new Set<string>();

    data.variants.forEach((variant, index) => {
      const choices = Array.from(new Set(variant.edition_keys));
      if (hasEditions) {
        if (choices.length === 0) {
          ctx.addIssue({
            code: "custom",
            message: "Choose at least one option",
            path: ["variants", index, "edition_keys"],
          });
        } else if (choices.some((key) => !validChoices.has(key))) {
          ctx.addIssue({
            code: "custom",
            message: "Choose options from the editions above",
            path: ["variants", index, "edition_keys"],
          });
        }
      } else if (choices.some((key) => key !== MAIN_EDITION_KEY)) {
        ctx.addIssue({
          code: "custom",
          message: "Add the edition above before choosing it",
          path: ["variants", index, "edition_keys"],
        });
      }

      // The same color/size/material may exist once per choice.
      const attrKey = variantAttrKey(variant.color, variant.size, variant.material);
      const rowChoices = hasEditions && choices.length > 0 ? choices : [MAIN_EDITION_KEY];
      const clash = rowChoices.some((choice) => seenAttrs.has(`${choice}|${attrKey}`));
      if (clash) {
        ctx.addIssue({
          code: "custom",
          message: hasEditions
            ? "Duplicate variant: this color, size, and material is already in one of these options"
            : "Duplicate variant: color, size, and material must be unique",
          path: ["variants", index, "color"],
        });
      } else {
        rowChoices.forEach((choice) => seenAttrs.add(`${choice}|${attrKey}`));
      }

      const sku = variant.sku_variant?.trim();
      if (sku) {
        const skuKey = sku.toUpperCase();
        if (seenSkus.has(skuKey)) {
          ctx.addIssue({
            code: "custom",
            message: "Duplicate variant SKU in this form",
            path: ["variants", index, "sku_variant"],
          });
        } else {
          seenSkus.add(skuKey);
        }
      }
    });
  });

export type CreateProductWithVariantsInput = z.infer<
  typeof createProductWithVariantsSchema
>;
export type CreateProductWithVariantsSchemaInput = z.input<
  typeof createProductWithVariantsSchema
>;

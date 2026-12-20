import { getColorDisplayName } from "@/lib/colors/color-match";
import { editionSkuCode } from "@/lib/products/edition-sku";

export interface VariantCombination {
  edition_id: string | null;
  color: string;
  size: string;
  material: string;
}

type ComboLike = {
  edition_id?: string | null;
  color?: string | null;
  size?: string | null;
  material?: string | null;
};

/** Identity of a variant inside its product (same rule as the unique index). */
export function variantComboKey(variant: ComboLike): string {
  return [
    variant.edition_id ?? "",
    variant.color ?? "",
    variant.size ?? "",
    variant.material ?? "",
  ].join("\u0000");
}

/** Trimmed, non-empty, first spelling wins (case-insensitive). */
export function uniqueValues(values: ReadonlyArray<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of values) {
    const value = typeof raw === "string" ? raw.trim() : "";
    if (!value) continue;
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(value);
  }
  return result;
}

/**
 * Every edition x color x size x material combination, in that order.
 * `editionIds` is [null] for a product without editions.
 */
export function buildVariantCombinations(input: {
  editionIds: ReadonlyArray<string | null>;
  colors: ReadonlyArray<string>;
  sizes: ReadonlyArray<string>;
  materials: ReadonlyArray<string>;
}): VariantCombination[] {
  const combos: VariantCombination[] = [];
  for (const edition_id of input.editionIds) {
    for (const color of input.colors) {
      for (const size of input.sizes) {
        for (const material of input.materials) {
          combos.push({ edition_id, color, size, material });
        }
      }
    }
  }
  return combos;
}

/**
 * SKU for a generated variant: the prefix followed by a short code for each
 * part, e.g. "TS" + Copy A / #EF4444 / M / Cotton -> "TS-COPY-A-RED-M-COTTON".
 * Returns null without a prefix. Max length matches the validator (255).
 */
export function generatedVariantSku(
  prefix: string | null | undefined,
  parts: { editionCode?: string | null; color: string; size: string; material: string },
): string | null {
  const base = prefix?.trim() ?? "";
  if (!base) return null;
  const codes = [
    parts.editionCode ?? null,
    editionSkuCode(getColorDisplayName(parts.color)),
    editionSkuCode(parts.size),
    editionSkuCode(parts.material),
  ].filter((code): code is string => Boolean(code) && code !== "ED");
  return [base, ...codes].join("-").slice(0, 255);
}

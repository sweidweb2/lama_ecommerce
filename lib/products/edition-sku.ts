/**
 * Short SKU code for an edition name: "Copy A" -> "COPY-A", "Original" -> "ORIGINAL".
 * Falls back to "ED" when the name has no letters or digits.
 */
export function editionSkuCode(editionName: string): string {
  const code = editionName
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 20)
    .replace(/-+$/g, "");
  return code || "ED";
}

/** The name gave no letters or digits of its own (e.g. an Arabic name). */
function hasOwnCode(editionName: string): boolean {
  return editionSkuCode(editionName) !== "ED" || /^\W*ed\W*$/i.test(editionName);
}

/**
 * SKU code of every edition of a product, keyed by edition id. Each code is
 * unique within the product and stable (it does not depend on which editions
 * are picked in the form):
 *
 *   - the code of the name ("Copy A" -> "COPY-A") when it is unique;
 *   - otherwise ED + the edition's position (1-based, display order), e.g.
 *     "ED2", for names without Latin letters or digits ("نسخة أ") and for
 *     names that give the same code ("Copy A" / "Copy-A").
 */
export function editionSkuCodes(
  editions: ReadonlyArray<{ id: string; name: string }>,
): Map<string, string> {
  const natural = editions.map((edition) =>
    hasOwnCode(edition.name) ? editionSkuCode(edition.name) : null,
  );
  const counts = new Map<string, number>();
  for (const code of natural) {
    if (code) counts.set(code, (counts.get(code) ?? 0) + 1);
  }

  const codes = new Map<string, string>();
  const used = new Set<string>();
  // Unique natural codes first, so a fallback never takes one of them.
  editions.forEach((edition, index) => {
    const code = natural[index];
    if (code && counts.get(code) === 1) {
      codes.set(edition.id, code);
      used.add(code);
    }
  });
  editions.forEach((edition, index) => {
    if (codes.has(edition.id)) return;
    let position = index + 1;
    let code = `ED${position}`;
    while (used.has(code)) {
      position += editions.length;
      code = `ED${position}`;
    }
    codes.set(edition.id, code);
    used.add(code);
  });
  return codes;
}

/**
 * SKU for a variant created for several editions at once: each copy gets the
 * edition code as a suffix so SKUs stay unique. A single edition keeps the
 * SKU exactly as typed. Max length matches the variant validator (255).
 * Pass `code` (from editionSkuCodes) to use the product-wide unique code.
 */
export function skuForEdition(
  baseSku: string | null | undefined,
  editionName: string,
  editionCount: number,
  code?: string,
): string | null {
  const sku = baseSku?.trim() ?? "";
  if (!sku) return null;
  if (editionCount <= 1) return sku;
  const suffix = `-${code ?? editionSkuCode(editionName)}`;
  return `${sku.slice(0, 255 - suffix.length)}${suffix}`;
}

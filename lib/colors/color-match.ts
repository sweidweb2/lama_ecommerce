/**
 * Name a HEX color with the internal color dictionary.
 *
 * How it works:
 * 1. Every dictionary anchor is converted once to OKLab, a perceptual color
 *    space where straight-line distance tracks how different two colors look.
 * 2. A HEX value is converted to OKLab and matched to the nearest anchor.
 *    Lightness counts a bit less than hue/chroma, so a lighter or darker
 *    shade of blue still lands on a blue name.
 * 3. Near-gray inputs (very low chroma) only consider neutral names, so a
 *    slightly tinted gray isn't called "Slate Blue" or "Lavender".
 * Results are cached per HEX.
 *
 * The original HEX is never changed; this only produces a display label.
 */
import {
  COLOR_DICTIONARY,
  type ColorDictionaryEntry,
  type ColorFamily,
} from "@/lib/colors/color-dictionary";

export interface ColorMatch {
  /** Display name, e.g. "Navy Blue". */
  name: string;
  /** Base family, e.g. "Blue". */
  family: ColorFamily;
  /** Normalized input, "#RRGGBB". */
  hex: string;
  /** Perceptual distance to the matched anchor (0 = exact anchor). */
  distance: number;
}

type Lab = { L: number; a: number; b: number };

/** Below this OKLab chroma a color reads as gray/white/black. */
const NEUTRAL_CHROMA = 0.025;
/** Lightness weight: < 1 lets shades of one hue stay in that hue's names. */
const LIGHTNESS_WEIGHT = 0.6;
const CACHE_LIMIT = 500;

/** "#abc", "abc", "#AABBCC", "#AABBCCFF" → "#AABBCC"; anything else → null. */
export function normalizeHex(value: string): string | null {
  const raw = value.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]+$/.test(raw)) return null;
  let hex: string;
  if (raw.length === 3 || raw.length === 4) {
    hex = raw
      .slice(0, 3)
      .split("")
      .map((c) => c + c)
      .join("");
  } else if (raw.length === 6 || raw.length === 8) {
    hex = raw.slice(0, 6);
  } else {
    return null;
  }
  return `#${hex.toUpperCase()}`;
}

function srgbToLinear(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** sRGB "#RRGGBB" → OKLab (Björn Ottosson, 2020). */
export function hexToOklab(hex: string): Lab {
  const r = srgbToLinear(parseInt(hex.slice(1, 3), 16));
  const g = srgbToLinear(parseInt(hex.slice(3, 5), 16));
  const b = srgbToLinear(parseInt(hex.slice(5, 7), 16));

  const l = Math.cbrt(0.4122214708 * r + 0.5363137922 * g + 0.0514655047 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);

  return {
    L: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  };
}

function chroma(lab: Lab): number {
  return Math.hypot(lab.a, lab.b);
}

function distance(x: Lab, y: Lab): number {
  const dL = (x.L - y.L) * LIGHTNESS_WEIGHT;
  return Math.hypot(dL, x.a - y.a, x.b - y.b);
}

type Anchor = { lab: Lab; entry: ColorDictionaryEntry; neutral: boolean };

let anchors: Anchor[] | null = null;

/** Precompute anchors once (lazily, so importing the module is free). */
function getAnchors(): Anchor[] {
  if (!anchors) {
    anchors = COLOR_DICTIONARY.flatMap((entry) =>
      entry.anchors.map((anchorHex) => ({
        lab: hexToOklab(normalizeHex(anchorHex)!),
        entry,
        neutral: entry.family === "Neutral",
      })),
    );
  }
  return anchors;
}

const cache = new Map<string, ColorMatch>();

/**
 * Closest dictionary name for a HEX color, or null if the value isn't a
 * valid HEX (e.g. a legacy color name stored as text).
 */
export function matchColor(value: string): ColorMatch | null {
  const hex = normalizeHex(value);
  if (!hex) return null;

  const cached = cache.get(hex);
  if (cached) return cached;

  const lab = hexToOklab(hex);
  const isNeutral = chroma(lab) < NEUTRAL_CHROMA;

  let best: Anchor | null = null;
  let bestDistance = Infinity;
  for (const anchor of getAnchors()) {
    if (isNeutral && !anchor.neutral) continue;
    const d = distance(lab, anchor.lab);
    if (d < bestDistance) {
      bestDistance = d;
      best = anchor;
    }
  }

  // Dictionary always has neutrals, so best is set.
  const result: ColorMatch = {
    name: best!.entry.name,
    family: best!.entry.family,
    hex,
    distance: bestDistance,
  };

  if (cache.size >= CACHE_LIMIT) cache.clear();
  cache.set(hex, result);
  return result;
}

/**
 * Shopper-facing label for a stored product color.
 * HEX values get a dictionary name; anything else (legacy text names such as
 * "Red") is shown as stored.
 */
export function getColorDisplayName(value: string): string {
  return matchColor(value)?.name ?? value.trim();
}

/** True for light colors that need a dark outline / check mark on top. */
export function isLightColor(value: string): boolean {
  const hex = normalizeHex(value);
  if (!hex) return false;
  return hexToOklab(hex).L > 0.75;
}

/** Common spellings that differ from dictionary names. */
const NAME_ALIASES: Record<string, string> = {
  grey: "gray",
  "light grey": "light gray",
  navy: "navy blue",
  sky: "sky blue",
};

let nameToHex: Map<string, string> | null = null;

/**
 * Representative HEX for a color NAME (e.g. legacy variants stored as "Tan"),
 * or null when the name isn't in the dictionary. Uses the entry's first anchor.
 */
export function colorNameToHex(name: string): string | null {
  if (!nameToHex) {
    nameToHex = new Map(
      COLOR_DICTIONARY.map((entry) => [
        entry.name.toLowerCase(),
        normalizeHex(entry.anchors[0])!,
      ]),
    );
  }
  const key = name.trim().toLowerCase();
  return nameToHex.get(NAME_ALIASES[key] ?? key) ?? null;
}


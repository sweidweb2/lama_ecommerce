/**
 * Internal color dictionary: user-friendly names for product colors.
 *
 * Each entry is one color NAME in a broader FAMILY, with a few reference
 * shades ("anchors") spread across light / mid / dark tones. A HEX value is
 * named by finding the perceptually closest anchor (see color-match.ts), so
 * any shade in between resolves to the right name without listing every HEX.
 *
 * To extend: add anchors to an existing entry to widen its range, or add a
 * new entry. Keep anchors realistic for apparel/product colors.
 *
 * Every hex in lib/constants/color-palette.ts (the admin color picker) is
 * included as an anchor, so palette colors always get a stable name.
 */

export const COLOR_FAMILIES = [
  "Neutral",
  "Red",
  "Pink",
  "Orange",
  "Yellow",
  "Brown",
  "Green",
  "Blue",
  "Purple",
] as const;

export type ColorFamily = (typeof COLOR_FAMILIES)[number];

export interface ColorDictionaryEntry {
  /** Name shown to shoppers, e.g. "Navy Blue". */
  name: string;
  /** Base color family, e.g. "Blue". */
  family: ColorFamily;
  /** Reference shades (#RRGGBB) that define this name's range. */
  anchors: readonly string[];
}

export const COLOR_DICTIONARY: readonly ColorDictionaryEntry[] = [
  // ── Neutrals ──────────────────────────────────────────────
  { name: "Black", family: "Neutral", anchors: ["#000000", "#0A0A0A", "#141414", "#1C1C1C"] },
  { name: "Charcoal", family: "Neutral", anchors: ["#2B2B2B", "#36454F", "#333333", "#3F3F46"] },
  { name: "Gray", family: "Neutral", anchors: ["#555555", "#6B7280", "#808080", "#71717A", "#8E8E8E"] },
  { name: "Slate", family: "Neutral", anchors: ["#64748B", "#475569", "#708090", "#94A3B8"] },
  { name: "Silver", family: "Neutral", anchors: ["#A9A9A9", "#B8B8B8", "#C0C0C0", "#D1D5DB"] },
  { name: "Light Gray", family: "Neutral", anchors: ["#DCDCDC", "#E5E7EB", "#E0E0E0"] },
  { name: "White", family: "Neutral", anchors: ["#FFFFFF", "#FAFAFA", "#F5F5F5", "#F8F8FF"] },
  { name: "Ivory", family: "Neutral", anchors: ["#FFFFF0", "#FFFAF0", "#FAF9F6", "#F8F4E9"] },
  { name: "Cream", family: "Neutral", anchors: ["#FFFDD0", "#FFF8DC", "#F3E5AB", "#FDF5C9"] },
  { name: "Beige", family: "Neutral", anchors: ["#F5F5DC", "#E8DCC4", "#D9C7A7", "#EEE0C9"] },
  { name: "Taupe", family: "Neutral", anchors: ["#8B8589", "#483C32", "#7C6E65", "#A39B92"] },

  // ── Reds ──────────────────────────────────────────────────
  { name: "Red", family: "Red", anchors: ["#FF0000", "#EF4444", "#E53935", "#DC2626", "#D32F2F", "#CD5C5C"] },
  { name: "Crimson", family: "Red", anchors: ["#DC143C", "#C8102E", "#B91C3C"] },
  { name: "Dark Red", family: "Red", anchors: ["#8B0000", "#991B1B", "#A51C1C", "#7F1D1D"] },
  { name: "Maroon", family: "Red", anchors: ["#800000", "#6B0F1A", "#5C0A0A"] },
  { name: "Burgundy", family: "Red", anchors: ["#800020", "#6D071A", "#722F37", "#5A1A2B"] },
  { name: "Coral", family: "Red", anchors: ["#FF7F50", "#F88379", "#FF6F61", "#F87171"] },
  { name: "Salmon", family: "Red", anchors: ["#FA8072", "#E9967A", "#FFA07A", "#F4A6A0"] },

  // ── Pinks ─────────────────────────────────────────────────
  { name: "Pink", family: "Pink", anchors: ["#FFC0CB", "#F9A8D4", "#F472B6", "#EC4899", "#FFB6C1"] },
  { name: "Light Pink", family: "Pink", anchors: ["#FDE2E4", "#FCE7F3", "#FBCFE8", "#F8D7DA"] },
  { name: "Blush", family: "Pink", anchors: ["#DE5D83", "#E8A0A8", "#D8A7B1", "#F4C2C2"] },
  { name: "Hot Pink", family: "Pink", anchors: ["#FF69B4", "#FF1493", "#DB2777"] },
  { name: "Rose", family: "Pink", anchors: ["#F43F5E", "#E11D48", "#FF007F", "#C21E56"] },
  { name: "Magenta", family: "Pink", anchors: ["#FF00FF", "#C026D3", "#D946EF", "#C71585"] },

  // ── Oranges ───────────────────────────────────────────────
  { name: "Orange", family: "Orange", anchors: ["#FFA500", "#F97316", "#FF8C00", "#EA580C", "#FB923C"] },
  { name: "Burnt Orange", family: "Orange", anchors: ["#CC5500", "#C2410C", "#BF5700", "#9A3412", "#D2691E"] },
  { name: "Peach", family: "Orange", anchors: ["#FFE5B4", "#FFDAB9", "#FFCBA4", "#FDBA74"] },

  // ── Yellows ───────────────────────────────────────────────
  { name: "Yellow", family: "Yellow", anchors: ["#FFFF00", "#FACC15", "#FFEB3B", "#FDE047", "#EAB308", "#F59E0B"] },
  { name: "Light Yellow", family: "Yellow", anchors: ["#FFFFE0", "#FEF9C3", "#FFF59D", "#FEF08A"] },
  { name: "Amber", family: "Yellow", anchors: ["#FFBF00", "#FBBF24", "#D97706"] },
  { name: "Gold", family: "Yellow", anchors: ["#FFD700", "#FCD34D", "#D4AF37", "#CFB53B"] },
  { name: "Mustard", family: "Yellow", anchors: ["#FFDB58", "#E1AD01", "#C9A227", "#B8860B"] },

  // ── Browns ────────────────────────────────────────────────
  { name: "Brown", family: "Brown", anchors: ["#8B4513", "#92400E", "#964B00", "#A0522D"] },
  { name: "Dark Brown", family: "Brown", anchors: ["#5C4033", "#4B2E2A", "#3E2723", "#654321"] },
  { name: "Chocolate", family: "Brown", anchors: ["#7B3F00", "#5D3A1A", "#6F4E37"] },
  { name: "Tan", family: "Brown", anchors: ["#D2B48C", "#B5916B", "#D2A679", "#C4A484"] },
  { name: "Khaki", family: "Brown", anchors: ["#C3B091", "#BDB76B", "#A89F80", "#D2C29D"] },
  { name: "Camel", family: "Brown", anchors: ["#C19A6B", "#B5835A", "#A67B5B", "#C68E4E"] },
  { name: "Rust", family: "Brown", anchors: ["#B7410E", "#A0401F", "#8B3103", "#B04A1F"] },

  // ── Greens ────────────────────────────────────────────────
  { name: "Green", family: "Green", anchors: ["#008000", "#10B981", "#22C55E", "#16A34A", "#4CAF50"] },
  { name: "Dark Green", family: "Green", anchors: ["#006400", "#14532D", "#166534", "#0B3D2E"] },
  { name: "Forest Green", family: "Green", anchors: ["#228B22", "#2E7D32", "#1B5E20"] },
  { name: "Emerald", family: "Green", anchors: ["#059669", "#50C878", "#047857", "#009B77"] },
  { name: "Olive", family: "Green", anchors: ["#808000", "#6B8E23", "#556B2F", "#708238"] },
  { name: "Lime", family: "Green", anchors: ["#84CC16", "#32CD32", "#A3E635", "#BFFF00", "#00FF00"] },
  { name: "Mint", family: "Green", anchors: ["#98FF98", "#A7F3D0", "#AAF0D1", "#BDFCC9"] },
  { name: "Sage", family: "Green", anchors: ["#9CAF88", "#B2AC88", "#8A9A5B", "#A3B18A"] },

  // ── Blues ─────────────────────────────────────────────────
  { name: "Blue", family: "Blue", anchors: ["#0000FF", "#3B82F6", "#2563EB", "#1E88E5", "#1D4ED8"] },
  { name: "Navy Blue", family: "Blue", anchors: ["#000080", "#1E3A8A", "#14213D", "#172554", "#0A1F44"] },
  { name: "Royal Blue", family: "Blue", anchors: ["#4169E1", "#2B4EC2", "#1E40AF"] },
  { name: "Light Blue", family: "Blue", anchors: ["#ADD8E6", "#93C5FD", "#BFDBFE", "#B0E0E6"] },
  { name: "Sky Blue", family: "Blue", anchors: ["#0EA5E9", "#87CEEB", "#38BDF8", "#7DD3FC"] },
  { name: "Denim", family: "Blue", anchors: ["#1560BD", "#3B5B92", "#4A6FA5", "#5B7DB1"] },
  { name: "Steel Blue", family: "Blue", anchors: ["#4682B4", "#5A7D9A", "#6C8EAD"] },
  { name: "Cyan", family: "Blue", anchors: ["#00FFFF", "#06B6D4", "#22D3EE", "#00BCD4"] },
  { name: "Turquoise", family: "Blue", anchors: ["#40E0D0", "#2DD4BF", "#48D1CC", "#30D5C8"] },
  { name: "Teal", family: "Blue", anchors: ["#008080", "#14B8A6", "#0F766E", "#008B8B", "#0F4C5C", "#134E4A"] },

  // ── Purples ───────────────────────────────────────────────
  { name: "Purple", family: "Purple", anchors: ["#800080", "#8B5CF6", "#7C3AED", "#9333EA", "#6A0DAD"] },
  { name: "Violet", family: "Purple", anchors: ["#A855F7", "#8F00FF", "#EE82EE", "#C084FC"] },
  { name: "Indigo", family: "Purple", anchors: ["#4B0082", "#4F46E5", "#4338CA", "#3730A3"] },
  { name: "Lavender", family: "Purple", anchors: ["#E6E6FA", "#C4B5FD", "#DDD6FE", "#B57EDC"] },
  { name: "Lilac", family: "Purple", anchors: ["#C8A2C8", "#DCD0FF", "#B696D7", "#CDA4DE"] },
  { name: "Plum", family: "Purple", anchors: ["#8E4585", "#6B2D5C", "#701C4D", "#5B2C6F"] },
  { name: "Eggplant", family: "Purple", anchors: ["#311432", "#3B0A45", "#2E1A47", "#301934"] },
];

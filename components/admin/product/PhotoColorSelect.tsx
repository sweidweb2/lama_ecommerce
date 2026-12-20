'use client'

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { getColorSwatch } from "@/lib/constants/color-palette"
import { displayColorName } from "@/lib/products/variant-label"

const ALL_COLORS = "__all__"

interface PhotoColorSelectProps {
  id?: string
  /** Colors of the product's variants. */
  colors: string[]
  /** Selected color, or null for "All colors" (a general photo). */
  value: string | null
  onChange: (color: string | null) => void
  disabled?: boolean
}

/**
 * "Shown for" picker of a product photo: all colors (a general photo), or
 * one color of the product, so it shows for every variant of that color.
 */
export function PhotoColorSelect({ id, colors, value, onChange, disabled }: PhotoColorSelectProps) {
  // A photo may point at a color no variant uses any more; keep it listed.
  const options = value && !colors.includes(value) ? [...colors, value] : colors
  return (
    <Select
      value={value ?? ALL_COLORS}
      onValueChange={(next) => onChange(next === ALL_COLORS ? null : next)}
      disabled={disabled}
    >
      <SelectTrigger id={id} className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL_COLORS}>All colors (general photo)</SelectItem>
        {options.map((color) => (
          <SelectItem key={color} value={color}>
            <span className="flex items-center gap-2">
              <span
                className="h-3.5 w-3.5 rounded-full border"
                style={{ backgroundColor: getColorSwatch(color) }}
                aria-hidden="true"
              />
              {displayColorName(color)}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

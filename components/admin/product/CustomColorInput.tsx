'use client'

import { useEffect, useId, useMemo, useRef, useState } from "react"
import { Check, ChevronDown, Search } from "lucide-react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { cn } from "@/lib/utils"
import { findColorNameByHex, searchColorNames } from "@/lib/colors/color-names"

type Mode = "hex" | "words"

interface CustomColorInputProps {
  /** Current custom color as uppercase "#RRGGBB" (or partial while typing), "" when none. */
  value: string
  /** Called with the new custom color; "" clears it. */
  onChange: (hex: string) => void
  /** Opens the visual color picker (the swatch button in Hex mode). */
  onOpenPicker: () => void
}

/**
 * "Or enter custom color" field with a Hex / Words toggle.
 * Hex: the original hex text input + swatch that opens the picker.
 * Words: a searchable dropdown over the color-name library; choosing a name
 * sets its HEX, so the stored value is always a HEX like before.
 */
export function CustomColorInput({ value, onChange, onOpenPicker }: CustomColorInputProps) {
  const [mode, setMode] = useState<Mode>("hex")
  const [query, setQuery] = useState("")
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const containerRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const inputId = useId()
  const listId = useId()

  // Remember the exact name picked (several names can share one HEX).
  const [picked, setPicked] = useState<{ name: string; hex: string } | null>(null)
  const selectedName =
    picked && picked.hex === value
      ? picked.name
      : value.length === 7
        ? findColorNameByHex(value)
        : null
  const results = useMemo(() => searchColorNames(query, 60), [query])

  // Palette click clears the custom color: clear the search text too.
  const [prevValue, setPrevValue] = useState(value)
  if (value !== prevValue) {
    setPrevValue(value)
    if (!value) setQuery("")
  }

  // Close the dropdown on outside click.
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener("mousedown", onDown)
    return () => document.removeEventListener("mousedown", onDown)
  }, [open])

  // Keep the highlighted option visible while using the arrow keys.
  useEffect(() => {
    if (!open) return
    const el = listRef.current?.children[activeIndex] as HTMLElement | undefined
    el?.scrollIntoView({ block: "nearest" })
  }, [activeIndex, open])

  const switchMode = (next: Mode) => {
    setMode(next)
    setOpen(false)
    setQuery(next === "words" ? selectedName ?? "" : "")
  }

  const pick = (hex: string, name: string) => {
    setPicked({ name, hex })
    onChange(hex)
    setQuery(name)
    setOpen(false)
  }

  const onHexChange = (raw: string) => {
    let next = raw.trim()
    if (next && !next.startsWith("#")) next = "#" + next
    if (next === "" || /^#[0-9A-Fa-f]{0,6}$/.test(next)) onChange(next.toUpperCase())
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault()
      setOpen(true)
      setActiveIndex((i) => Math.min(i + 1, results.length - 1))
    } else if (e.key === "ArrowUp") {
      e.preventDefault()
      setActiveIndex((i) => Math.max(i - 1, 0))
    } else if (e.key === "Enter") {
      // Never submit the surrounding form from this field.
      e.preventDefault()
      const hit = results[activeIndex]
      if (open && hit) pick(hit.hex, hit.name)
    } else if (e.key === "Escape" && open) {
      e.preventDefault()
      e.stopPropagation()
      setOpen(false)
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor={inputId} className="text-xs text-muted-foreground">
          {mode === "hex" ? "Or enter custom hex color" : "Or search a color by name"}
        </Label>
        <div
          role="radiogroup"
          aria-label="Custom color input mode"
          className="inline-flex rounded-full border border-border bg-muted p-0.5 text-xs"
        >
          {(["hex", "words"] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              onClick={() => switchMode(m)}
              className={cn(
                "rounded-full px-3 py-1 font-medium transition-colors",
                mode === m
                  ? "bg-background text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {m === "hex" ? "Hex" : "Words"}
            </button>
          ))}
        </div>
      </div>

      {mode === "hex" ? (
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenPicker}
            className="w-10 h-10 rounded-md border-2 border-border shrink-0 cursor-pointer hover:border-primary/50 transition-colors"
            style={{ backgroundColor: value || "#ffffff" }}
            title="Click to open color picker"
          />
          <Input
            id={inputId}
            type="text"
            value={value}
            onChange={(e) => onHexChange(e.target.value)}
            placeholder="#000000"
            className="font-mono"
            maxLength={7}
          />
        </div>
      ) : (
        <div ref={containerRef} className="relative flex items-center gap-2">
          <div
            className="w-10 h-10 rounded-md border-2 border-border shrink-0"
            style={{ backgroundColor: value.length === 7 ? value : "#ffffff" }}
            aria-hidden
          />
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id={inputId}
              type="text"
              role="combobox"
              aria-expanded={open}
              aria-controls={listId}
              aria-autocomplete="list"
              autoComplete="off"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value)
                setActiveIndex(0)
                setOpen(true)
              }}
              onFocus={() => setOpen(true)}
              onKeyDown={onKeyDown}
              placeholder="Type a color, e.g. navy, sage, burgundy…"
              className="pl-9 pr-9"
            />
            <button
              type="button"
              tabIndex={-1}
              aria-label="Show colors"
              onClick={() => setOpen((o) => !o)}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
            >
              <ChevronDown className="h-4 w-4" />
            </button>

            {open && (
              <ul
                ref={listRef}
                id={listId}
                role="listbox"
                className="absolute left-0 right-0 top-full z-50 mt-1 max-h-60 overflow-y-auto rounded-md border border-border bg-popover p-1 text-sm shadow-lg"
              >
                {results.length === 0 ? (
                  <li className="px-3 py-2 text-muted-foreground">No color named “{query}”</li>
                ) : (
                  results.map((color, i) => {
                    const selected = color.name === selectedName
                    return (
                      <li
                        key={color.name}
                        role="option"
                        aria-selected={selected}
                        onMouseDown={(e) => e.preventDefault()}
                        onMouseEnter={() => setActiveIndex(i)}
                        onClick={() => pick(color.hex, color.name)}
                        className={cn(
                          "flex cursor-pointer items-center gap-3 rounded px-2 py-1.5",
                          i === activeIndex && "bg-accent text-accent-foreground",
                        )}
                      >
                        <span
                          className="h-5 w-5 shrink-0 rounded-full border border-border"
                          style={{ backgroundColor: color.hex }}
                        />
                        <span className="flex-1 truncate">{color.name}</span>
                        <span className="font-mono text-xs text-muted-foreground">{color.hex}</span>
                        {selected && <Check className="h-4 w-4 text-primary" />}
                      </li>
                    )
                  })
                )}
              </ul>
            )}
          </div>
        </div>
      )}

      {value && (
        <p className="text-xs text-muted-foreground">
          Custom color:{" "}
          {selectedName && <span className="font-medium">{selectedName} · </span>}
          <span className="font-medium font-mono">{value}</span>
        </p>
      )}
    </div>
  )
}

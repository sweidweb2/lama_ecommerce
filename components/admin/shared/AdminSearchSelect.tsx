"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, Loader2, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export type AdminSearchOption = { id: string; name: string };

interface AdminSearchSelectProps {
  id?: string;
  /** Selected option id ("" when nothing is picked). */
  value: string;
  /** Label of the selected option, shown when the list is closed. */
  valueLabel: string;
  onChange: (option: AdminSearchOption | null) => void;
  /** Loads matching options; called on open and as the admin types. */
  search: (query: string) => Promise<AdminSearchOption[]>;
  placeholder: string;
  searchPlaceholder?: string;
  /** Extra first entry (e.g. "Guest / Anonymous"); picking it calls onChange(null). */
  noneLabel?: string;
}

const SEARCH_DEBOUNCE_MS = 250;

/**
 * Dropdown that searches on the server instead of shipping every option to
 * the page. Renders inline (no portal) so it works inside admin dialogs.
 */
export function AdminSearchSelect({
  id,
  value,
  valueLabel,
  onChange,
  search,
  placeholder,
  searchPlaceholder = "Type to search…",
  noneLabel,
}: AdminSearchSelectProps) {
  const listId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const requestRef = useRef(0);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<AdminSearchOption[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  // Search when open; debounce typing; ignore out-of-order responses.
  useEffect(() => {
    if (!open) return;
    const requestId = ++requestRef.current;
    const timer = setTimeout(async () => {
      setIsLoading(true);
      try {
        const results = await search(query);
        if (requestRef.current === requestId) setOptions(results);
      } catch {
        if (requestRef.current === requestId) setOptions([]);
      } finally {
        if (requestRef.current === requestId) setIsLoading(false);
      }
    }, query ? SEARCH_DEBOUNCE_MS : 0);
    return () => clearTimeout(timer);
  }, [open, query, search]);

  // Close when clicking outside.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  const pick = (option: AdminSearchOption | null) => {
    onChange(option);
    setOpen(false);
    setQuery("");
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        id={id}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((prev) => !prev)}
        className={cn(
          "flex h-9 w-full items-center justify-between gap-2 rounded-md border border-input bg-transparent px-3 py-2 text-left text-sm shadow-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
          !valueLabel && "text-muted-foreground",
        )}
      >
        <span className="truncate">{valueLabel || placeholder}</span>
        <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
      </button>

      {open && (
        <div className="absolute z-50 mt-1 w-full rounded-md border bg-popover p-2 text-popover-foreground shadow-md">
          <div className="relative">
            <Input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.stopPropagation();
                  setOpen(false);
                }
              }}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              className="h-8 pr-8"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                aria-label="Clear search"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <ul id={listId} role="listbox" className="mt-2 max-h-60 overflow-y-auto">
            {noneLabel && (
              <li>
                <button
                  type="button"
                  role="option"
                  aria-selected={!value}
                  onClick={() => pick(null)}
                  className="w-full rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent"
                >
                  {noneLabel}
                </button>
              </li>
            )}
            {options.map((option) => (
              <li key={option.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={option.id === value}
                  onClick={() => pick(option)}
                  className={cn(
                    "w-full truncate rounded-sm px-2 py-1.5 text-left text-sm hover:bg-accent",
                    option.id === value && "bg-accent font-medium",
                  )}
                >
                  {option.name}
                </button>
              </li>
            ))}
            {isLoading && (
              <li className="flex items-center gap-2 px-2 py-1.5 text-sm text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Searching…
              </li>
            )}
            {!isLoading && options.length === 0 && (
              <li className="px-2 py-1.5 text-sm text-muted-foreground">
                No matches
              </li>
            )}
          </ul>
          {!isLoading && options.length >= 20 && (
            <p className="mt-1 px-2 text-xs text-muted-foreground">
              Showing the first 20. Type to narrow it down.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

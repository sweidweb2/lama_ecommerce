"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Plus, Trash2 } from "lucide-react";
import { formatPrice } from "@/lib/utils";
import { DEFAULT_MAIN_EDITION_LABEL } from "@/lib/products/main-edition";
import { EDITION_NAME_MAX } from "@/lib/validators/product_edition/base";
import { CREATE_FORM_MAX_EDITIONS } from "@/lib/validators/product/create_with_variants";

export type EditionDraftRow = {
  key: string;
  name: string;
  description: string;
  price: string;
  allowFree: boolean;
};

export type EditionFieldErrors = Partial<Record<"name" | "description" | "price", string>>;

export function createEmptyEditionDraft(): EditionDraftRow {
  return {
    key:
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? `ed-${crypto.randomUUID()}`
        : `ed-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    name: "",
    description: "",
    price: "",
    allowFree: false,
  };
}

interface EditionsDraftSectionProps {
  editions: EditionDraftRow[];
  mainLabel: string;
  productPrice: number;
  errorsByIndex: Record<number, EditionFieldErrors>;
  mainLabelError?: string;
  disabled?: boolean;
  onEditionsChange: (editions: EditionDraftRow[]) => void;
  onMainLabelChange: (label: string) => void;
}

/**
 * Optional editions while creating a product (e.g. "Original" / "Copy A").
 * Each edition is its own choice with its own price; variant rows below pick
 * which choices they are sold as.
 */
export function EditionsDraftSection({
  editions,
  mainLabel,
  productPrice,
  errorsByIndex,
  mainLabelError,
  disabled = false,
  onEditionsChange,
  onMainLabelChange,
}: EditionsDraftSectionProps) {
  const updateRow = (index: number, patch: Partial<EditionDraftRow>) => {
    if (disabled) return;
    onEditionsChange(
      editions.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    );
  };

  const addRow = () => {
    if (disabled || editions.length >= CREATE_FORM_MAX_EDITIONS) return;
    onEditionsChange([...editions, createEmptyEditionDraft()]);
  };

  const removeRow = (index: number) => {
    if (disabled) return;
    onEditionsChange(editions.filter((_, i) => i !== index));
  };

  return (
    <div className="rounded-lg border bg-card p-6 shadow-sm space-y-4" data-testid="create-product-editions">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Editions</h2>
          <p className="text-sm text-muted-foreground">
            Optional. Sell the product in more than one version, e.g. Original and Copy A, each
            with its own price. Without editions, every variant is sold at the product price.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={addRow}
          disabled={disabled || editions.length >= CREATE_FORM_MAX_EDITIONS}
        >
          <Plus className="mr-2 h-4 w-4" />
          Add edition
        </Button>
      </div>

      {editions.length > 0 && (
        <>
          <div className="space-y-2 max-w-sm">
            <Label htmlFor="main-edition-label">Main product name</Label>
            <Input
              id="main-edition-label"
              value={mainLabel}
              onChange={(e) => onMainLabelChange(e.target.value.slice(0, EDITION_NAME_MAX))}
              placeholder={DEFAULT_MAIN_EDITION_LABEL}
              maxLength={EDITION_NAME_MAX}
              disabled={disabled}
            />
            <p className="text-xs text-muted-foreground">
              Shoppers see this beside the editions. Sold at the product price
              {productPrice > 0 ? ` (${formatPrice(productPrice)})` : ""}. Empty shows &quot;
              {DEFAULT_MAIN_EDITION_LABEL}&quot;.
            </p>
            {mainLabelError && <p className="text-xs text-destructive">{mainLabelError}</p>}
          </div>

          <div className="space-y-4">
            {editions.map((row, index) => {
              const rowErrors = errorsByIndex[index] ?? {};
              const isFree = row.price.trim() !== "" && Number(row.price) === 0;
              return (
                <div key={row.key} className="rounded-md border border-border/80 p-4 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-medium">Edition {index + 1}</p>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => removeRow(index)}
                      disabled={disabled}
                      aria-label={`Remove edition ${index + 1}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor={`edition-name-${row.key}`}>
                        Name <span className="text-destructive">*</span>
                      </Label>
                      <Input
                        id={`edition-name-${row.key}`}
                        value={row.name}
                        onChange={(e) =>
                          updateRow(index, { name: e.target.value.slice(0, EDITION_NAME_MAX) })
                        }
                        placeholder="e.g. Copy A"
                        maxLength={EDITION_NAME_MAX}
                        disabled={disabled}
                      />
                      {rowErrors.name && <p className="text-xs text-destructive">{rowErrors.name}</p>}
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor={`edition-price-${row.key}`}>Price</Label>
                      <Input
                        id={`edition-price-${row.key}`}
                        type="number"
                        step="0.01"
                        min={0}
                        value={row.price}
                        onChange={(e) => updateRow(index, { price: e.target.value })}
                        placeholder={
                          productPrice > 0 ? `Product price: ${formatPrice(productPrice)}` : "Product price"
                        }
                        disabled={disabled}
                      />
                      {isFree && (
                        <label className="flex items-center gap-2 text-xs text-muted-foreground">
                          <input
                            type="checkbox"
                            className="h-4 w-4 rounded border-input"
                            checked={row.allowFree}
                            onChange={(e) => updateRow(index, { allowFree: e.target.checked })}
                            disabled={disabled}
                          />
                          Sell this edition for free
                        </label>
                      )}
                      {rowErrors.price && <p className="text-xs text-destructive">{rowErrors.price}</p>}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor={`edition-description-${row.key}`}>Description</Label>
                    <Textarea
                      id={`edition-description-${row.key}`}
                      value={row.description}
                      onChange={(e) => updateRow(index, { description: e.target.value })}
                      placeholder="Optional, e.g. what makes this edition different"
                      rows={2}
                      disabled={disabled}
                    />
                    {rowErrors.description && (
                      <p className="text-xs text-destructive">{rowErrors.description}</p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

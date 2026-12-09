import { useEffect, useState, type FormEvent } from "react";
import { Check } from "lucide-react";

import { SHOP_CATEGORIES } from "@/components/layout/nav-config";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { ProductQuery } from "@/lib/api/types";
import { cn } from "@/lib/utils";

type Sort = NonNullable<ProductQuery["sort"]>;

const SORT_OPTIONS: { value: Sort; label: string }[] = [
  { value: "relevance", label: "Featured" },
  { value: "price-asc", label: "Price: low to high" },
  { value: "price-desc", label: "Price: high to low" },
  { value: "rating", label: "Top rated" },
];

export function SortSelect({
  value,
  onChange,
  relevanceLabel = "Featured",
}: {
  value: Sort | undefined;
  onChange: (sort: Sort) => void;
  relevanceLabel?: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <Label htmlFor="sort" className="shrink-0 text-xs text-muted-foreground">
        Sort by
      </Label>
      <Select value={value ?? "relevance"} onValueChange={(v) => onChange(v as Sort)}>
        <SelectTrigger id="sort" className="h-9 w-[170px]">
          <SelectValue />
        </SelectTrigger>
        <SelectContent align="end">
          {SORT_OPTIONS.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.value === "relevance" ? relevanceLabel : o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function FilterGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="border-b border-border pb-6">
      <legend className="eyebrow mb-3">{title}</legend>
      {children}
    </fieldset>
  );
}

const RATINGS = [0, 4, 4.5] as const;

export function Filters({
  value,
  onChange,
  onReset,
}: {
  value: ProductQuery;
  onChange: (next: ProductQuery) => void;
  onReset: () => void;
}) {
  const [min, setMin] = useState(value.minPrice != null ? String(value.minPrice) : "");
  const [max, setMax] = useState(value.maxPrice != null ? String(value.maxPrice) : "");
  const [priceError, setPriceError] = useState<string | null>(null);

  useEffect(() => {
    setMin(value.minPrice != null ? String(value.minPrice) : "");
    setMax(value.maxPrice != null ? String(value.maxPrice) : "");
  }, [value.minPrice, value.maxPrice]);

  function applyPrice(e: FormEvent) {
    e.preventDefault();
    const lo = min.trim() === "" ? undefined : Number(min);
    const hi = max.trim() === "" ? undefined : Number(max);
    if (
      (lo != null && (!Number.isFinite(lo) || lo < 0)) ||
      (hi != null && (!Number.isFinite(hi) || hi < 0))
    ) {
      setPriceError("Enter prices of 0 or more.");
      return;
    }
    if (lo != null && hi != null && lo > hi) {
      setPriceError("Minimum must be below maximum.");
      return;
    }
    setPriceError(null);
    const next: ProductQuery = { ...value, page: 1 };
    if (lo == null) delete next.minPrice;
    else next.minPrice = lo;
    if (hi == null) delete next.maxPrice;
    else next.maxPrice = hi;
    onChange(next);
  }

  const activeCategory = value.category && value.category !== "All" ? value.category : undefined;

  return (
    <div className="space-y-6" aria-label="Filters">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">Filters</h2>
        <Button variant="link" size="sm" className="h-auto px-0 text-xs" onClick={onReset}>
          Clear all
        </Button>
      </div>

      <FilterGroup title="Category">
        <ul className="space-y-0.5">
          {[undefined, ...SHOP_CATEGORIES].map((c) => {
            const active = activeCategory === c;
            return (
              <li key={c ?? "all"}>
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    const next: ProductQuery = { ...value, page: 1 };
                    if (c) next.category = c;
                    else delete next.category;
                    onChange(next);
                  }}
                  className={cn(
                    "flex w-full items-center justify-between rounded px-2 py-1.5 text-left text-sm transition-colors hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    active ? "font-medium text-foreground" : "text-muted-foreground",
                  )}
                >
                  {c ?? "All categories"}
                  {active && <Check className="size-3.5" aria-hidden="true" />}
                </button>
              </li>
            );
          })}
        </ul>
      </FilterGroup>

      <FilterGroup title="Price (USD)">
        <form onSubmit={applyPrice} className="space-y-3" noValidate>
          <div className="flex items-center gap-2">
            <div className="flex-1">
              <Label htmlFor="price-min" className="sr-only">
                Minimum price
              </Label>
              <Input
                id="price-min"
                inputMode="decimal"
                placeholder="Min"
                value={min}
                onChange={(e) => setMin(e.target.value)}
                className="h-9"
              />
            </div>
            <span className="text-muted-foreground" aria-hidden="true">
              –
            </span>
            <div className="flex-1">
              <Label htmlFor="price-max" className="sr-only">
                Maximum price
              </Label>
              <Input
                id="price-max"
                inputMode="decimal"
                placeholder="Max"
                value={max}
                onChange={(e) => setMax(e.target.value)}
                className="h-9"
              />
            </div>
          </div>
          {priceError && (
            <p role="alert" className="text-xs text-destructive">
              {priceError}
            </p>
          )}
          <Button type="submit" variant="outline" size="sm" className="w-full">
            Apply price
          </Button>
        </form>
      </FilterGroup>

      <FilterGroup title="Customer rating">
        <div className="flex flex-wrap gap-2">
          {RATINGS.map((r) => {
            const active = (value.minRating ?? 0) === r;
            return (
              <button
                key={r}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  const next: ProductQuery = { ...value, page: 1 };
                  if (r === 0) delete next.minRating;
                  else next.minRating = r;
                  onChange(next);
                }}
                className={cn(
                  "rounded-full border px-3 py-1.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border text-muted-foreground hover:border-foreground/40 hover:text-foreground",
                )}
              >
                {r === 0 ? "Any" : `${r}+ ★`}
              </button>
            );
          })}
        </div>
      </FilterGroup>
    </div>
  );
}

/** Removable chips for the filters currently applied. */
export function ActiveFilterChips({
  value,
  onChange,
}: {
  value: ProductQuery;
  onChange: (next: ProductQuery) => void;
}) {
  const chips: { label: string; clear: () => void }[] = [];
  const without = (key: keyof ProductQuery) => {
    const next = { ...value, page: 1 };
    delete next[key];
    onChange(next);
  };
  if (value.category && value.category !== "All")
    chips.push({ label: value.category, clear: () => without("category") });
  if (value.minPrice != null)
    chips.push({ label: `From $${value.minPrice}`, clear: () => without("minPrice") });
  if (value.maxPrice != null)
    chips.push({ label: `Up to $${value.maxPrice}`, clear: () => without("maxPrice") });
  if (value.minRating)
    chips.push({ label: `${value.minRating}+ ★`, clear: () => without("minRating") });
  if (chips.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Active filters">
      {chips.map((c) => (
        <li key={c.label}>
          <button
            type="button"
            onClick={c.clear}
            aria-label={`Remove filter ${c.label}`}
            className="inline-flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1 text-xs text-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {c.label} <span aria-hidden="true">×</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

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
import type { ProductFacets, ProductQuery } from "@/lib/api/types";
import { cn } from "@/lib/utils";

type Sort = NonNullable<ProductQuery["sort"]>;

const SORT_OPTIONS: { value: Sort; label: string }[] = [
  { value: "relevance", label: "Featured" },
  { value: "price-asc", label: "Price: low to high" },
  { value: "price-desc", label: "Price: high to low" },
  { value: "newest", label: "Newest" },
  { value: "popular", label: "Most reviewed" },
  { value: "discount", label: "Biggest discount" },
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

function Chip({
  active,
  onClick,
  children,
  label,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
  label?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={label}
      onClick={onClick}
      className={cn(
        "rounded-full border px-3 py-1.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        active
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border bg-card text-muted-foreground hover:border-primary/50 hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

export function Filters({
  value,
  onChange,
  onReset,
  facets,
}: {
  value: ProductQuery;
  onChange: (next: ProductQuery) => void;
  onReset: () => void;
  facets?: ProductFacets | undefined;
}) {
  const set = <K extends keyof ProductQuery>(key: K, v: ProductQuery[K] | undefined) => {
    const next: ProductQuery = { ...value, page: 1 };
    if (v === undefined || v === false || v === "") delete next[key];
    else next[key] = v;
    onChange(next);
  };
  const brands = value.brand ? value.brand.split(",") : [];
  const toggleBrand = (b: string) => {
    const nextBrands = brands.includes(b) ? brands.filter((x) => x !== b) : [...brands, b];
    set("brand", nextBrands.length ? nextBrands.join(",") : undefined);
  };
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

      <FilterGroup title="Shop for">
        <div className="flex flex-wrap gap-2">
          {([undefined, "men", "women"] as const).map((g) => (
            <Chip key={g ?? "all"} active={value.gender === g} onClick={() => set("gender", g)}>
              {g === "men" ? "Men" : g === "women" ? "Women" : "Everyone"}
            </Chip>
          ))}
        </div>
      </FilterGroup>

      {facets && facets.brands.length > 0 && (
        <FilterGroup title="Brand">
          <ul className="space-y-1.5">
            {facets.brands.map((b) => (
              <li key={b.value}>
                <label className="flex cursor-pointer items-center gap-2.5 text-sm">
                  <input
                    type="checkbox"
                    className="size-4 rounded border-input accent-primary"
                    checked={brands.includes(b.value)}
                    onChange={() => toggleBrand(b.value)}
                  />
                  <span className="flex-1">{b.value}</span>
                  <span className="text-xs tabular-nums text-muted-foreground">{b.count}</span>
                </label>
              </li>
            ))}
          </ul>
        </FilterGroup>
      )}

      {facets && facets.sizes.length > 0 && (
        <FilterGroup title="Size">
          <div className="flex flex-wrap gap-1.5">
            {facets.sizes.map((s) => (
              <Chip
                key={s.value}
                active={value.size === s.value}
                label={`Size ${s.value}`}
                onClick={() => set("size", value.size === s.value ? undefined : s.value)}
              >
                {s.value}
              </Chip>
            ))}
          </div>
        </FilterGroup>
      )}

      {facets && facets.colors.length > 0 && (
        <FilterGroup title="Colour">
          <div className="flex flex-wrap gap-1.5">
            {facets.colors.map((c) => (
              <Chip
                key={c.value}
                active={value.color === c.value}
                onClick={() => set("color", value.color === c.value ? undefined : c.value)}
              >
                {c.value}
              </Chip>
            ))}
          </div>
        </FilterGroup>
      )}

      <FilterGroup title="Availability">
        <div className="space-y-2 text-sm">
          <label className="flex cursor-pointer items-center gap-2.5">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={value.inStock === true}
              onChange={(e) => set("inStock", e.target.checked || undefined)}
            />
            In stock only
          </label>
          <label className="flex cursor-pointer items-center gap-2.5">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={value.onSale === true}
              onChange={(e) => set("onSale", e.target.checked || undefined)}
            />
            On sale
          </label>
        </div>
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

      <FilterGroup title="Rating (demo data)">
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
  if (value.gender)
    chips.push({ label: value.gender === "men" ? "Men" : "Women", clear: () => without("gender") });
  if (value.department) chips.push({ label: "Clothing", clear: () => without("department") });
  if (value.q) chips.push({ label: `“${value.q}”`, clear: () => without("q") });
  for (const b of value.brand ? value.brand.split(",") : []) {
    chips.push({
      label: b,
      clear: () => {
        const rest = (value.brand ?? "").split(",").filter((x) => x !== b);
        const next = { ...value, page: 1 };
        if (rest.length) next.brand = rest.join(",");
        else delete next.brand;
        onChange(next);
      },
    });
  }
  if (value.size) chips.push({ label: `Size ${value.size}`, clear: () => without("size") });
  if (value.color) chips.push({ label: value.color, clear: () => without("color") });
  if (value.inStock) chips.push({ label: "In stock", clear: () => without("inStock") });
  if (value.onSale) chips.push({ label: "On sale", clear: () => without("onSale") });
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

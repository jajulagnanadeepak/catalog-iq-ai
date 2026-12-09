import { Link } from "@tanstack/react-router";
import { Minus, Plus, X } from "lucide-react";

import { formatPrice } from "@/lib/format";
import { ProductImage } from "@/components/catalog/product-card";
import type { CartItem } from "@/lib/store/cart-wishlist";
import { cn } from "@/lib/utils";

export function QuantityStepper({
  value,
  onChange,
  label,
  min = 1,
  max = 99,
  size = "md",
}: {
  value: number;
  onChange: (next: number) => void;
  label: string;
  min?: number;
  max?: number;
  size?: "sm" | "md";
}) {
  const btn = cn(
    "grid place-items-center text-muted-foreground transition hover:text-foreground disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
    size === "sm" ? "size-7" : "size-10",
  );
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex items-center rounded-md border border-input bg-background"
    >
      <button
        type="button"
        className={btn}
        onClick={() => onChange(value - 1)}
        disabled={value <= min - 1 || value <= 0}
        aria-label="Decrease quantity"
      >
        <Minus className="size-3.5" />
      </button>
      <span
        className={cn("text-center text-sm tabular-nums", size === "sm" ? "w-6" : "w-8")}
        aria-live="polite"
      >
        {value}
      </span>
      <button
        type="button"
        className={btn}
        onClick={() => onChange(value + 1)}
        disabled={value >= max}
        aria-label="Increase quantity"
      >
        <Plus className="size-3.5" />
      </button>
    </div>
  );
}

export function CartLine({
  item,
  onQuantity,
  onRemove,
  onNavigate,
  compact = false,
}: {
  item: CartItem;
  onQuantity: (q: number) => void;
  onRemove: () => void;
  onNavigate?: () => void;
  compact?: boolean;
}) {
  const { product, quantity } = item;
  const currency = product.currency || "USD";
  return (
    <li className="flex gap-4 py-5">
      <Link
        to="/product/$productId"
        params={{ productId: product.id }}
        onClick={onNavigate}
        className={cn(
          "block shrink-0 overflow-hidden rounded-md bg-secondary",
          compact ? "h-24 w-20" : "h-32 w-26 sm:h-36 sm:w-28",
        )}
        tabIndex={-1}
        aria-hidden="true"
      >
        <ProductImage product={product} />
      </Link>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              {product.brand || product.category}
            </p>
            <Link
              to="/product/$productId"
              params={{ productId: product.id }}
              onClick={onNavigate}
              className="mt-0.5 line-clamp-2 text-sm text-foreground hover:underline underline-offset-4"
            >
              {product.name}
            </Link>
            {(item.size || item.color) && (
              <p className="mt-0.5 text-xs text-muted-foreground">
                {[item.color, item.size && `Size ${item.size}`].filter(Boolean).join(" · ")}
              </p>
            )}
            <p className="mt-1 text-xs tabular-nums text-muted-foreground">
              {formatPrice(product.price, currency)} each
            </p>
          </div>
          <button
            type="button"
            onClick={onRemove}
            aria-label={`Remove ${product.name}`}
            className="grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground transition hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-4" />
          </button>
        </div>
        <div className="mt-auto flex items-end justify-between gap-3 pt-3">
          <QuantityStepper
            value={quantity}
            onChange={onQuantity}
            label={`Quantity for ${product.name}`}
            size="sm"
          />
          <span className="text-sm font-medium tabular-nums">
            {formatPrice(product.price * quantity, currency)}
          </span>
        </div>
      </div>
    </li>
  );
}

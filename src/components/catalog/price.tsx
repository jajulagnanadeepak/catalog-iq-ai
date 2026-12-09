import type { Product } from "@/lib/api/types";
import { formatPrice, hasRealPrice } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * Price with an optional compare-at price. Only real backend values are shown:
 * no price → "Price unavailable"; the compare-at price only when it is higher.
 */
export function Price({
  product,
  size = "md",
  className,
}: {
  product: Pick<Product, "price" | "currency" | "originalPrice">;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  if (!hasRealPrice(product)) {
    return (
      <span className={cn("text-sm text-muted-foreground", className)}>Price unavailable</span>
    );
  }
  const currency = product.currency || "USD";
  const compareAt =
    product.originalPrice != null &&
    Number.isFinite(product.originalPrice) &&
    product.originalPrice > product.price
      ? product.originalPrice
      : null;

  return (
    <span className={cn("inline-flex items-baseline gap-2", className)}>
      <span
        className={cn(
          "font-medium tabular-nums text-foreground",
          size === "sm" && "text-sm",
          size === "md" && "text-[15px]",
          size === "lg" && "font-display text-3xl",
        )}
      >
        {formatPrice(product.price, currency)}
      </span>
      {compareAt != null && (
        <span className="text-xs tabular-nums text-muted-foreground line-through">
          <span className="sr-only">Was </span>
          {formatPrice(compareAt, currency)}
        </span>
      )}
    </span>
  );
}

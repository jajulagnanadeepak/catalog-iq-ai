import type { ReactNode } from "react";

import { formatPrice } from "@/lib/format";

export function OrderSummary({
  subtotal,
  count,
  children,
}: {
  subtotal: number;
  count: number;
  children?: ReactNode;
}) {
  return (
    <aside
      aria-label="Order summary"
      className="h-fit space-y-4 rounded-lg border border-border bg-card p-6 lg:sticky lg:top-32"
    >
      <h2 className="font-display text-xl">Summary</h2>
      <dl className="space-y-2.5 text-sm">
        <div className="flex justify-between">
          <dt className="text-muted-foreground">
            Subtotal ({count} {count === 1 ? "item" : "items"})
          </dt>
          <dd className="tabular-nums">{formatPrice(subtotal)}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-muted-foreground">Shipping</dt>
          <dd className="text-muted-foreground">Not applicable (demo)</dd>
        </div>
        <div className="flex justify-between border-t border-border pt-3 text-base">
          <dt className="font-medium">Estimated total</dt>
          <dd className="font-medium tabular-nums">{formatPrice(subtotal)}</dd>
        </div>
      </dl>
      <p className="text-xs leading-relaxed text-muted-foreground">
        The server re-prices every item when the order is placed, so the final total always uses
        current catalogue prices.
      </p>
      {children}
    </aside>
  );
}

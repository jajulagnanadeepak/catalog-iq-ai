import type { ReactNode } from "react";
import { Loader2 } from "lucide-react";

import type { Totals } from "@/lib/api/commerce";
import { formatPrice } from "@/lib/format";

function Row({ label, value, muted }: { label: ReactNode; value: ReactNode; muted?: boolean }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={muted ? "text-muted-foreground" : "tabular-nums"}>{value}</dd>
    </div>
  );
}

/**
 * Bag/checkout summary. Without ``totals`` it shows the browser's estimate
 * (bag page); with ``totals`` it shows the server's quote, which is exactly
 * what the order will charge.
 */
export function OrderSummary({
  subtotal,
  count,
  totals,
  pending,
  children,
}: {
  subtotal: number;
  count: number;
  totals?: Totals | undefined;
  pending?: boolean | undefined;
  children?: ReactNode;
}) {
  const currency = totals?.currency ?? "USD";
  return (
    <aside
      aria-label="Order summary"
      aria-busy={pending ? true : undefined}
      className="h-fit space-y-4 rounded-xl border border-border bg-card p-6 shadow-card lg:sticky lg:top-32"
    >
      <h2 className="flex items-center justify-between font-display text-xl">
        Summary
        {pending && (
          <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Updating" />
        )}
      </h2>
      <dl className="space-y-2.5 text-sm">
        <Row
          label={`Subtotal (${count} ${count === 1 ? "item" : "items"})`}
          value={formatPrice(totals?.subtotal ?? subtotal, currency)}
        />
        {totals ? (
          <>
            {totals.discount > 0 && (
              <Row
                label={`Discount${totals.coupon_code ? ` (${totals.coupon_code})` : ""}`}
                value={
                  <span className="text-success">−{formatPrice(totals.discount, currency)}</span>
                }
              />
            )}
            <Row
              label={totals.delivery.label}
              value={totals.shipping === 0 ? "Free" : formatPrice(totals.shipping, currency)}
            />
            <Row
              label={
                totals.tax_configured ? `Tax (${Math.round(totals.tax_rate * 1000) / 10}%)` : "Tax"
              }
              value={totals.tax_configured ? formatPrice(totals.tax, currency) : "Not charged"}
              muted={!totals.tax_configured}
            />
          </>
        ) : (
          <Row label="Shipping & tax" value="Calculated at checkout" muted />
        )}
        <div className="flex justify-between border-t border-border pt-3 text-base">
          <dt className="font-semibold">{totals ? "Total" : "Estimated total"}</dt>
          <dd className="font-semibold tabular-nums">
            {formatPrice(totals?.total ?? subtotal, currency)}
          </dd>
        </div>
      </dl>
      <p className="text-xs leading-relaxed text-muted-foreground">
        {totals
          ? "Totals are calculated by our server from current catalogue prices."
          : "The server re-prices every item at checkout using current catalogue prices."}
      </p>
      {children}
    </aside>
  );
}

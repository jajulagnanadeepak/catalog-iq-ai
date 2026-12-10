import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Printer } from "lucide-react";

import { formatAddress } from "@/lib/api/account";
import { paymentLabel } from "@/lib/order-status";
import { useAuth } from "@/components/auth-context";
import { ErrorState } from "@/components/common/states";
import { Logo } from "@/components/layout/brand";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatMoney, getOrder } from "@/lib/api/commerce";
import { getApiErrorMessage } from "@/lib/api/errors";
import { formatOrderDate } from "@/lib/format";

export const Route = createFileRoute("/order/$orderId_/invoice")({
  head: () => ({
    meta: [{ title: "Invoice — CatalogIQ AI" }, { name: "robots", content: "noindex" }],
  }),
  component: InvoicePage,
});

function InvoicePage() {
  const { orderId } = Route.useParams();
  const { isAuthenticated, isLoading } = useAuth();
  const order = useQuery({
    queryKey: ["orders", orderId],
    queryFn: () => getOrder(orderId),
    enabled: isAuthenticated,
  });

  if (isLoading || (isAuthenticated && order.isPending)) {
    return (
      <main className="mx-auto max-w-3xl p-8">
        <Skeleton className="h-96 w-full" />
      </main>
    );
  }
  if (!isAuthenticated || order.isError || !order.data) {
    return (
      <main className="mx-auto max-w-3xl p-8">
        <ErrorState
          title="Invoice unavailable"
          message={
            isAuthenticated
              ? getApiErrorMessage(order.error, "This order could not be loaded.")
              : "Log in to view invoices for your orders."
          }
        />
      </main>
    );
  }

  const o = order.data;
  const t = o.totals;
  const c = o.currency;
  const isInvoice =
    o.payment_status === "paid" ||
    o.payment_status === "refunded" ||
    o.payment_status === "refund_pending";
  const number = o.id.slice(-8).toUpperCase();

  return (
    <main className="mx-auto max-w-3xl bg-background p-6 print:max-w-none print:p-0 sm:p-10">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Button asChild variant="ghost" size="sm">
          <Link to="/order/$orderId" params={{ orderId: o.id }}>
            <ArrowLeft className="size-4" /> Back to order
          </Link>
        </Button>
        <Button size="sm" onClick={() => window.print()}>
          <Printer className="size-4" /> Print / save as PDF
        </Button>
      </div>

      <article className="rounded-xl border border-border bg-card p-8 print:border-0 print:p-0">
        <header className="flex flex-wrap items-start justify-between gap-6 border-b border-border pb-6">
          <Logo />
          <div className="text-right text-sm">
            <h1 className="font-display text-2xl">{isInvoice ? "Invoice" : "Order summary"}</h1>
            <p className="text-muted-foreground">
              No. <span className="font-mono">{isInvoice ? `INV-${number}` : number}</span>
            </p>
            <p className="text-muted-foreground">{formatOrderDate(o.created_at, true)}</p>
          </div>
        </header>

        {!isInvoice && (
          <p className="mt-6 rounded-md bg-secondary/70 p-3 text-sm text-muted-foreground">
            {o.demo
              ? "Demo order: no payment was taken. This is not a tax invoice."
              : "No confirmed payment for this order. This is not a tax invoice."}
          </p>
        )}

        <section className="mt-6 grid gap-6 text-sm sm:grid-cols-2">
          <div>
            <h2 className="eyebrow mb-2">Billed to</h2>
            {o.shipping_address ? (
              <>
                <p className="font-medium">{o.shipping_address.full_name}</p>
                <p className="text-muted-foreground">{formatAddress(o.shipping_address)}</p>
              </>
            ) : (
              <p className="text-muted-foreground">{o.email ?? "Customer"}</p>
            )}
          </div>
          <div className="sm:text-right">
            <h2 className="eyebrow mb-2">Payment</h2>
            <p>{paymentLabel(o)}</p>
          </div>
        </section>

        <table className="mt-8 w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
              <th className="pb-2 font-medium">Item</th>
              <th className="pb-2 text-right font-medium">Qty</th>
              <th className="pb-2 text-right font-medium">Unit</th>
              <th className="pb-2 text-right font-medium">Amount</th>
            </tr>
          </thead>
          <tbody>
            {o.items.map((l, i) => (
              <tr key={`${l.product_id}-${i}`} className="border-b border-border">
                <td className="py-3">
                  {l.name}
                  <span className="block text-xs text-muted-foreground">
                    {[l.sku, l.color, l.size && `Size ${l.size}`].filter(Boolean).join(" · ")}
                  </span>
                </td>
                <td className="py-3 text-right tabular-nums">{l.quantity}</td>
                <td className="py-3 text-right tabular-nums">
                  {formatMoney(l.unit_price, l.currency)}
                </td>
                <td className="py-3 text-right tabular-nums">
                  {formatMoney(l.line_total, l.currency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <dl className="ml-auto mt-6 w-full max-w-xs space-y-1.5 text-sm">
          {t && (
            <>
              <Line label="Subtotal" value={formatMoney(t.subtotal, c)} />
              {t.discount > 0 && (
                <Line
                  label={`Discount (${t.coupon_code})`}
                  value={`−${formatMoney(t.discount, c)}`}
                />
              )}
              <Line label={t.delivery.label} value={formatMoney(t.shipping, c)} />
              <Line label="Tax" value={t.tax_configured ? formatMoney(t.tax, c) : "Not charged"} />
            </>
          )}
          <div className="flex justify-between border-t border-border pt-2 text-base font-semibold">
            <dt>Total</dt>
            <dd className="tabular-nums">{formatMoney(o.total, c)}</dd>
          </div>
        </dl>

        <footer className="mt-10 border-t border-border pt-4 text-xs text-muted-foreground">
          CatalogIQ AI demo store. Products and brands in this catalogue are fictional demo data.
        </footer>
      </article>
    </main>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, PackageSearch, Truck } from "lucide-react";

import { AccountLayout, OrderStatusBadge, SignInPrompt } from "@/components/account/account-layout";
import { useStoreProductIndex } from "@/lib/use-store-products";
import { ProductImage } from "@/components/catalog/product-card";
import { PanelSkeleton } from "@/components/catalog/skeletons";
import { EmptyState, ErrorState } from "@/components/common/states";
import { useAuth } from "@/components/auth-context";
import { Button } from "@/components/ui/button";
import { formatMoney, getOrder, type Order } from "@/lib/api/commerce";
import { OrderActions, OrderTimeline } from "@/components/account/order-parts";
import { paymentLabel } from "@/lib/order-status";
import { formatAddress } from "@/lib/api/account";
import { cn } from "@/lib/utils";
import { getApiErrorMessage } from "@/lib/api/errors";
import { formatOrderDate } from "@/lib/format";

export const Route = createFileRoute("/order/$orderId")({
  head: () => ({ meta: [{ title: "Order details — CatalogIQ AI" }] }),
  component: OrderPage,
});

function isNotFound(error: unknown) {
  return (error as { response?: { status?: number } })?.response?.status === 404;
}

function OrderPage() {
  const { orderId } = Route.useParams();
  const { isAuthenticated, isLoading } = useAuth();
  const order = useQuery({
    queryKey: ["orders", orderId],
    queryFn: () => getOrder(orderId),
    enabled: isAuthenticated,
    retry: (n, e) => !isNotFound(e) && n < 1,
  });
  const index = useStoreProductIndex(isAuthenticated);

  // A freshly placed order (under 10 minutes old) reads as a confirmation.
  const isFresh =
    order.data != null && Date.now() - new Date(order.data.created_at).getTime() < 10 * 60_000;

  return (
    <AccountLayout title={isFresh ? "Order confirmed" : "Order details"}>
      {!isLoading && !isAuthenticated ? (
        <SignInPrompt
          title="Log in to view this order"
          description="Orders are private to your account."
        />
      ) : order.isPending ? (
        <PanelSkeleton />
      ) : order.isError ? (
        isNotFound(order.error) ? (
          <EmptyState
            icon={PackageSearch}
            title="Order not found"
            description="This order doesn't exist or belongs to another account."
            action={
              <Button asChild variant="outline">
                <Link to="/orders">All orders</Link>
              </Button>
            }
          />
        ) : (
          <ErrorState
            title="Order could not be loaded"
            message={getApiErrorMessage(order.error, "Please try again.")}
            onRetry={() => void order.refetch()}
          />
        )
      ) : (
        <div className="space-y-8">
          {isFresh && <Confirmation order={order.data} />}

          <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
            <div className="space-y-6">
              <div className="rounded-xl border border-border bg-card">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
                  <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
                    <div>
                      <dt className="eyebrow">Order</dt>
                      <dd className="mt-1 font-mono text-xs">
                        #{order.data.id.slice(-8).toUpperCase()}
                      </dd>
                    </div>
                    <div>
                      <dt className="eyebrow">Placed</dt>
                      <dd className="mt-1">{formatOrderDate(order.data.created_at, true)}</dd>
                    </div>
                    <div>
                      <dt className="eyebrow">Payment</dt>
                      <dd className="mt-1">{paymentLabel(order.data)}</dd>
                    </div>
                  </dl>
                  <OrderStatusBadge status={order.data.status} demo={order.data.demo} />
                </div>

                <ul className="divide-y divide-border px-5">
                  {order.data.items.map((line, i) => (
                    <li key={`${line.product_id}-${i}`} className="flex items-center gap-4 py-4">
                      <div className="h-20 w-16 shrink-0 overflow-hidden rounded-md bg-secondary">
                        <ProductImage
                          product={{
                            name: line.name,
                            image: line.image ?? index.data?.get(line.product_id)?.image ?? "",
                          }}
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <Link
                          to="/product/$productId"
                          params={{ productId: line.product_id }}
                          className="text-sm font-medium underline-offset-4 hover:underline"
                        >
                          {line.name}
                        </Link>
                        <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                          {[line.color, line.size && `Size ${line.size}`]
                            .filter(Boolean)
                            .join(" · ")}
                          {(line.color || line.size) && " · "}
                          {line.quantity} × {formatMoney(line.unit_price, line.currency)}
                        </p>
                      </div>
                      <span className="text-sm tabular-nums">
                        {formatMoney(line.line_total, line.currency)}
                      </span>
                    </li>
                  ))}
                </ul>

                <TotalsList order={order.data} />
              </div>

              <OrderActions order={order.data} products={index.data} />
            </div>

            <aside className="space-y-6">
              <section className="rounded-xl border border-border bg-card p-5">
                <h2 className="mb-4 font-display text-base">Order status</h2>
                <OrderTimeline order={order.data} />
                {order.data.tracking_number && (
                  <p className="mt-5 rounded-md bg-secondary/70 p-3 text-sm">
                    <Truck className="mr-1.5 inline size-4 text-primary" aria-hidden="true" />
                    {order.data.carrier} · tracking number{" "}
                    <span className="font-mono">{order.data.tracking_number}</span>
                    <span className="mt-1 block text-xs text-muted-foreground">
                      Track it on the carrier&apos;s website. We don&apos;t show live tracking.
                    </span>
                  </p>
                )}
              </section>
              {order.data.shipping_address && (
                <section className="rounded-xl border border-border bg-card p-5 text-sm">
                  <h2 className="mb-3 font-display text-base">Shipping to</h2>
                  <p className="font-medium">{order.data.shipping_address.full_name}</p>
                  <p className="text-muted-foreground">
                    {formatAddress(order.data.shipping_address)}
                  </p>
                  <p className="text-muted-foreground">{order.data.shipping_address.phone}</p>
                </section>
              )}
            </aside>
          </div>

          <div className="flex flex-wrap gap-3">
            <Button asChild>
              <Link to="/shop">Continue shopping</Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/orders">Order history</Link>
            </Button>
          </div>
        </div>
      )}
    </AccountLayout>
  );
}

export function TotalsList({ order }: { order: Order }) {
  const t = order.totals;
  const c = order.currency;
  return (
    <dl className="space-y-2 border-t border-border px-5 py-4 text-sm">
      {t && (
        <>
          <div className="flex justify-between">
            <dt className="text-muted-foreground">Subtotal</dt>
            <dd className="tabular-nums">{formatMoney(t.subtotal, c)}</dd>
          </div>
          {t.discount > 0 && (
            <div className="flex justify-between">
              <dt className="text-muted-foreground">
                Discount{t.coupon_code ? ` (${t.coupon_code})` : ""}
              </dt>
              <dd className="tabular-nums text-success">−{formatMoney(t.discount, c)}</dd>
            </div>
          )}
          <div className="flex justify-between">
            <dt className="text-muted-foreground">{t.delivery.label}</dt>
            <dd className="tabular-nums">
              {t.shipping === 0 ? "Free" : formatMoney(t.shipping, c)}
            </dd>
          </div>
          {t.tax_configured && (
            <div className="flex justify-between">
              <dt className="text-muted-foreground">Tax</dt>
              <dd className="tabular-nums">{formatMoney(t.tax, c)}</dd>
            </div>
          )}
        </>
      )}
      <div className="flex justify-between pt-1 text-base">
        <dt className="font-semibold">Total</dt>
        <dd className="font-semibold tabular-nums">{formatMoney(order.total, c)}</dd>
      </div>
    </dl>
  );
}

function Confirmation({ order }: { order: Order }) {
  const paid = order.payment_status === "paid";
  const ok = paid || order.demo;
  return (
    <div
      className={cn(
        "flex items-start gap-4 rounded-xl border p-5",
        ok ? "border-success/30 bg-success/5" : "border-border bg-card",
      )}
    >
      <CheckCircle2
        className={cn("mt-0.5 size-6 shrink-0", ok ? "text-success" : "text-muted-foreground")}
        aria-hidden="true"
      />
      <div>
        <p className="font-display text-xl">
          {paid
            ? "Thank you — your payment is confirmed."
            : order.demo
              ? "Thank you — your demo order is in."
              : "Your order is waiting for payment."}
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          {paid
            ? "Razorpay confirmed the payment and we've verified it. We'll update this page as your order moves."
            : order.demo
              ? "It's saved to your account. No payment was taken and nothing will ship."
              : "We haven't received a confirmed payment for this order, so you have not been charged."}
        </p>
      </div>
    </div>
  );
}

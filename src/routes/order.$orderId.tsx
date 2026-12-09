import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, PackageSearch } from "lucide-react";

import { AccountLayout, OrderStatusBadge, SignInPrompt } from "@/components/account/account-layout";
import { useStoreProductIndex } from "@/lib/use-store-products";
import { ProductImage } from "@/components/catalog/product-card";
import { PanelSkeleton } from "@/components/catalog/skeletons";
import { EmptyState, ErrorState, Notice } from "@/components/common/states";
import { useAuth } from "@/components/auth-context";
import { Button } from "@/components/ui/button";
import { formatMoney, getOrder } from "@/lib/api/commerce";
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
          {isFresh && (
            <div className="flex items-start gap-4 rounded-lg border border-success/30 bg-success/5 p-5">
              <CheckCircle2 className="mt-0.5 size-6 shrink-0 text-success" aria-hidden="true" />
              <div>
                <p className="font-display text-xl">Thank you — your demo order is in.</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  It&apos;s saved to your account. No payment was taken and nothing will ship.
                </p>
              </div>
            </div>
          )}

          <div className="rounded-lg border border-border bg-card">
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
                  <dd className="mt-1">
                    {order.data.payment_status === "not_charged_demo"
                      ? "Not charged (demo)"
                      : order.data.payment_status.replace(/_/g, " ")}
                  </dd>
                </div>
              </dl>
              <OrderStatusBadge status={order.data.status} demo={order.data.demo} />
            </div>

            <ul className="divide-y divide-border px-5">
              {order.data.items.map((line) => (
                <li key={line.product_id} className="flex items-center gap-4 py-4">
                  <div className="h-20 w-16 shrink-0 overflow-hidden rounded-md bg-secondary">
                    <ProductImage
                      product={{
                        name: line.name,
                        image: index.data?.get(line.product_id)?.image ?? "",
                      }}
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <Link
                      to="/product/$productId"
                      params={{ productId: line.product_id }}
                      className="text-sm hover:underline underline-offset-4"
                    >
                      {line.name}
                    </Link>
                    <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                      {line.quantity} × {formatMoney(line.unit_price, line.currency)}
                    </p>
                  </div>
                  <span className="text-sm tabular-nums">
                    {formatMoney(line.line_total, line.currency)}
                  </span>
                </li>
              ))}
            </ul>

            <div className="flex justify-between border-t border-border px-5 py-4 text-base">
              <span className="font-medium">Total</span>
              <span className="font-medium tabular-nums">
                {formatMoney(order.data.total, order.data.currency)}
              </span>
            </div>
          </div>

          <Notice>Prices shown are the server-confirmed prices at the time of the order.</Notice>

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

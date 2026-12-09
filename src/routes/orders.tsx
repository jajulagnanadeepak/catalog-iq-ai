import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Package } from "lucide-react";

import { AccountLayout, OrderStatusBadge, SignInPrompt } from "@/components/account/account-layout";
import { useStoreProductIndex } from "@/lib/use-store-products";
import { ProductImage } from "@/components/catalog/product-card";
import { ListSkeleton } from "@/components/catalog/skeletons";
import { EmptyState, ErrorState } from "@/components/common/states";
import { useAuth } from "@/components/auth-context";
import { Button } from "@/components/ui/button";
import { formatMoney, getOrders } from "@/lib/api/commerce";
import { getApiErrorMessage } from "@/lib/api/errors";
import { formatOrderDate } from "@/lib/format";

export const Route = createFileRoute("/orders")({
  head: () => ({ meta: [{ title: "Orders — CatalogIQ AI" }] }),
  component: OrdersPage,
});

function OrdersPage() {
  const { isAuthenticated, isLoading } = useAuth();
  const orders = useQuery({ queryKey: ["orders"], queryFn: getOrders, enabled: isAuthenticated });
  const index = useStoreProductIndex(isAuthenticated);

  return (
    <AccountLayout
      title="Orders"
      description="Every demo order you've placed. No payment is ever taken."
    >
      {!isLoading && !isAuthenticated ? (
        <SignInPrompt
          title="Log in to see your orders"
          description="Orders are saved to your account."
        />
      ) : orders.isPending ? (
        <ListSkeleton rows={3} />
      ) : orders.isError ? (
        <ErrorState
          title="Orders could not be loaded"
          message={getApiErrorMessage(orders.error, "Please try again.")}
          onRetry={() => void orders.refetch()}
        />
      ) : orders.data.length === 0 ? (
        <EmptyState
          icon={Package}
          title="No orders yet"
          description="Add store products to your bag and check out to place a demo order."
          action={
            <Button asChild>
              <Link to="/shop">Start shopping</Link>
            </Button>
          }
        />
      ) : (
        <ul className="space-y-4">
          {orders.data.map((order) => {
            const units = order.items.reduce((n, l) => n + l.quantity, 0);
            return (
              <li key={order.id} className="rounded-lg border border-border bg-card">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
                  <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
                    <div>
                      <dt className="eyebrow">Order</dt>
                      <dd className="mt-1 font-mono text-xs">
                        #{order.id.slice(-8).toUpperCase()}
                      </dd>
                    </div>
                    <div>
                      <dt className="eyebrow">Placed</dt>
                      <dd className="mt-1">{formatOrderDate(order.created_at)}</dd>
                    </div>
                    <div>
                      <dt className="eyebrow">Total</dt>
                      <dd className="mt-1 tabular-nums">
                        {formatMoney(order.total, order.currency)}
                      </dd>
                    </div>
                  </dl>
                  <OrderStatusBadge status={order.status} demo={order.demo} />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                  <div className="flex items-center gap-3">
                    <div className="flex -space-x-3">
                      {order.items.slice(0, 4).map((line) => (
                        <div
                          key={line.product_id}
                          className="size-12 overflow-hidden rounded-md border-2 border-card bg-secondary"
                        >
                          <ProductImage
                            product={{
                              name: line.name,
                              image: index.data?.get(line.product_id)?.image ?? "",
                            }}
                          />
                        </div>
                      ))}
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {units} {units === 1 ? "item" : "items"} ·{" "}
                      <span className="text-foreground">
                        {order.items.map((l) => l.name).join(", ")}
                      </span>
                    </p>
                  </div>
                  <Button asChild variant="outline" size="sm">
                    <Link to="/order/$orderId" params={{ orderId: order.id }}>
                      View order <ArrowRight className="size-4" />
                    </Link>
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </AccountLayout>
  );
}

import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Package, RefreshCw } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PanelSkeleton } from "@/components/catalog/skeletons";
import { useAuth } from "@/components/auth-context";
import { formatMoney, getOrders } from "@/lib/api/commerce";
import { getApiErrorMessage } from "@/lib/api/errors";

export const Route = createFileRoute("/orders")({
  head: () => ({ meta: [{ title: "Orders — CatalogIQ AI" }] }),
  component: OrdersPage,
});

function OrdersPage() {
  const { isAuthenticated, isLoading } = useAuth();
  const orders = useQuery({ queryKey: ["orders"], queryFn: getOrders, enabled: isAuthenticated });

  return (
    <AppShell title="Orders" description="Your demo orders (no payment is ever taken)">
      {!isLoading && !isAuthenticated ? (
        <Card className="items-center gap-3 p-12 text-center">
          <p className="font-medium">Log in to see your orders</p>
          <Button asChild variant="outline">
            <Link to="/login">Log in</Link>
          </Button>
        </Card>
      ) : orders.isPending ? (
        <PanelSkeleton />
      ) : orders.isError ? (
        <Card className="items-center gap-3 p-12 text-center">
          <p className="font-medium">Orders could not be loaded</p>
          <p className="text-sm text-muted-foreground">
            {getApiErrorMessage(orders.error, "Please try again.")}
          </p>
          <Button variant="outline" size="sm" onClick={() => void orders.refetch()}>
            <RefreshCw className="size-4" /> Retry
          </Button>
        </Card>
      ) : orders.data.length === 0 ? (
        <Card className="items-center gap-2 p-12 text-center">
          <Package className="size-8 text-muted-foreground" />
          <p className="font-medium">No orders yet</p>
          <p className="text-sm text-muted-foreground">
            Add store products to your cart and use Checkout to place a demo order.
          </p>
        </Card>
      ) : (
        <div className="space-y-4">
          {orders.data.map((order) => (
            <Card key={order.id} className="gap-3 p-5 shadow-card">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-medium">Order {order.id.slice(-8)}</p>
                  <p className="text-xs text-muted-foreground">
                    {new Date(order.created_at).toLocaleString()}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="outline">Demo order — not charged</Badge>
                  <span className="font-semibold">{formatMoney(order.total, order.currency)}</span>
                </div>
              </div>
              <ul className="divide-y divide-border/60 text-sm">
                {order.items.map((line) => (
                  <li key={line.product_id} className="flex justify-between py-2">
                    <Link
                      to="/product/$productId"
                      params={{ productId: line.product_id }}
                      className="hover:underline"
                    >
                      {line.quantity} × {line.name}
                    </Link>
                    <span>{formatMoney(line.line_total, line.currency)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}
    </AppShell>
  );
}

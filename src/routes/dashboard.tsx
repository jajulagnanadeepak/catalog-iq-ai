import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Heart, Package, ShoppingBag } from "lucide-react";

import { AccountLayout, OrderStatusBadge } from "@/components/account/account-layout";
import { useAuth } from "@/components/auth-context";
import { RecommendationCard } from "@/components/catalog/recommendation-card";
import { ProductCard, ProductGrid } from "@/components/catalog/product-card";
import { ListSkeleton, ProductGridSkeleton } from "@/components/catalog/skeletons";
import { EmptyState, ErrorState, SectionHeader } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { formatMoney, getOrders } from "@/lib/api/commerce";
import { getApiErrorMessage } from "@/lib/api/errors";
import { getProducts, getRecommendations } from "@/lib/api/services";
import { formatOrderDate } from "@/lib/format";
import { useCart, useWishlist } from "@/lib/store/cart-wishlist";

export const Route = createFileRoute("/dashboard")({
  head: () => ({
    meta: [
      { title: "Account overview — CatalogIQ AI" },
      { name: "description", content: "Your orders, saved pieces and recommendations." },
    ],
  }),
  component: DashboardPage,
});

function SummaryTile({
  label,
  value,
  hint,
  to,
  icon: Icon,
}: {
  label: string;
  value: string;
  hint: string;
  to: "/orders" | "/wishlist" | "/cart";
  icon: typeof Package;
}) {
  return (
    <Link
      to={to}
      className="group flex flex-col justify-between gap-6 rounded-lg border border-border bg-card p-5 transition-colors hover:border-foreground/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="flex items-center justify-between">
        <span className="eyebrow">{label}</span>
        <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
      </div>
      <div>
        <p className="font-display text-3xl tabular-nums">{value}</p>
        <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground group-hover:text-foreground">
          {hint} <ArrowRight className="size-3" aria-hidden="true" />
        </p>
      </div>
    </Link>
  );
}

function DashboardPage() {
  const { user, isAuthenticated } = useAuth();
  const wishlist = useWishlist();
  const cart = useCart();
  const orders = useQuery({ queryKey: ["orders"], queryFn: getOrders, enabled: isAuthenticated });
  const recs = useQuery({ queryKey: ["recommend", 4], queryFn: () => getRecommendations(4) });
  const products = useQuery({
    queryKey: ["products", "dashboard"],
    queryFn: () => getProducts({ pageSize: 4, sort: "rating" }),
  });

  const firstName = user?.full_name?.split(" ")[0];
  const orderCount = !isAuthenticated
    ? "—"
    : orders.isPending
      ? "…"
      : orders.isError
        ? "—"
        : String(orders.data.length);

  return (
    <AccountLayout
      title={firstName ? `Welcome back, ${firstName}` : "Account overview"}
      description={
        isAuthenticated
          ? "Your orders, saved pieces and picks from the catalogue."
          : "Log in to see your orders. Your bag and wishlist on this device are shown below."
      }
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <SummaryTile
          label="Orders"
          value={orderCount}
          hint={isAuthenticated ? "View order history" : "Log in to view"}
          to="/orders"
          icon={Package}
        />
        <SummaryTile
          label="Wishlist"
          value={String(wishlist.count)}
          hint="Saved on this device"
          to="/wishlist"
          icon={Heart}
        />
        <SummaryTile
          label="In your bag"
          value={String(cart.count)}
          hint={cart.count > 0 ? "Review and check out" : "Bag is empty"}
          to="/cart"
          icon={ShoppingBag}
        />
      </div>

      {isAuthenticated && (
        <section className="mt-12">
          <SectionHeader
            title="Recent orders"
            action={
              <Button asChild variant="ghost" size="sm">
                <Link to="/orders">All orders</Link>
              </Button>
            }
          />
          {orders.isPending ? (
            <ListSkeleton rows={2} />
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
              description="Your demo orders will appear here."
            />
          ) : (
            <ul className="divide-y divide-border rounded-lg border border-border bg-card">
              {orders.data.slice(0, 3).map((o) => (
                <li key={o.id}>
                  <Link
                    to="/order/$orderId"
                    params={{ orderId: o.id }}
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 hover:bg-secondary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  >
                    <span className="text-sm">
                      <span className="font-mono text-xs">#{o.id.slice(-8).toUpperCase()}</span>
                      <span className="ml-3 text-muted-foreground">
                        {formatOrderDate(o.created_at)}
                      </span>
                    </span>
                    <span className="flex items-center gap-4">
                      <OrderStatusBadge status={o.status} demo={false} />
                      <span className="text-sm tabular-nums">
                        {formatMoney(o.total, o.currency)}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="mt-12">
        <SectionHeader
          title="Recommended for you"
          description="Ranked by the recommendation service from your recent browsing in this session."
        />
        {recs.isPending ? (
          <ListSkeleton rows={2} />
        ) : recs.isError ? (
          <ErrorState
            title="Recommendations unavailable"
            message={getApiErrorMessage(recs.error, "Recommendations could not be loaded.")}
            onRetry={() => void recs.refetch()}
          />
        ) : recs.data.length === 0 ? (
          <EmptyState
            title="No recommendations yet"
            description="Browse a few products and check back."
          />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {recs.data.map((r) => (
              <RecommendationCard key={r.id} recommendation={r} />
            ))}
          </div>
        )}
      </section>

      <section className="mt-12">
        <SectionHeader
          title="Top rated in the store"
          description={
            products.data
              ? `From ${products.data.total.toLocaleString("en-US")} products in the store catalogue.`
              : undefined
          }
          action={
            <Button asChild variant="ghost" size="sm">
              <Link to="/shop">Shop all</Link>
            </Button>
          }
        />
        {products.isPending ? (
          <ProductGridSkeleton count={4} />
        ) : products.isError ? (
          <ErrorState
            title="Products unavailable"
            message={getApiErrorMessage(products.error, "Products could not be loaded.")}
            onRetry={() => void products.refetch()}
          />
        ) : products.data.items.length === 0 ? (
          <EmptyState title="The store has no products yet" />
        ) : (
          <ProductGrid>
            {products.data.items.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </ProductGrid>
        )}
      </section>
    </AccountLayout>
  );
}

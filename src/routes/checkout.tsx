import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Info, Loader2, Lock, ShoppingBag } from "lucide-react";
import { toast } from "sonner";

import { OrderSummary } from "@/components/cart/order-summary";
import { formatPrice } from "@/lib/format";
import { ProductImage } from "@/components/catalog/product-card";
import { EmptyState, ErrorState, Notice } from "@/components/common/states";
import { useAuth } from "@/components/auth-context";
import { AppShell } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { placeOrder } from "@/lib/api/commerce";
import { getApiErrorMessage } from "@/lib/api/errors";
import { getShoppingSessionId } from "@/lib/api/tracking";
import { useCart } from "@/lib/store/cart-wishlist";
import { toCartLine } from "@/lib/store/cart-wishlist";

export const Route = createFileRoute("/checkout")({
  head: () => ({ meta: [{ title: "Checkout — CatalogIQ AI" }] }),
  component: CheckoutPage,
});

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={`step-${n}`} className="border-b border-border pb-8">
      <div className="mb-5 flex items-center gap-3">
        <span className="grid size-7 place-items-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
          {n}
        </span>
        <h2 id={`step-${n}`} className="font-display text-xl">
          {title}
        </h2>
      </div>
      {children}
    </section>
  );
}

function CheckoutPage() {
  const { items, count, total, clear } = useCart();
  const { user, isAuthenticated, isLoading } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const lines = items.map(toCartLine);
  const order = useMutation({
    mutationFn: () => placeOrder(lines, getShoppingSessionId()),
    onSuccess: (placed) => {
      clear();
      void queryClient.invalidateQueries({ queryKey: ["orders"] });
      toast.success(`Demo order placed (${placed.items.length} items). No payment was taken.`);
      void navigate({ to: "/order/$orderId", params: { orderId: placed.id } });
    },
  });

  if (items.length === 0 && !order.isPending) {
    return (
      <AppShell
        title="Checkout"
        breadcrumbs={[{ label: "Bag", to: "/cart" }, { label: "Checkout" }]}
      >
        <EmptyState
          icon={ShoppingBag}
          title="Nothing to check out"
          description="Your bag is empty. Add a few pieces first."
          action={
            <Button asChild>
              <Link to="/shop">Shop all</Link>
            </Button>
          }
        />
      </AppShell>
    );
  }

  return (
    <AppShell
      title="Checkout"
      breadcrumbs={[{ label: "Bag", to: "/cart" }, { label: "Checkout" }]}
      description="Review your details and items, then place a demo order."
    >
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[1fr_380px]">
        <div className="space-y-8">
          <Notice icon={Info} tone="brand">
            <strong className="font-medium">This is a demo checkout.</strong> Placing an order
            records it in your account and updates tracked stock, but no payment is requested or
            taken, and nothing is shipped.
          </Notice>

          <Step n={1} title="Customer">
            {isLoading ? (
              <p className="text-sm text-muted-foreground">Checking your session…</p>
            ) : isAuthenticated ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-secondary/60 px-4 py-3 text-sm">
                <div>
                  <p className="font-medium">{user?.full_name || "Signed in"}</p>
                  <p className="text-muted-foreground">{user?.email}</p>
                </div>
                <Button asChild variant="link" size="sm" className="px-0">
                  <Link to="/profile">Edit profile</Link>
                </Button>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  Orders are saved to your account, so log in or create an account to continue. Your
                  bag is kept.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button asChild>
                    <Link to="/login">Log in</Link>
                  </Button>
                  <Button asChild variant="outline">
                    <Link to="/signup">Create account</Link>
                  </Button>
                </div>
              </div>
            )}
          </Step>

          <Step n={2} title="Delivery">
            <p className="text-sm text-muted-foreground">
              Delivery isn&apos;t part of this demo store, so no address is collected.
            </p>
          </Step>

          <Step n={3} title={`Review items (${count})`}>
            <ul className="divide-y divide-border">
              {items.map(({ product, quantity }) => (
                <li key={product.id} className="flex items-center gap-4 py-3">
                  <div className="h-16 w-13 shrink-0 overflow-hidden rounded bg-secondary">
                    <ProductImage product={product} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm">{product.name}</p>
                    <p className="text-xs text-muted-foreground">Qty {quantity}</p>
                  </div>
                  <span className="text-sm tabular-nums">
                    {formatPrice(product.price * quantity, product.currency || "USD")}
                  </span>
                </li>
              ))}
            </ul>
            <Button asChild variant="link" size="sm" className="mt-2 px-0">
              <Link to="/cart">Edit bag</Link>
            </Button>
          </Step>

          {order.isError && (
            <ErrorState
              title="The order wasn't placed"
              message={getApiErrorMessage(
                order.error,
                "Could not place the order. Please try again.",
              )}
              onRetry={() => order.mutate()}
              retryLabel="Try again"
            />
          )}
        </div>

        <OrderSummary subtotal={total} count={count}>
          <Button
            size="lg"
            className="w-full"
            disabled={!isAuthenticated || order.isPending}
            onClick={() => order.mutate()}
          >
            {order.isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Lock className="size-4" />
            )}
            {order.isPending ? "Placing order…" : "Place demo order"}
          </Button>
          {!isAuthenticated && !isLoading && (
            <p className="text-center text-xs text-muted-foreground">Log in to place the order.</p>
          )}
        </OrderSummary>
      </div>
    </AppShell>
  );
}

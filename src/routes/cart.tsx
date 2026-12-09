import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Info, ShoppingBag } from "lucide-react";

import { CartLine } from "@/components/cart/cart-line";
import { OrderSummary } from "@/components/cart/order-summary";
import { EmptyState, Notice } from "@/components/common/states";
import { AppShell } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { useCart } from "@/lib/store/cart-wishlist";
import { lineKey, toCartLine } from "@/lib/store/cart-wishlist";

export const Route = createFileRoute("/cart")({
  head: () => ({ meta: [{ title: "Shopping bag — CatalogIQ AI" }] }),
  component: CartPage,
});

function CartPage() {
  const { items, count, total, updateQuantity, removeItem, clear } = useCart();

  return (
    <AppShell
      title="Shopping bag"
      breadcrumbs={[{ label: "Home", to: "/" }, { label: "Bag" }]}
      actions={
        items.length > 0 ? (
          <Button variant="ghost" size="sm" onClick={() => clear()}>
            Remove all
          </Button>
        ) : undefined
      }
    >
      {items.length === 0 ? (
        <EmptyState
          icon={ShoppingBag}
          title="Your bag is empty"
          description="Browse the store or let the AI stylist put a look together for you."
          action={
            <>
              <Button asChild>
                <Link to="/shop">Shop all</Link>
              </Button>
              <Button asChild variant="outline">
                <Link to="/stylist">Try the AI stylist</Link>
              </Button>
            </>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-[1fr_380px]">
          <div>
            <ul className="divide-y divide-border border-y border-border">
              {items.map((item) => (
                <CartLine
                  key={lineKey(item)}
                  item={item}
                  onQuantity={(q) => updateQuantity(lineKey(item), q)}
                  onRemove={() => removeItem(lineKey(item))}
                />
              ))}
            </ul>
            <Button asChild variant="link" className="mt-4 px-0">
              <Link to="/shop">Continue shopping</Link>
            </Button>
          </div>
          <OrderSummary subtotal={total} count={count}>
            <Button asChild size="lg" className="w-full">
              <Link to="/checkout">
                Continue to checkout <ArrowRight className="size-4" />
              </Link>
            </Button>
            <Notice icon={Info}>Demo store: no payment details are requested or taken.</Notice>
          </OrderSummary>
        </div>
      )}
    </AppShell>
  );
}

import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ShoppingBag } from "lucide-react";

import { CartLine } from "@/components/cart/cart-line";
import { formatPrice } from "@/lib/format";
import { useAuth } from "@/components/auth-context";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { putServerCart } from "@/lib/api/commerce";
import { useCart } from "@/lib/store/cart-wishlist";
import { lineKey, toCartLine } from "@/lib/store/cart-wishlist";

/** Keeps the server cart in step for signed-in users (best effort, debounced). */
function useServerCartSync() {
  const { items } = useCart();
  const { isAuthenticated } = useAuth();
  const linesKey = JSON.stringify(items.map(toCartLine));
  const firstSync = useRef(true);
  useEffect(() => {
    if (!isAuthenticated) return;
    if (firstSync.current) {
      firstSync.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      void putServerCart(JSON.parse(linesKey)).catch(() => undefined);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [linesKey, isAuthenticated]);
}

export function CartSheet() {
  const { items, count, total, updateQuantity, removeItem } = useCart();
  const [isOpen, setIsOpen] = useState(false);
  useServerCartSync();
  const close = () => setIsOpen(false);

  return (
    <Sheet open={isOpen} onOpenChange={setIsOpen}>
      <SheetTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={`Shopping cart with ${count} items`}
        >
          <ShoppingBag className="size-[18px]" />
          {count > 0 && (
            <span className="absolute right-0.5 top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-semibold leading-none text-primary-foreground">
              {count > 99 ? "99+" : count}
            </span>
          )}
        </Button>
      </SheetTrigger>

      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
        <SheetHeader className="border-b border-border px-6 py-5">
          <SheetTitle className="font-display text-xl font-bold">
            Your bag {count > 0 && <span className="text-muted-foreground">({count})</span>}
          </SheetTitle>
          <SheetDescription className="sr-only">Items in your shopping bag</SheetDescription>
        </SheetHeader>

        {items.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
            <span className="grid size-14 place-items-center rounded-full bg-secondary text-muted-foreground">
              <ShoppingBag className="size-6 stroke-[1.25]" />
            </span>
            <p className="font-display text-lg">Your bag is empty</p>
            <p className="text-sm text-muted-foreground">
              Pieces you add from the store will appear here.
            </p>
            <Button asChild className="mt-3" onClick={close}>
              <Link to="/shop">Start shopping</Link>
            </Button>
          </div>
        ) : (
          <>
            <ul className="flex-1 divide-y divide-border overflow-y-auto px-6">
              {items.map((item) => (
                <CartLine
                  key={lineKey(item)}
                  item={item}
                  compact
                  onNavigate={close}
                  onQuantity={(q) => updateQuantity(lineKey(item), q)}
                  onRemove={() => removeItem(lineKey(item))}
                />
              ))}
            </ul>
            <div className="space-y-4 border-t border-border bg-secondary/40 px-6 py-5">
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Subtotal</span>
                <span className="font-medium tabular-nums">{formatPrice(total)}</span>
              </div>
              <p className="text-xs text-muted-foreground">
                Demo checkout — the server confirms prices and no payment is taken.
              </p>
              <div className="grid gap-2">
                <Button asChild size="lg" onClick={close}>
                  <Link to="/checkout">Checkout</Link>
                </Button>
                <Button asChild size="lg" variant="outline" onClick={close}>
                  <Link to="/cart">View bag</Link>
                </Button>
              </div>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

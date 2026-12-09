import { createFileRoute, Link } from "@tanstack/react-router";
import { Heart, Info } from "lucide-react";

import { AccountLayout } from "@/components/account/account-layout";
import { ProductCard, ProductGrid } from "@/components/catalog/product-card";
import { EmptyState, Notice } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { useWishlist } from "@/lib/store/cart-wishlist";

export const Route = createFileRoute("/wishlist")({
  head: () => ({ meta: [{ title: "Wishlist — CatalogIQ AI" }] }),
  component: WishlistPage,
});

function WishlistPage() {
  const { items, count } = useWishlist();

  return (
    <AccountLayout
      title="Wishlist"
      description={count > 0 ? `${count} saved ${count === 1 ? "piece" : "pieces"}` : undefined}
    >
      <Notice icon={Info} className="mb-8">
        Your wishlist is saved in this browser only. It isn&apos;t synced to your account, so it
        won&apos;t appear on other devices.
      </Notice>
      {items.length === 0 ? (
        <EmptyState
          icon={Heart}
          title="Nothing saved yet"
          description="Tap the heart on any product to keep it here for later."
          action={
            <Button asChild>
              <Link to="/shop">Browse the store</Link>
            </Button>
          }
        />
      ) : (
        <ProductGrid dense>
          {items.map(({ product }) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </ProductGrid>
      )}
    </AccountLayout>
  );
}

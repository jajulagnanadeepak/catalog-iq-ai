import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Check, Heart, ImageOff, ShoppingBag, Star } from "lucide-react";
import { toast } from "sonner";

import { Price } from "@/components/catalog/price";
import { hasRealPrice } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Product } from "@/lib/api/types";
import { trackShoppingEvent } from "@/lib/api/tracking";
import { needsVariantChoice, useCart, useWishlist } from "@/lib/store/cart-wishlist";

interface ProductCardProps {
  product: Product;
  /** A backend-computed score, shown as a raw number (it is not a percentage). */
  score?: number | undefined;
  /** What the score is, for example "Relevance" or "Similarity". */
  scoreLabel?: string | undefined;
  /** Tooltip explaining how the score was computed. */
  scoreDescription?: string | undefined;
  /** Optional caption above the card, e.g. a budget allocation. */
  eyebrow?: string | undefined;
  className?: string | undefined;
}

export function ProductImage({
  product,
  className,
  sizes,
}: {
  product: Pick<Product, "image" | "name">;
  className?: string;
  sizes?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (!product.image?.trim() || failed) {
    return (
      <div
        className={cn(
          "flex size-full flex-col items-center justify-center gap-2 bg-secondary text-muted-foreground",
          className,
        )}
        role="img"
        aria-label={`${product.name}: image unavailable`}
      >
        <ImageOff className="size-6 stroke-[1.25]" aria-hidden="true" />
        <span className="text-[11px] font-medium">Image unavailable</span>
      </div>
    );
  }
  return (
    <img
      src={product.image}
      alt={product.name}
      loading="lazy"
      decoding="async"
      sizes={sizes}
      onError={() => setFailed(true)}
      className={cn("size-full object-cover object-center", className)}
    />
  );
}

export function ProductCard({
  product,
  score,
  scoreLabel = "Score",
  scoreDescription,
  eyebrow,
  className,
}: ProductCardProps) {
  const { isWishlisted: checkWishlist, toggle: toggleWishlist } = useWishlist();
  const { addItem: addToCart } = useCart();
  const isWishlisted = checkWishlist(product.id);
  const [justAdded, setJustAdded] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const isReference = product.purchasable === false;
  const canBuy = !isReference && product.inStock && hasRealPrice(product);

  const handleAddToCart = () => {
    if (!product.inStock) {
      toast.error("This product is currently out of stock.");
      return;
    }
    if (!hasRealPrice(product)) {
      toast.error("Price is unavailable for this product.");
      return;
    }
    addToCart(product, 1);
    void trackShoppingEvent("cart", { id: product.id, category: product.category });
    setJustAdded(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setJustAdded(false), 1600);
    toast.success(`${product.name} added to cart.`);
  };

  const handleWishlist = () => {
    const result = toggleWishlist(product);
    void trackShoppingEvent("wishlist", { id: product.id, category: product.category });
    toast.success(
      result.isWishlisted
        ? `${product.name} added to your wishlist.`
        : `${product.name} removed from your wishlist.`,
    );
  };

  return (
    <article className={cn("group relative flex h-full flex-col", className)}>
      {eyebrow && <p className="eyebrow mb-2">{eyebrow}</p>}
      <div className="relative overflow-hidden rounded-md bg-secondary">
        <div className="aspect-[4/5] w-full">
          <ProductImage
            product={product}
            sizes="(min-width: 1024px) 25vw, 50vw"
            className="transition-transform duration-700 ease-out group-hover:scale-[1.03]"
          />
        </div>

        <div className="pointer-events-none absolute inset-x-2.5 top-2.5 z-10 flex items-start justify-between gap-2">
          <div className="flex flex-col items-start gap-1.5">
            {score != null && Number.isFinite(score) && (
              <span
                title={scoreDescription}
                className="rounded-sm bg-background/90 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-foreground backdrop-blur"
              >
                {scoreLabel} {score.toFixed(2)}
              </span>
            )}
            {!isReference && !product.inStock && (
              <span className="rounded-sm bg-primary px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-primary-foreground">
                Out of stock
              </span>
            )}
            {isReference && (
              <span className="rounded-sm bg-background/90 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground backdrop-blur">
                Reference
              </span>
            )}
          </div>
          <button
            type="button"
            aria-pressed={isWishlisted}
            aria-label={
              isWishlisted
                ? `Remove ${product.name} from wishlist`
                : `Add ${product.name} to wishlist`
            }
            onClick={handleWishlist}
            className="pointer-events-auto grid size-9 place-items-center rounded-full bg-background/90 text-foreground backdrop-blur transition hover:bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Heart
              className={cn("size-4", isWishlisted && "fill-brand text-brand")}
              aria-hidden="true"
            />
          </button>
        </div>

        {canBuy && needsVariantChoice(product) && (
          <div className="absolute inset-x-2.5 bottom-2.5 z-10 translate-y-1 opacity-0 transition duration-300 group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:translate-y-0 group-focus-within:opacity-100 [@media(hover:none)]:translate-y-0 [@media(hover:none)]:opacity-100">
            <Link
              to="/product/$productId"
              params={{ productId: product.id }}
              aria-label={`Choose options for ${product.name}`}
              className="flex h-10 w-full items-center justify-center gap-2 rounded-md bg-background/95 text-xs font-semibold uppercase tracking-wider text-foreground shadow-sm backdrop-blur transition hover:bg-primary hover:text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Choose options
            </Link>
          </div>
        )}
        {canBuy && !needsVariantChoice(product) && (
          <div className="absolute inset-x-2.5 bottom-2.5 z-10 translate-y-1 opacity-0 transition duration-300 group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:translate-y-0 group-focus-within:opacity-100 [@media(hover:none)]:translate-y-0 [@media(hover:none)]:opacity-100">
            <button
              type="button"
              onClick={handleAddToCart}
              aria-label={`Add ${product.name} to bag`}
              className="flex h-10 w-full items-center justify-center gap-2 rounded-md bg-background/95 text-xs font-semibold uppercase tracking-wider text-foreground shadow-sm backdrop-blur transition hover:bg-primary hover:text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {justAdded ? (
                <>
                  <Check className="size-4" aria-hidden="true" /> Added
                </>
              ) : (
                <>
                  <ShoppingBag className="size-4" aria-hidden="true" /> Add to bag
                </>
              )}
            </button>
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-1 pt-3">
        <p className="truncate text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          {product.brand || product.category}
        </p>
        <h3 className="line-clamp-2 text-sm leading-snug text-foreground">
          <Link
            to="/product/$productId"
            params={{ productId: product.id }}
            onClick={() => {
              void trackShoppingEvent("view", { id: product.id, category: product.category });
            }}
            className="after:absolute after:inset-0 after:content-[''] hover:underline hover:underline-offset-4 focus-visible:underline focus-visible:outline-none"
          >
            {product.name}
          </Link>
        </h3>
        <div className="mt-auto flex items-center justify-between gap-2 pt-1">
          <Price product={product} size="sm" />
          {!isReference && product.rating > 0 && (
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              <Star className="size-3 fill-foreground text-foreground" aria-hidden="true" />
              <span className="sr-only">Rated </span>
              {product.rating.toFixed(1)}
            </span>
          )}
        </div>
      </div>
    </article>
  );
}

export function ProductGrid({
  children,
  className,
  dense = false,
}: {
  children: React.ReactNode;
  className?: string;
  dense?: boolean;
}) {
  return (
    <div
      className={cn(
        "grid grid-cols-2 gap-x-4 gap-y-8 sm:gap-x-5",
        dense ? "md:grid-cols-3" : "md:grid-cols-3 xl:grid-cols-4",
        className,
      )}
    >
      {children}
    </div>
  );
}

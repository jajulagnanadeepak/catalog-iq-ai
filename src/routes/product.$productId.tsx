import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Heart, Info, MessageCircle, PackageSearch, ShoppingBag, Star } from "lucide-react";
import { toast } from "sonner";
import { useEffect, useRef, useState } from "react";

import { QuantityStepper } from "@/components/cart/cart-line";
import { Price } from "@/components/catalog/price";
import { hasRealPrice } from "@/lib/format";
import { ProductCard, ProductGrid, ProductImage } from "@/components/catalog/product-card";
import { ProductDetailSkeleton, ProductGridSkeleton } from "@/components/catalog/skeletons";
import { EmptyState, ErrorState, Notice, SectionHeader } from "@/components/common/states";
import { AppShell } from "@/components/layout/app-shell";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { getApiErrorMessage, NotFoundError } from "@/lib/api/errors";
import { getProduct, getProducts, getRecommendations } from "@/lib/api/services";
import { trackShoppingEvent } from "@/lib/api/tracking";
import { useCart, useWishlist } from "@/lib/store/cart-wishlist";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/product/$productId")({
  head: () => ({
    meta: [
      { title: "Product details — CatalogIQ AI" },
      { name: "description", content: "Product details, availability and related pieces." },
    ],
  }),
  component: ProductPage,
});

function ProductPage() {
  const { productId } = Route.useParams();
  const [quantity, setQuantity] = useState(1);

  const product = useQuery({
    queryKey: ["product", productId],
    queryFn: () => getProduct(productId),
    // A missing product will not appear on retry; other errors get two retries.
    retry: (failureCount, error) => !(error instanceof NotFoundError) && failureCount < 2,
  });
  const p = product.data;

  const related = useQuery({
    queryKey: ["products", "related", p?.category ?? null],
    queryFn: () =>
      getProducts({
        pageSize: 5,
        sort: "rating",
        ...(p?.purchasable !== false && p?.category ? { category: p.category } : {}),
      }),
    enabled: p !== undefined,
  });
  const recs = useQuery({
    queryKey: ["recommend", 4],
    queryFn: () => getRecommendations(4),
    enabled: p !== undefined,
  });

  const hasPrice = p !== undefined && hasRealPrice(p);
  const isReference = p?.purchasable === false;
  const canBuy = p !== undefined && !isReference && p.inStock && hasPrice;

  // Track one view per product while this page stays mounted.
  const trackedViewKey = useRef<string | null>(null);
  const currentId = p?.id;
  const currentCategory = p?.category;
  useEffect(() => {
    if (!currentId) return;
    const viewKey = `${currentId}:${currentCategory ?? ""}`;
    if (trackedViewKey.current === viewKey) return;
    trackedViewKey.current = viewKey;
    void trackShoppingEvent("view", { id: currentId, category: currentCategory });
  }, [currentId, currentCategory]);

  useEffect(() => setQuantity(1), [productId]);

  const { addItem: addToCart } = useCart();
  const { isWishlisted: checkWishlisted, toggle: toggleWishlist } = useWishlist();
  const isWishlisted = p ? checkWishlisted(p.id) : false;

  const handleAddToCart = () => {
    if (!p) return;
    if (!p.inStock) {
      toast.error("This product is currently out of stock.");
      return;
    }
    if (!hasPrice) {
      toast.error("Price is unavailable for this product.");
      return;
    }
    addToCart(p, quantity);
    void trackShoppingEvent("cart", { id: p.id, category: p.category });
    toast.success(`${p.name} added to cart`);
  };

  const handleSaveToWishlist = () => {
    if (!p) return;
    const result = toggleWishlist(p);
    void trackShoppingEvent("wishlist", { id: p.id, category: p.category });
    toast.success(
      result.isWishlisted
        ? `${p.name} added to your wishlist`
        : `${p.name} removed from your wishlist`,
    );
  };

  if (product.isError && product.error instanceof NotFoundError) {
    return (
      <AppShell
        title="Product not found"
        breadcrumbs={[
          { label: "Home", to: "/" },
          { label: "Shop", to: "/shop" },
          { label: "Not found" },
        ]}
      >
        <EmptyState
          icon={PackageSearch}
          title="We couldn't find this product"
          description="It may have been removed, or the link may be wrong. Some search results from the full reference catalogue don't have a product page."
          action={
            <>
              <Button asChild>
                <Link to="/shop">Browse the store</Link>
              </Button>
              <Button asChild variant="outline">
                <Link to="/search">Search</Link>
              </Button>
            </>
          }
        />
      </AppShell>
    );
  }

  if (product.isError) {
    return (
      <AppShell
        title="Product unavailable"
        breadcrumbs={[
          { label: "Home", to: "/" },
          { label: "Shop", to: "/shop" },
        ]}
      >
        <ErrorState
          title="Product unavailable"
          message={getApiErrorMessage(
            product.error,
            "There was a problem loading this product. Please try again.",
          )}
          onRetry={() => void product.refetch()}
        />
      </AppShell>
    );
  }

  const relatedItems = (related.data?.items ?? []).filter((item) => item.id !== p?.id).slice(0, 4);
  const recItems = (recs.data ?? []).filter((r) => r.product.id !== p?.id).slice(0, 4);

  return (
    <AppShell
      title={p?.name ?? "Product"}
      hideTitle
      contentClassName="pt-2"
      breadcrumbs={[
        { label: "Home", to: "/" },
        { label: "Shop", to: "/shop" },
        ...(p && !isReference
          ? [{ label: p.category, to: "/shop", search: { category: p.category } }]
          : []),
        { label: p?.name ?? "Product" },
      ]}
    >
      {product.isPending || !p ? (
        <ProductDetailSkeleton />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-10 lg:grid-cols-[1.15fr_1fr] lg:gap-16">
            <div className="overflow-hidden rounded-md bg-secondary lg:sticky lg:top-32 lg:h-fit">
              <div className="aspect-[4/5] w-full">
                <ProductImage product={p} sizes="(min-width: 1024px) 55vw, 100vw" />
              </div>
            </div>

            <div className="lg:py-4">
              <p className="eyebrow">{p.brand || p.category}</p>
              <h2 className="mt-3 text-3xl leading-tight sm:text-4xl">{p.name}</h2>

              {isReference ? (
                <div className="mt-4 space-y-3">
                  <span className="inline-block rounded-full border border-border px-3 py-1 text-xs text-muted-foreground">
                    Catalogue reference item
                  </span>
                  <p className="text-sm text-muted-foreground">
                    Not sold here: this article has no price, stock or rating data.
                  </p>
                </div>
              ) : (
                p.rating > 0 && (
                  <p className="mt-3 flex items-center gap-1.5 text-sm text-muted-foreground">
                    <Star className="size-4 fill-foreground text-foreground" aria-hidden="true" />
                    <span className="text-foreground">{p.rating.toFixed(1)}</span>
                    {p.reviews > 0 && <span>· {p.reviews.toLocaleString("en-US")} reviews</span>}
                  </p>
                )
              )}

              <div className="mt-6">
                <Price product={p} size="lg" />
              </div>

              {!isReference && (
                <p
                  className={cn(
                    "mt-3 flex items-center gap-2 text-sm",
                    p.inStock ? "text-success" : "text-muted-foreground",
                  )}
                >
                  <span className="size-2 rounded-full bg-current" aria-hidden="true" />
                  {p.inStock ? "In stock" : "Out of stock"}
                </p>
              )}

              {p.description && (
                <p className="mt-6 max-w-prose leading-relaxed text-muted-foreground">
                  {p.description}
                </p>
              )}

              {(p.colors.length > 0 || p.sizes.length > 0) && (
                <div className="mt-8 space-y-5">
                  {p.colors.length > 0 && (
                    <div>
                      <p className="text-sm font-medium">Colours</p>
                      <ul className="mt-2 flex flex-wrap gap-2">
                        {p.colors.map((c) => (
                          <li
                            key={c}
                            className="rounded-full border border-border px-3 py-1 text-xs"
                          >
                            {c}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {p.sizes.length > 0 && (
                    <div>
                      <p className="text-sm font-medium">Sizes made</p>
                      <ul className="mt-2 flex flex-wrap gap-2">
                        {p.sizes.map((s) => (
                          <li
                            key={s}
                            className="grid h-9 min-w-11 place-items-center rounded-md border border-border px-3 text-xs"
                          >
                            {s}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {!isReference && (
                    <p className="text-xs text-muted-foreground">
                      The demo checkout doesn&apos;t record a size or colour per order line.
                    </p>
                  )}
                </div>
              )}

              <div className="mt-8 flex flex-wrap items-center gap-3">
                {canBuy && (
                  <QuantityStepper
                    value={quantity}
                    onChange={(q) => setQuantity(Math.max(1, Math.min(20, q)))}
                    max={20}
                    label="Quantity"
                  />
                )}
                <Button
                  size="lg"
                  className="min-w-48 flex-1"
                  disabled={!canBuy}
                  onClick={handleAddToCart}
                >
                  <ShoppingBag className="size-4" />
                  Add to cart
                </Button>
                <Button
                  size="icon-lg"
                  variant="outline"
                  onClick={handleSaveToWishlist}
                  aria-pressed={isWishlisted}
                  aria-label={isWishlisted ? "Remove from wishlist" : "Save to wishlist"}
                >
                  <Heart className={cn("size-4", isWishlisted && "fill-brand text-brand")} />
                </Button>
              </div>

              <Accordion
                type="multiple"
                defaultValue={["details"]}
                className="mt-10 border-t border-border"
              >
                <AccordionItem value="details">
                  <AccordionTrigger>Details</AccordionTrigger>
                  <AccordionContent>
                    <dl className="grid grid-cols-[120px_1fr] gap-y-2 text-sm">
                      {p.brand && (
                        <>
                          <dt className="text-muted-foreground">Brand</dt>
                          <dd>{p.brand}</dd>
                        </>
                      )}
                      <dt className="text-muted-foreground">Category</dt>
                      <dd>{p.category}</dd>
                      {p.tags.length > 0 && (
                        <>
                          <dt className="text-muted-foreground">Notes</dt>
                          <dd className="capitalize">{p.tags.join(", ")}</dd>
                        </>
                      )}
                      <dt className="text-muted-foreground">Product ID</dt>
                      <dd className="font-mono text-xs">{p.id}</dd>
                    </dl>
                  </AccordionContent>
                </AccordionItem>
                <AccordionItem value="delivery">
                  <AccordionTrigger>Delivery &amp; payment</AccordionTrigger>
                  <AccordionContent>
                    <Notice icon={Info}>
                      This is a demo store. Orders are recorded in your account, but no payment is
                      taken and nothing ships.
                    </Notice>
                  </AccordionContent>
                </AccordionItem>
              </Accordion>

              <Link
                to="/copilot"
                className="mt-6 inline-flex items-center gap-2 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
              >
                <MessageCircle className="size-4" aria-hidden="true" /> Not sure? Ask the shopping
                copilot
              </Link>
            </div>
          </div>

          <section className="mt-24">
            <SectionHeader
              title="More from the catalog"
              eyebrow={!isReference ? p.category : undefined}
              action={
                <Button asChild variant="ghost" size="sm">
                  <Link to="/shop" search={!isReference ? { category: p.category } : {}}>
                    View all
                  </Link>
                </Button>
              }
            />
            {related.isPending ? (
              <ProductGridSkeleton count={4} />
            ) : related.isError ? (
              <p className="text-sm text-muted-foreground">Related products could not be loaded.</p>
            ) : relatedItems.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No other products in this category yet.
              </p>
            ) : (
              <ProductGrid>
                {relatedItems.map((item) => (
                  <ProductCard key={item.id} product={item} />
                ))}
              </ProductGrid>
            )}
          </section>

          {recItems.length > 0 && (
            <section className="mt-20">
              <SectionHeader
                title="Recommended for you"
                eyebrow="AI recommendations"
                description="Ranked by the recommendation service from your browsing in this session."
              />
              <ProductGrid>
                {recItems.map((r) => (
                  <ProductCard key={r.id} product={r.product} />
                ))}
              </ProductGrid>
            </section>
          )}
        </>
      )}
    </AppShell>
  );
}

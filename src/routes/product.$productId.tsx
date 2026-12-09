import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Heart, MessageCircle, PackageSearch, ShoppingBag, Star, Zap } from "lucide-react";
import { toast } from "sonner";
import { Fragment, useEffect, useRef, useState } from "react";

import { QuantityStepper } from "@/components/cart/cart-line";
import { Price } from "@/components/catalog/price";
import { hasRealPrice } from "@/lib/format";
import { ProductCard, ProductGrid } from "@/components/catalog/product-card";
import {
  OptionPicker,
  ProductGallery,
  SizeChartDialog,
} from "@/components/catalog/product-detail-parts";
import { recordProductView, useRecentlyViewed } from "@/lib/recent";
import { ProductDetailSkeleton, ProductGridSkeleton } from "@/components/catalog/skeletons";
import { EmptyState, ErrorState, SectionHeader } from "@/components/common/states";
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
  const [size, setSize] = useState<string | undefined>();
  const [color, setColor] = useState<string | undefined>();
  const [variantError, setVariantError] = useState(false);
  const navigate = useNavigate();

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

  useEffect(() => {
    setQuantity(1);
    setVariantError(false);
    setSize(undefined);
    setColor(undefined);
  }, [productId]);

  // Single-option products need no choice.
  useEffect(() => {
    if (!p) return;
    if (p.sizes.length === 1) setSize(p.sizes[0]);
    if (p.colors.length === 1) setColor(p.colors[0]);
    recordProductView(p);
  }, [p]);

  const recentlyViewed = useRecentlyViewed(p?.id);

  const { addItem: addToCart } = useCart();
  const { isWishlisted: checkWishlisted, toggle: toggleWishlist } = useWishlist();
  const isWishlisted = p ? checkWishlisted(p.id) : false;

  const needsSize = (p?.sizes.length ?? 0) > 1;
  const needsColor = (p?.colors.length ?? 0) > 1;

  /** Adds the chosen variant; returns false (and shows why) when it can't. */
  const addChosen = (): boolean => {
    if (!p) return false;
    if (!p.inStock) {
      toast.error("This product is currently out of stock.");
      return false;
    }
    if (!hasPrice) {
      toast.error("Price is unavailable for this product.");
      return false;
    }
    if ((needsSize && !size) || (needsColor && !color)) {
      setVariantError(true);
      return false;
    }
    addToCart(p, quantity, { size, color });
    void trackShoppingEvent("cart", { id: p.id, category: p.category });
    return true;
  };

  const handleAddToCart = () => {
    if (addChosen() && p) toast.success(`${p.name} added to cart`);
  };

  const handleBuyNow = () => {
    if (addChosen()) void navigate({ to: "/checkout" });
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
          <div className="grid grid-cols-1 gap-10 lg:grid-cols-[1.15fr_1fr] lg:gap-14">
            <ProductGallery product={p} />

            <div className="lg:py-2">
              <div className="flex flex-wrap items-center gap-2">
                {p.brand && (
                  <Link
                    to="/shop"
                    search={{ brand: p.brand }}
                    className="text-sm font-semibold text-primary hover:underline underline-offset-4"
                  >
                    {p.brand}
                  </Link>
                )}
                {p.demo && (
                  <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                    Demo catalogue item
                  </span>
                )}
              </div>
              <h2 className="mt-2 text-3xl leading-tight sm:text-4xl">{p.name}</h2>

              {isReference ? (
                <div className="mt-4 space-y-3">
                  <span className="inline-block rounded-full border border-border px-3 py-1 text-xs text-muted-foreground">
                    Catalogue reference item
                  </span>
                  <p className="text-sm text-muted-foreground">
                    Not sold here: this article has no price, stock or rating data.
                  </p>
                </div>
              ) : p.rating > 0 ? (
                <p className="mt-3 flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
                  <Star className="size-4 fill-amber-400 text-amber-400" aria-hidden="true" />
                  <span className="font-semibold text-foreground">{p.rating.toFixed(1)}</span>
                  {p.reviews > 0 && <span>· {p.reviews.toLocaleString("en-US")} ratings</span>}
                  <span className="text-xs">
                    (seeded demo rating, not verified customer reviews)
                  </span>
                </p>
              ) : (
                <p className="mt-3 text-sm text-muted-foreground">No ratings yet.</p>
              )}

              <div className="mt-5 flex flex-wrap items-baseline gap-3">
                <Price product={p} size="lg" />
                {p.originalPrice != null && p.originalPrice > p.price && (
                  <span className="rounded-md bg-destructive/10 px-2 py-0.5 text-xs font-semibold text-destructive">
                    Save {Math.round((1 - p.price / p.originalPrice) * 100)}%
                  </span>
                )}
              </div>

              {!isReference && (
                <p
                  className={cn(
                    "mt-3 flex items-center gap-2 text-sm font-medium",
                    p.inStock ? "text-success" : "text-destructive",
                  )}
                >
                  <span className="size-2 rounded-full bg-current" aria-hidden="true" />
                  {p.inStock ? "In stock" : "Out of stock"}
                </p>
              )}

              {p.description && (
                <p className="mt-5 max-w-prose leading-relaxed text-muted-foreground">
                  {p.description}
                </p>
              )}

              {!isReference && (p.colors.length > 0 || p.sizes.length > 0) && (
                <div className="mt-7 space-y-5">
                  {p.colors.length > 0 && (
                    <OptionPicker
                      label="Colour"
                      options={p.colors}
                      value={color}
                      onChange={setColor}
                      error={variantError && needsColor ? "Choose a colour." : null}
                    />
                  )}
                  {p.sizes.length > 0 && (
                    <div>
                      <OptionPicker
                        label="Size"
                        options={p.sizes}
                        value={size}
                        onChange={setSize}
                        square
                        error={variantError && needsSize ? "Choose a size." : null}
                      />
                      {p.sizes.length > 1 && (
                        <div className="mt-2">
                          <SizeChartDialog category={p.category} />
                        </div>
                      )}
                    </div>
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
                  variant="outline"
                  className="min-w-40 flex-1 border-primary text-primary hover:bg-accent hover:text-primary"
                  disabled={!canBuy}
                  onClick={handleAddToCart}
                >
                  <ShoppingBag className="size-4" />
                  Add to cart
                </Button>
                <Button
                  size="lg"
                  className="min-w-40 flex-1"
                  disabled={!canBuy}
                  onClick={handleBuyNow}
                >
                  <Zap className="size-4" />
                  Buy now
                </Button>
                <Button
                  size="icon-lg"
                  variant="outline"
                  onClick={handleSaveToWishlist}
                  aria-pressed={isWishlisted}
                  aria-label={isWishlisted ? "Remove from wishlist" : "Save to wishlist"}
                >
                  <Heart
                    className={cn("size-4", isWishlisted && "fill-destructive text-destructive")}
                  />
                </Button>
              </div>

              <Accordion
                type="multiple"
                defaultValue={["details"]}
                className="mt-10 border-t border-border"
              >
                <AccordionItem value="details">
                  <AccordionTrigger>Product details</AccordionTrigger>
                  <AccordionContent>
                    <dl className="grid grid-cols-[130px_1fr] gap-y-2 text-sm">
                      {p.brand && (
                        <>
                          <dt className="text-muted-foreground">Brand</dt>
                          <dd>{p.brand}</dd>
                        </>
                      )}
                      <dt className="text-muted-foreground">Category</dt>
                      <dd>{p.productType ? `${p.category} · ${p.productType}` : p.category}</dd>
                      {Object.entries(p.specs ?? {}).map(([k, v]) => (
                        <Fragment key={k}>
                          <dt className="text-muted-foreground">{k}</dt>
                          <dd>{v}</dd>
                        </Fragment>
                      ))}
                      {p.sku && (
                        <>
                          <dt className="text-muted-foreground">SKU</dt>
                          <dd className="font-mono text-xs">{p.sku}</dd>
                        </>
                      )}
                      {p.tags.length > 0 && (
                        <>
                          <dt className="text-muted-foreground">Good for</dt>
                          <dd className="capitalize">{p.tags.slice(0, 6).join(", ")}</dd>
                        </>
                      )}
                    </dl>
                  </AccordionContent>
                </AccordionItem>
                <AccordionItem value="delivery">
                  <AccordionTrigger>Shipping &amp; returns</AccordionTrigger>
                  <AccordionContent>
                    <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
                      <li>Shipping cost and tax are calculated at checkout.</li>
                      <li>
                        Eligible orders can be cancelled from your order page before they ship, and
                        returns can be requested after delivery.
                      </li>
                      <li>
                        This is a demo store: no carrier is connected, so live tracking and delivery
                        dates are not available.
                      </li>
                    </ul>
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
              title="You may also like"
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

          {recentlyViewed.length > 0 && (
            <section className="mt-20">
              <SectionHeader title="Recently viewed" eyebrow="Your history on this device" />
              <ProductGrid>
                {recentlyViewed.slice(0, 4).map((item) => (
                  <ProductCard key={item.id} product={item} />
                ))}
              </ProductGrid>
            </section>
          )}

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

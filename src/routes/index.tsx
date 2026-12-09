import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ArrowUpRight } from "lucide-react";

import { SearchBar } from "@/components/catalog/search-bar";
import { ProductCard, ProductGrid, ProductImage } from "@/components/catalog/product-card";
import { ProductGridSkeleton } from "@/components/catalog/skeletons";
import { RecommendationCard } from "@/components/catalog/recommendation-card";
import { ErrorState, SectionHeader } from "@/components/common/states";
import { useAuth } from "@/components/auth-context";
import { StoreLayout } from "@/components/layout/app-shell";
import { AI_TOOLS, SHOP_CATEGORIES } from "@/components/layout/nav-config";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getApiErrorMessage } from "@/lib/api/errors";
import { getProductFacets, getProducts, getRecommendations, getSeasonal } from "@/lib/api/services";
import type { Product, ProductQuery } from "@/lib/api/types";
import { useRecentlyViewed } from "@/lib/recent";
import { Newsletter } from "@/components/common/newsletter";
import { currentSeason } from "@/lib/format";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "CatalogIQ — a considered wardrobe, found by describing it" },
      {
        name: "description",
        content:
          "Shop outerwear, knitwear, footwear and bags with semantic search, an AI stylist, visual search and a budget planner.",
      },
    ],
  }),
  component: HomePage,
});

const HERO_QUERIES = [
  "warm coat for rainy commutes",
  "white sneakers for everyday",
  "linen for a summer wedding",
];

function Hero({ products }: { products: Product[] | undefined }) {
  const navigate = useNavigate();
  const pick = (id: string) => products?.find((p) => p.id === id);
  const a = pick("p-117") ?? products?.[0];
  const b = pick("p-001") ?? products?.[1];
  return (
    <section className="container-page grid grid-cols-1 items-center gap-10 py-10 sm:py-14 lg:grid-cols-[1.05fr_1fr] lg:gap-16 lg:py-20">
      <div className="animate-rise">
        <p className="eyebrow">The {currentSeason().toLowerCase()} edit</p>
        <h1 className="mt-4 text-[2.6rem] leading-[1.05] sm:text-6xl lg:text-[4.25rem]">
          Fashion you can find by <span className="text-primary">describing it.</span>
        </h1>
        <p className="mt-6 max-w-lg text-base leading-relaxed text-muted-foreground sm:text-lg">
          Men&apos;s and women&apos;s clothing, shoes, bags and accessories. Search in your own
          words, upload a photo, or let the AI stylist build the look.
        </p>
        <SearchBar
          className="mt-8 max-w-xl"
          placeholder="Describe what you're looking for…"
          onSearch={(q) => q && void navigate({ to: "/search", search: { q } })}
          suggestions={HERO_QUERIES}
        />
        <div className="mt-8 flex flex-wrap gap-3">
          <Button asChild size="lg">
            <Link to="/shop">
              Shop all <ArrowRight className="size-4" />
            </Link>
          </Button>
          <Button asChild size="lg" variant="outline">
            <Link to="/stylist">Style me</Link>
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] gap-3 sm:gap-4">
        {a ? (
          <Link
            to="/product/$productId"
            params={{ productId: a.id }}
            className="group relative row-span-2 overflow-hidden rounded-md bg-secondary"
          >
            <div className="aspect-[3/4] h-full w-full">
              <ProductImage
                product={a}
                className="transition-transform duration-700 group-hover:scale-[1.03]"
              />
            </div>
            <span className="absolute bottom-3 left-3 right-3 rounded-sm bg-background/90 px-3 py-2 text-xs backdrop-blur">
              <span className="block truncate font-medium">{a.name}</span>
              <span className="text-muted-foreground">{a.brand}</span>
            </span>
          </Link>
        ) : (
          <Skeleton className="row-span-2 aspect-[3/4] rounded-md" />
        )}
        {b ? (
          <Link
            to="/product/$productId"
            params={{ productId: b.id }}
            className="group relative mt-10 overflow-hidden rounded-md bg-secondary"
          >
            <div className="aspect-[3/4] w-full">
              <ProductImage
                product={b}
                className="transition-transform duration-700 group-hover:scale-[1.03]"
              />
            </div>
          </Link>
        ) : (
          <Skeleton className="mt-10 aspect-[3/4] rounded-md" />
        )}
        <div className="flex flex-col justify-end rounded-xl bg-deep p-4 text-white sm:p-5">
          <p className="font-display text-lg leading-snug sm:text-xl">
            Upload a photo, find the piece.
          </p>
          <Link
            to="/visual-search"
            className="mt-3 inline-flex items-center gap-1 text-xs font-medium uppercase tracking-wider text-primary-foreground/80 hover:text-primary-foreground"
          >
            Visual search <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}

function CategoryTiles({ products }: { products: Product[] | undefined }) {
  const firstIn = (c: string) => products?.find((p) => p.category === c && p.image);
  return (
    <section className="container-page py-12" aria-labelledby="categories-heading">
      <SectionHeader
        eyebrow="Browse"
        title="Shop by category"
        action={
          <Button asChild variant="ghost" size="sm">
            <Link to="/shop">
              Shop all <ArrowRight className="size-4" />
            </Link>
          </Button>
        }
      />
      <h2 id="categories-heading" className="sr-only">
        Categories
      </h2>
      <ul className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-4 sm:gap-4 sm:overflow-visible sm:px-0 lg:grid-cols-7">
        {SHOP_CATEGORIES.map((c) => {
          const p = firstIn(c);
          return (
            <li key={c} className="w-[42vw] shrink-0 snap-start sm:w-auto">
              <Link
                to="/shop"
                search={{ category: c }}
                className="group block focus-visible:outline-none"
              >
                <div className="aspect-[3/4] overflow-hidden rounded-xl bg-secondary ring-ring ring-offset-2 group-focus-visible:ring-2">
                  {products === undefined ? (
                    <Skeleton className="size-full rounded-none" />
                  ) : p ? (
                    <ProductImage
                      product={p}
                      className="transition-transform duration-700 group-hover:scale-[1.04]"
                    />
                  ) : (
                    <div className="grid size-full place-items-center font-display text-3xl text-muted-foreground/50">
                      {c[0]}
                    </div>
                  )}
                </div>
                <p className="mt-3 flex items-center justify-between text-sm font-medium">
                  {c}
                  <ArrowRight
                    className="size-3.5 -translate-x-1 opacity-0 transition group-hover:translate-x-0 group-hover:opacity-100"
                    aria-hidden="true"
                  />
                </p>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function AiStudio() {
  return (
    <section className="bg-secondary/60 py-20" aria-labelledby="ai-studio-heading">
      <div className="container-page">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-[1fr_2fr] lg:gap-16">
          <div>
            <p className="eyebrow">AI studio</p>
            <h2 id="ai-studio-heading" className="mt-3 text-3xl sm:text-4xl">
              Shopping tools that do the legwork
            </h2>
            <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
              Search uses sentence-embedding models with a FAISS index, and visual search compares
              CLIP image embeddings. The copilot reads your message with rule-based intent detection
              and answers from search results; the stylist, budget planner and seasonal edit apply
              clear rules to the live catalogue. Every result is a real product.
            </p>
            <Button asChild variant="outline" className="mt-6">
              <Link to="/search">Try semantic search</Link>
            </Button>
          </div>
          <ul className="grid gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-2">
            {AI_TOOLS.map(({ to, label, description, icon: Icon }) => (
              <li key={to} className="bg-background">
                <Link
                  to={to}
                  className="group flex h-full flex-col gap-6 p-6 transition-colors hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <span className="grid size-10 place-items-center rounded-full border border-border text-foreground">
                    <Icon className="size-[18px]" aria-hidden="true" />
                  </span>
                  <span>
                    <span className="flex items-center justify-between font-display text-xl">
                      {label}
                      <ArrowUpRight
                        className="size-4 text-muted-foreground transition group-hover:text-foreground"
                        aria-hidden="true"
                      />
                    </span>
                    <span className="mt-1.5 block text-sm text-muted-foreground">
                      {description}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

function SeasonalEdit() {
  const season = currentSeason();
  const data = useQuery({ queryKey: ["seasonal", season], queryFn: () => getSeasonal(season) });
  if (data.isError || (data.data && data.data.items.length === 0)) return null;
  return (
    <section className="container-page py-20" aria-label={`${season} edit`}>
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[1fr_2.2fr] lg:gap-14">
        <div className="lg:pt-6">
          <p className="eyebrow">Seasonal edit</p>
          <h2 className="mt-3 text-3xl sm:text-4xl">{season}, considered</h2>
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
            {data.data?.headline ?? "Pieces chosen for the season from the catalogue."}
          </p>
          <Button asChild variant="outline" className="mt-6">
            <Link to="/seasonal">
              See the full edit <ArrowRight className="size-4" />
            </Link>
          </Button>
        </div>
        {data.isPending ? (
          <ProductGridSkeleton count={3} className="md:grid-cols-3 xl:grid-cols-3" />
        ) : (
          <ProductGrid dense>
            {data.data.items.slice(0, 3).map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </ProductGrid>
        )}
      </div>
    </section>
  );
}

function ForYou() {
  const recs = useQuery({ queryKey: ["recommend", 4], queryFn: () => getRecommendations(4) });
  if (recs.isError || (recs.data && recs.data.length === 0)) return null;
  return (
    <section className="container-page py-12">
      <SectionHeader
        eyebrow="Picked for you"
        title="Recommended this visit"
        description="The recommendation service ranks these from what you've browsed this session."
      />
      {recs.isPending ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-34 rounded-lg" />
          ))}
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {recs.data.map((r) => (
            <RecommendationCard key={r.id} recommendation={r} />
          ))}
        </div>
      )}
    </section>
  );
}

function AccountBand() {
  const { isAuthenticated } = useAuth();
  if (isAuthenticated) return null;
  return (
    <section className="container-page py-12">
      <div className="flex flex-col items-start justify-between gap-6 rounded-lg border border-border bg-card p-8 sm:flex-row sm:items-center sm:p-10">
        <div>
          <h2 className="text-2xl sm:text-3xl">Keep your orders and preferences together</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            An account saves your order history, syncs your bag and tunes the stylist to your size.
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button asChild size="lg">
            <Link to="/signup">Create account</Link>
          </Button>
          <Button asChild size="lg" variant="outline">
            <Link to="/login">Log in</Link>
          </Button>
        </div>
      </div>
    </section>
  );
}

function ProductRail({
  eyebrow,
  title,
  description,
  query,
  link,
}: {
  eyebrow: string;
  title: string;
  description?: string;
  query: ProductQuery;
  link: { label: string; search: Record<string, unknown> };
}) {
  const data = useQuery({
    queryKey: ["products", "rail", query],
    queryFn: () => getProducts({ pageSize: 4, ...query }),
  });
  if (data.isSuccess && data.data.items.length === 0) return null;
  return (
    <section className="container-page py-12">
      <SectionHeader
        eyebrow={eyebrow}
        title={title}
        description={description}
        action={
          <Button asChild variant="ghost" size="sm">
            <Link to="/shop" search={link.search as never}>
              {link.label} <ArrowRight className="size-4" />
            </Link>
          </Button>
        }
      />
      {data.isPending ? (
        <ProductGridSkeleton count={4} />
      ) : data.isError ? (
        <ErrorState
          title={`${title} couldn't be loaded`}
          message={getApiErrorMessage(data.error, "Please try again.")}
          onRetry={() => void data.refetch()}
        />
      ) : (
        <ProductGrid>
          {data.data.items.map((p) => (
            <ProductCard key={p.id} product={p} />
          ))}
        </ProductGrid>
      )}
    </section>
  );
}

function DealsBanner() {
  return (
    <section className="container-page py-6">
      <div className="flex flex-col items-start justify-between gap-6 overflow-hidden rounded-2xl bg-gradient-to-r from-deep to-primary px-6 py-10 text-white sm:flex-row sm:items-center sm:px-12">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-white/70">
            Special offers
          </p>
          <p className="mt-2 font-display text-3xl font-bold sm:text-4xl">
            Selected styles reduced
          </p>
          <p className="mt-2 max-w-md text-sm text-white/80">
            Every reduced price is the store&apos;s real current price against its usual price.
          </p>
        </div>
        <Button asChild size="lg" className="bg-white text-deep hover:bg-white/90">
          <Link to="/shop" search={{ onSale: true }}>
            Shop deals <ArrowRight className="size-4" />
          </Link>
        </Button>
      </div>
    </section>
  );
}

function FeaturedBrands() {
  const facets = useQuery({ queryKey: ["products", "facets"], queryFn: getProductFacets });
  const brands = facets.data?.brands ?? [];
  if (brands.length === 0) return null;
  return (
    <section className="container-page py-12" aria-labelledby="brands-heading">
      <SectionHeader eyebrow="House brands" title="Featured brands" />
      <h2 id="brands-heading" className="sr-only">
        Brands
      </h2>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
        {brands.map((b) => (
          <li key={b.value}>
            <Link
              to="/shop"
              search={{ brand: b.value }}
              className="flex h-20 flex-col items-center justify-center rounded-xl border border-border bg-card text-center shadow-card transition hover:border-primary/50 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="font-display text-sm font-bold">{b.value}</span>
              <span className="mt-0.5 text-[11px] text-muted-foreground">
                {b.count} {b.count === 1 ? "item" : "items"}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-muted-foreground">
        Fictional house brands for this demo store.
      </p>
    </section>
  );
}

function RecentlyViewed() {
  const items = useRecentlyViewed();
  if (items.length === 0) return null;
  return (
    <section className="container-page py-12">
      <SectionHeader eyebrow="Pick up where you left off" title="Recently viewed" />
      <ProductGrid>
        {items.slice(0, 4).map((p) => (
          <ProductCard key={p.id} product={p} />
        ))}
      </ProductGrid>
    </section>
  );
}

function HomePage() {
  const store = useQuery({
    queryKey: ["products", "home"],
    queryFn: () => getProducts({ pageSize: 100, sort: "popular" }),
  });
  const items = store.data?.items;

  return (
    <StoreLayout>
      <Hero products={items} />
      <CategoryTiles products={store.isError ? [] : items} />

      <ProductRail
        eyebrow="Just in"
        title="New arrivals"
        query={{ sort: "newest" }}
        link={{ label: "Shop new", search: { sort: "newest" } }}
      />
      <DealsBanner />
      <ProductRail
        eyebrow="On sale"
        title="Deals"
        query={{ onSale: true, sort: "discount" }}
        link={{ label: "All deals", search: { onSale: true } }}
      />

      <section className="container-page py-12">
        <SectionHeader
          eyebrow="Best sellers"
          title="Most-rated pieces"
          description="Ordered by the seeded demo rating count stored with each product (not real sales data)."
          action={
            <Button asChild variant="ghost" size="sm">
              <Link to="/shop" search={{ sort: "popular" }}>
                View all <ArrowRight className="size-4" />
              </Link>
            </Button>
          }
        />
        {store.isPending ? (
          <ProductGridSkeleton count={4} />
        ) : store.isError ? (
          <ErrorState
            title="The store couldn't be loaded"
            message={getApiErrorMessage(store.error, "Products could not be loaded.")}
            onRetry={() => void store.refetch()}
          />
        ) : items && items.length > 0 ? (
          <ProductGrid>
            {items.slice(0, 8).map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </ProductGrid>
        ) : (
          <p className="text-sm text-muted-foreground">The store has no products yet.</p>
        )}
      </section>

      <FeaturedBrands />
      <ForYou />
      <RecentlyViewed />
      <AiStudio />
      <SeasonalEdit />
      <Newsletter />
      <AccountBand />
    </StoreLayout>
  );
}

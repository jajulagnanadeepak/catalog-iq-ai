import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { PackageSearch, SlidersHorizontal } from "lucide-react";

import { ActiveFilterChips, Filters, SortSelect } from "@/components/catalog/filters";
import { Pagination } from "@/components/catalog/pagination";
import { ProductCard, ProductGrid } from "@/components/catalog/product-card";
import { ProductGridSkeleton } from "@/components/catalog/skeletons";
import { EmptyState, ErrorState } from "@/components/common/states";
import { AppShell } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { getApiErrorMessage } from "@/lib/api/errors";
import { getProducts } from "@/lib/api/services";
import type { ProductQuery } from "@/lib/api/types";

const SORTS = ["relevance", "price-asc", "price-desc", "rating"] as const;
const PAGE_SIZE = 12;

type ShopSearch = {
  category?: string;
  sort?: (typeof SORTS)[number];
  minPrice?: number;
  maxPrice?: number;
  minRating?: number;
  page?: number;
};

function num(v: unknown): number | undefined {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

export const Route = createFileRoute("/shop")({
  validateSearch: (s: Record<string, unknown>): ShopSearch => {
    const out: ShopSearch = {};
    if (typeof s["category"] === "string" && s["category"].trim()) out.category = s["category"];
    const sort = SORTS.find((x) => x === s["sort"]);
    if (sort) out.sort = sort;
    const minPrice = num(s["minPrice"]);
    const maxPrice = num(s["maxPrice"]);
    const minRating = num(s["minRating"]);
    const page = num(s["page"]);
    if (minPrice != null) out.minPrice = minPrice;
    if (maxPrice != null) out.maxPrice = maxPrice;
    if (minRating != null && minRating <= 5) out.minRating = minRating;
    if (page != null && page >= 1) out.page = Math.floor(page);
    return out;
  },
  head: () => ({
    meta: [
      { title: "Shop all — CatalogIQ AI" },
      {
        name: "description",
        content: "Browse the full CatalogIQ store: outerwear, tops, footwear and more.",
      },
    ],
  }),
  component: ShopPage,
});

function ShopPage() {
  const search = Route.useSearch();
  const navigate = useNavigate({ from: "/shop" });
  const query: ProductQuery = { ...search, page: search.page ?? 1, pageSize: PAGE_SIZE };

  const products = useQuery({
    queryKey: ["products", "shop", query],
    queryFn: () => getProducts(query),
    placeholderData: keepPreviousData,
  });

  const setQuery = (next: ProductQuery) => {
    const s: ShopSearch = {};
    if (next.category && next.category !== "All") s.category = next.category;
    if (next.sort && next.sort !== "relevance") s.sort = next.sort;
    if (next.minPrice != null) s.minPrice = next.minPrice;
    if (next.maxPrice != null) s.maxPrice = next.maxPrice;
    if (next.minRating) s.minRating = next.minRating;
    if (next.page && next.page > 1) s.page = next.page;
    void navigate({ search: s, resetScroll: false });
  };
  const reset = () => void navigate({ search: {} });

  const title = search.category ?? "Shop all";
  const total = products.data?.total;
  const filters = <Filters value={query} onChange={setQuery} onReset={reset} />;

  return (
    <AppShell
      title={title}
      eyebrow="The store"
      breadcrumbs={[
        { label: "Home", to: "/" },
        ...(search.category
          ? [{ label: "Shop", to: "/shop" }, { label: search.category }]
          : [{ label: "Shop" }]),
      ]}
      description={
        search.category
          ? `Everything in ${search.category.toLowerCase()} from the store catalogue.`
          : "Every piece in the store catalogue, with real prices and stock."
      }
    >
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[220px_1fr]">
        <aside className="hidden lg:block">{filters}</aside>

        <div className="min-w-0">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground" aria-live="polite">
              {products.isPending
                ? "Loading products…"
                : products.isError
                  ? "Products unavailable"
                  : `${total} ${total === 1 ? "product" : "products"}`}
            </p>
            <div className="flex items-center gap-2">
              <Sheet>
                <SheetTrigger asChild>
                  <Button variant="outline" size="sm" className="lg:hidden">
                    <SlidersHorizontal className="size-4" /> Filters
                  </Button>
                </SheetTrigger>
                <SheetContent side="left" className="w-[86vw] max-w-sm overflow-y-auto p-6">
                  <SheetTitle className="sr-only">Filters</SheetTitle>
                  {filters}
                </SheetContent>
              </Sheet>
              <SortSelect
                value={query.sort}
                onChange={(sort) => setQuery({ ...query, sort, page: 1 })}
              />
            </div>
          </div>

          <ActiveFilterChips value={query} onChange={setQuery} />

          <div className="mt-6">
            {products.isPending ? (
              <ProductGridSkeleton count={8} className="md:grid-cols-3 xl:grid-cols-3" />
            ) : products.isError ? (
              <ErrorState
                title="Products could not be loaded"
                message={getApiErrorMessage(products.error, "Please try again.")}
                onRetry={() => void products.refetch()}
              />
            ) : products.data.items.length === 0 ? (
              <EmptyState
                icon={PackageSearch}
                title="No products match these filters"
                description="Try another category or a wider price range."
                action={
                  <>
                    <Button variant="outline" onClick={reset}>
                      Clear filters
                    </Button>
                    <Button asChild variant="ghost">
                      <Link to="/search">Try semantic search</Link>
                    </Button>
                  </>
                }
              />
            ) : (
              <div className={products.isPlaceholderData ? "opacity-60 transition-opacity" : ""}>
                <ProductGrid dense>
                  {products.data.items.map((p) => (
                    <ProductCard key={p.id} product={p} />
                  ))}
                </ProductGrid>
                <Pagination
                  page={products.data.page}
                  pageSize={products.data.pageSize}
                  total={products.data.total}
                  onChange={(page) => setQuery({ ...query, page })}
                />
              </div>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}

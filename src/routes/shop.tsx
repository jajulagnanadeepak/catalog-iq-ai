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
import { getProductFacets, getProducts } from "@/lib/api/services";
import type { ProductQuery } from "@/lib/api/types";

const SORTS = [
  "relevance",
  "price-asc",
  "price-desc",
  "rating",
  "newest",
  "popular",
  "discount",
] as const;
const PAGE_SIZE = 12;

type ShopSearch = Omit<ProductQuery, "pageSize">;

function num(v: unknown): number | undefined {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

function text(v: unknown, max: number): string | undefined {
  return typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined;
}

const truthy = (v: unknown) => v === true || v === "true";

export function parseShopSearch(s: Record<string, unknown>): ShopSearch {
  const out: ShopSearch = {};
  const category = text(s["category"], 60);
  if (category) out.category = category;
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
  if (s["gender"] === "men" || s["gender"] === "women") out.gender = s["gender"];
  if (s["department"] === "clothing") out.department = "clothing";
  const q = text(s["q"], 100);
  if (q) out.q = q;
  const brand = text(s["brand"], 400);
  if (brand) out.brand = brand;
  const size = text(s["size"], 20);
  if (size) out.size = size;
  const color = text(s["color"], 40);
  if (color) out.color = color;
  if (truthy(s["inStock"])) out.inStock = true;
  if (truthy(s["onSale"])) out.onSale = true;
  return out;
}

function shopTitle(s: ShopSearch): string {
  if (s.onSale) return "Deals";
  const who = s.gender === "men" ? "Men's " : s.gender === "women" ? "Women's " : "";
  if (s.category) return who ? `${who}${s.category.toLowerCase()}` : s.category;
  if (s.department) return who ? `${who}clothing` : "Clothing";
  if (s.brand && !s.brand.includes(",")) return s.brand;
  return who ? `Shop ${who.replace("'s ", "")}` : "Shop all";
}

export const Route = createFileRoute("/shop")({
  validateSearch: parseShopSearch,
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

  const facets = useQuery({
    queryKey: ["products", "facets"],
    queryFn: getProductFacets,
    staleTime: 5 * 60_000,
  });

  const setQuery = (next: ProductQuery) => {
    const s = parseShopSearch({ ...next, pageSize: undefined } as Record<string, unknown>);
    if (s.category === "All") delete s.category;
    if (s.sort === "relevance") delete s.sort;
    if (s.page === 1) delete s.page;
    void navigate({ search: s, resetScroll: false });
  };
  const reset = () => void navigate({ search: {} });

  const title = shopTitle(search);
  const total = products.data?.total;
  const filters = (
    <Filters value={query} onChange={setQuery} onReset={reset} facets={facets.data} />
  );

  return (
    <AppShell
      title={title}
      eyebrow="The store"
      breadcrumbs={[
        { label: "Home", to: "/" },
        ...(title !== "Shop all"
          ? [{ label: "Shop", to: "/shop" }, { label: title }]
          : [{ label: "Shop" }]),
      ]}
      description={
        search.onSale
          ? "Products currently priced below their usual price."
          : "Demo store catalogue with prices and stock from the CatalogIQ backend."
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

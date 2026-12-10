import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Info, SearchX, SlidersHorizontal, Sparkles } from "lucide-react";

import { ActiveFilterChips, Filters, SortSelect } from "@/components/catalog/filters";
import { Pagination } from "@/components/catalog/pagination";
import { ProductCard, ProductGrid } from "@/components/catalog/product-card";
import { SearchBar } from "@/components/catalog/search-bar";
import { ProductGridSkeleton } from "@/components/catalog/skeletons";
import { EmptyState, ErrorState, Notice } from "@/components/common/states";
import { AppShell } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { getApiErrorMessage } from "@/lib/api/errors";
import { postSearch } from "@/lib/api/services";
import type { ProductQuery } from "@/lib/api/types";

export const Route = createFileRoute("/search")({
  // Optional ?q= so the header search and other pages can open a search.
  validateSearch: (search: Record<string, unknown>): { q?: string } => {
    const q = typeof search["q"] === "string" ? search["q"].trim() : "";
    return q ? { q } : {};
  },
  head: () => ({
    meta: [
      { title: "Search — CatalogIQ AI" },
      {
        name: "description",
        content:
          "Search the catalogue in natural language; results are ranked by semantic similarity.",
      },
    ],
  }),
  component: SearchPage,
});

const SUGGESTIONS = [
  "warm coat for rainy commutes under $300",
  "minimal white sneakers for everyday",
  "linen shirt for a summer wedding",
  "office-appropriate but comfortable",
];

const DEFAULT_QUERY: ProductQuery = { page: 1, pageSize: 12, sort: "relevance" };

function SearchPage() {
  const { q } = Route.useSearch();
  const navigate = useNavigate({ from: "/search" });
  const query = q ?? "";
  const [filters, setFilters] = useState<ProductQuery>(DEFAULT_QUERY);

  const results = useQuery({
    queryKey: ["search", query, filters],
    queryFn: () => postSearch({ query, ...filters }),
    enabled: query.length > 0,
    placeholderData: keepPreviousData,
  });

  const scoreOf = (id: string) =>
    results.data?.matches.find((match) => match.productId === id)?.score;

  const handleSearch = (value: string) => {
    const next = value.trim();
    if (!next) return;
    setFilters((current) => ({ ...current, page: 1 }));
    void navigate({ search: { q: next } });
  };

  // Defensive de-duplication in case the API repeats a product.
  const uniqueProducts = Array.from(
    new Map((results.data?.items ?? []).map((product) => [product.id, product])).values(),
  );
  const filterPanel = (
    <Filters
      value={filters}
      onChange={(next) => setFilters({ ...next, page: 1 })}
      onReset={() => setFilters(DEFAULT_QUERY)}
    />
  );

  return (
    <AppShell
      title={query ? `“${query}”` : "Search"}
      eyebrow="Semantic search"
      breadcrumbs={[{ label: "Home", to: "/" }, { label: "Search" }]}
      description="Describe what you want in your own words. Results are ranked by meaning, not just keywords."
    >
      <SearchBar
        defaultValue={query}
        onSearch={handleSearch}
        suggestions={query ? [] : SUGGESTIONS}
        loading={results.isFetching}
        className="max-w-3xl"
      />

      {!query ? (
        <div className="mt-12">
          <EmptyState
            icon={Sparkles}
            title="Start with a description"
            description="For example “a light jacket for spring evenings” or “leather bag for work under $400”."
            action={
              <Button asChild variant="outline">
                <Link to="/shop">Or browse the store</Link>
              </Button>
            }
          />
        </div>
      ) : (
        <>
          {results.data?.interpretation && (
            <p className="mt-5 flex max-w-3xl items-start gap-2 text-sm text-muted-foreground">
              <Sparkles className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden="true" />
              <span>{results.data.interpretation}</span>
            </p>
          )}
          {results.data?.lowConfidence && (
            <Notice icon={Info} className="mt-4 max-w-3xl">
              None of these is a strong match for &ldquo;{query}&rdquo;. They&apos;re the closest
              items we found. Try adding a product type, colour or occasion.
            </Notice>
          )}

          <div className="mt-10 grid grid-cols-1 gap-10 lg:grid-cols-[220px_1fr]">
            <aside className="hidden lg:block">{filterPanel}</aside>
            <div className="min-w-0">
              <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-muted-foreground" aria-live="polite">
                  {results.isPending
                    ? "Searching…"
                    : results.isError
                      ? "Search unavailable"
                      : `${results.data?.total ?? 0} matches`}
                </p>
                <div className="flex items-center gap-2">
                  <Sheet>
                    <SheetTrigger asChild>
                      <Button variant="outline" size="sm" className="lg:hidden">
                        <SlidersHorizontal className="size-4" /> Filters
                      </Button>
                    </SheetTrigger>
                    <SheetContent side="left" className="w-[86vw] max-w-sm overflow-y-auto p-6">
                      <SheetTitle className="sr-only">Search filters</SheetTitle>
                      {filterPanel}
                    </SheetContent>
                  </Sheet>
                  <SortSelect
                    value={filters.sort}
                    relevanceLabel="Most relevant"
                    onChange={(sort) => setFilters((f) => ({ ...f, sort, page: 1 }))}
                  />
                </div>
              </div>

              <ActiveFilterChips value={filters} onChange={setFilters} />

              <div className="mt-6">
                {results.isPending ? (
                  <ProductGridSkeleton count={6} className="xl:grid-cols-3" />
                ) : results.isError ? (
                  <ErrorState
                    title="Unable to load search results"
                    message={getApiErrorMessage(
                      results.error,
                      "Check your connection and backend server, then try again.",
                    )}
                    onRetry={() => void results.refetch()}
                    retryLabel="Retry search"
                  />
                ) : uniqueProducts.length > 0 ? (
                  <>
                    <ProductGrid dense>
                      {uniqueProducts.map((product) => (
                        <ProductCard
                          key={product.id}
                          product={product}
                          score={scoreOf(product.id)}
                          scoreLabel="Relevance"
                          scoreDescription="Ranking score from the search reranker. Higher is more relevant; it is not a percentage."
                        />
                      ))}
                    </ProductGrid>
                    <Pagination
                      page={results.data?.page ?? filters.page ?? 1}
                      pageSize={results.data?.pageSize ?? filters.pageSize ?? 12}
                      total={results.data?.total ?? 0}
                      onChange={(page) => setFilters((current) => ({ ...current, page }))}
                    />
                  </>
                ) : (
                  <EmptyState
                    icon={SearchX}
                    title={results.data?.outOfCatalog ? "We don't sell that" : "No matches found"}
                    description={
                      results.data?.outOfCatalog
                        ? "This store carries clothing, footwear, bags and accessories. Try searching for one of those."
                        : "Try a different search or loosen the filters."
                    }
                  />
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </AppShell>
  );
}

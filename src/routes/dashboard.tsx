import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { BarChart3, Package, RefreshCw } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { RecommendationCard } from "@/components/catalog/recommendation-card";
import { ProductCard } from "@/components/catalog/product-card";
import { ListSkeleton, ProductGridSkeleton } from "@/components/catalog/skeletons";
import { getApiErrorMessage } from "@/lib/api/errors";
import { getProducts, getRecommendations } from "@/lib/api/services";

export const Route = createFileRoute("/dashboard")({
  head: () => ({
    meta: [
      { title: "Dashboard — CatalogIQ AI" },
      {
        name: "description",
        content: "Catalog overview, recommendations and top-rated products from the CatalogIQ API.",
      },
      { property: "og:title", content: "Dashboard — CatalogIQ AI" },
      { property: "og:description", content: "Catalog overview and AI recommendations." },
    ],
  }),
  component: DashboardPage,
});

function SectionError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <Card className="flex flex-col items-center gap-3 p-8 text-center shadow-card">
      <p className="text-sm text-muted-foreground">{message}</p>
      <Button size="sm" variant="outline" onClick={onRetry}>
        <RefreshCw className="size-4" />
        Retry
      </Button>
    </Card>
  );
}

function DashboardPage() {
  const recs = useQuery({ queryKey: ["recommend", 4], queryFn: () => getRecommendations(4) });
  const products = useQuery({
    queryKey: ["products", "dashboard"],
    queryFn: () => getProducts({ pageSize: 4, sort: "rating" }),
  });

  const productCount = products.isPending
    ? "…"
    : products.isError
      ? "Unavailable"
      : products.data.total.toLocaleString("en-US");

  return (
    <AppShell
      title="Dashboard"
      description="Catalog overview from the CatalogIQ API"
      actions={
        <Button asChild size="sm" className="hidden sm:inline-flex">
          <Link to="/search">Open search</Link>
        </Button>
      }
    >
      <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <Card className="gap-2 p-5 shadow-card">
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground">Products in the demo catalog</span>
            <Package className="size-4 text-primary" aria-hidden="true" />
          </div>
          <p className="font-display text-2xl font-semibold">{productCount}</p>
          <p className="text-xs text-muted-foreground">
            Products with prices and images, used by product pages, recommendations, the stylist and
            the budget optimizer.
          </p>
        </Card>

        <Card className="flex-row items-start gap-3 p-5 shadow-card">
          <BarChart3 className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <div>
            <h2 className="text-sm font-semibold">Analytics not collected</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              CatalogIQ does not record query volume, conversions or revenue yet, so no traffic or
              business metrics are shown here.
            </p>
          </div>
        </Card>
      </div>

      <div className="mt-8">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold">AI recommendations</h2>
          <Button asChild variant="ghost" size="sm">
            <Link to="/seasonal">More</Link>
          </Button>
        </div>
        {recs.isPending ? (
          <ListSkeleton rows={4} />
        ) : recs.isError ? (
          <SectionError
            message={getApiErrorMessage(recs.error, "Recommendations could not be loaded.")}
            onRetry={() => void recs.refetch()}
          />
        ) : recs.data.length === 0 ? (
          <Card className="p-8 text-center text-sm text-muted-foreground shadow-card">
            No recommendations are available right now.
          </Card>
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {recs.data.map((r) => (
              <RecommendationCard key={r.id} recommendation={r} />
            ))}
          </div>
        )}
      </div>

      <div className="mt-8">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-base font-semibold">Top rated in catalog</h2>
          <Button asChild variant="ghost" size="sm">
            <Link to="/search">Browse catalog</Link>
          </Button>
        </div>
        {products.isPending ? (
          <ProductGridSkeleton count={4} />
        ) : products.isError ? (
          <SectionError
            message={getApiErrorMessage(products.error, "Products could not be loaded.")}
            onRetry={() => void products.refetch()}
          />
        ) : products.data.items.length === 0 ? (
          <Card className="p-8 text-center text-sm text-muted-foreground shadow-card">
            The catalog has no products yet.
          </Card>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {products.data.items.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}

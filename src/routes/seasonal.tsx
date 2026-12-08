import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Leaf, RefreshCw } from "lucide-react";
import { AppShell } from "@/components/layout/app-shell";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ProductCard } from "@/components/catalog/product-card";
import { ProductGridSkeleton } from "@/components/catalog/skeletons";
import { getApiErrorMessage } from "@/lib/api/errors";
import { getSeasonal } from "@/lib/api/services";

export const Route = createFileRoute("/seasonal")({
  head: () => ({
    meta: [
      { title: "Seasonal Recommendations — CatalogIQ AI" },
      {
        name: "description",
        content:
          "Seasonal picks chosen from the catalog by season-specific keywords and categories.",
      },
      { property: "og:title", content: "Seasonal Recommendations — CatalogIQ AI" },
      { property: "og:description", content: "Season-aware collections from your catalog." },
    ],
  }),
  component: SeasonalPage,
});

const SEASONS = ["Spring", "Summer", "Autumn", "Winter"];

function SeasonalPage() {
  const [season, setSeason] = useState("Autumn");
  const data = useQuery({ queryKey: ["seasonal", season], queryFn: () => getSeasonal(season) });

  const headline = data.isPending
    ? "Loading seasonal picks…"
    : data.isError
      ? "Seasonal picks are unavailable right now."
      : data.data.headline;

  return (
    <AppShell
      title="Seasonal Recommendations"
      description="Seasonal picks from your product catalog"
    >
      <div className="flex flex-wrap gap-2">
        {SEASONS.map((s) => (
          <Button
            key={s}
            variant={s === season ? "default" : "outline"}
            size="sm"
            onClick={() => setSeason(s)}
          >
            {s}
          </Button>
        ))}
      </div>

      <Card className="mt-6 flex-row items-start gap-3 p-5 shadow-card">
        <Leaf className="mt-0.5 size-4 shrink-0 text-primary" />
        <div>
          <h2 className="text-sm font-semibold">{season} edit</h2>
          <p className="text-sm text-muted-foreground">{headline}</p>
        </div>
      </Card>

      <div className="mt-6">
        {data.isPending ? (
          <ProductGridSkeleton count={4} />
        ) : data.isError ? (
          <Card className="flex flex-col items-center gap-3 p-12 text-center shadow-card">
            <p className="font-medium">Couldn&apos;t load {season.toLowerCase()} picks</p>
            <p className="max-w-md text-sm text-muted-foreground">
              {getApiErrorMessage(data.error, "Please try again in a moment.")}
            </p>
            <Button size="sm" variant="outline" onClick={() => void data.refetch()}>
              <RefreshCw className="size-4" />
              Retry
            </Button>
          </Card>
        ) : data.data.items.length === 0 ? (
          <Card className="p-12 text-center text-sm text-muted-foreground shadow-card">
            No products in the catalog match {season.toLowerCase()} right now.
          </Card>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {data.data.items.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}

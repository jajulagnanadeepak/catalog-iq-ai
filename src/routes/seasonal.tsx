import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Leaf } from "lucide-react";

import { ProductCard, ProductGrid } from "@/components/catalog/product-card";
import { ProductGridSkeleton } from "@/components/catalog/skeletons";
import { EmptyState, ErrorState } from "@/components/common/states";
import { AppShell } from "@/components/layout/app-shell";
import { getApiErrorMessage } from "@/lib/api/errors";
import { getSeasonal } from "@/lib/api/services";
import { SEASONS, currentSeason, type Season } from "@/lib/format";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/seasonal")({
  validateSearch: (s: Record<string, unknown>): { season?: Season } =>
    SEASONS.includes(s["season"] as Season) ? { season: s["season"] as Season } : {},
  head: () => ({
    meta: [
      { title: "Seasonal Edit — CatalogIQ AI" },
      { name: "description", content: "Pieces chosen from the catalogue for each season." },
    ],
  }),
  component: SeasonalPage,
});

const SEASON_COPY: Record<Season, string> = {
  Spring: "Light layers and transitional pieces.",
  Summer: "Breathable fabrics and easy shapes.",
  Autumn: "Texture, knitwear and the first coats.",
  Winter: "Warmth first: outerwear, wool and sturdy boots.",
};

function SeasonalPage() {
  const { season: fromUrl } = Route.useSearch();
  const season = fromUrl ?? currentSeason();
  const navigate = useNavigate({ from: "/seasonal" });
  const data = useQuery({ queryKey: ["seasonal", season], queryFn: () => getSeasonal(season) });

  const headline = data.isPending
    ? "Loading seasonal picks…"
    : data.isError
      ? "Seasonal picks are unavailable right now."
      : data.data.headline;

  return (
    <AppShell
      title="Seasonal Edit"
      eyebrow="AI studio"
      description="Pieces matched to each season by season-specific keywords and categories."
    >
      <div className="flex flex-wrap gap-2" aria-label="Choose a season" role="group">
        {SEASONS.map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={s === season}
            onClick={() => void navigate({ search: { season: s }, resetScroll: false })}
            className={cn(
              "rounded-full border px-5 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
              s === season
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border text-muted-foreground hover:border-foreground/40 hover:text-foreground",
            )}
          >
            {s}
          </button>
        ))}
      </div>

      <div className="mt-10 grid grid-cols-1 gap-10 lg:grid-cols-[1fr_2.6fr] lg:gap-14">
        <div className="lg:sticky lg:top-32 lg:h-fit">
          <p className="eyebrow">{season} edit</p>
          <h2 className="mt-3 text-3xl sm:text-4xl">{SEASON_COPY[season]}</h2>
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground" aria-live="polite">
            {headline}
          </p>
          {data.data && data.data.items.length > 0 && (
            <p className="mt-6 text-xs text-muted-foreground">
              {data.data.items.length} {data.data.items.length === 1 ? "piece" : "pieces"}
            </p>
          )}
        </div>

        <div className="min-w-0">
          {data.isPending ? (
            <ProductGridSkeleton count={6} className="xl:grid-cols-3" />
          ) : data.isError ? (
            <ErrorState
              title={`Couldn't load ${season.toLowerCase()} picks`}
              message={getApiErrorMessage(data.error, "Please try again in a moment.")}
              onRetry={() => void data.refetch()}
            />
          ) : data.data.items.length === 0 ? (
            <EmptyState
              icon={Leaf}
              title="Nothing for this season yet"
              description={`No products in the catalog match ${season.toLowerCase()} right now.`}
            />
          ) : (
            <ProductGrid dense>
              {data.data.items.map((p) => (
                <ProductCard key={p.id} product={p} />
              ))}
            </ProductGrid>
          )}
        </div>
      </div>
    </AppShell>
  );
}

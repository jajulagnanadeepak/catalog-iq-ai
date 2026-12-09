import { Link } from "@tanstack/react-router";
import { Sparkles } from "lucide-react";

import { Price } from "@/components/catalog/price";
import { ProductImage } from "@/components/catalog/product-card";
import type { Recommendation } from "@/lib/api/types";

export function RecommendationCard({ recommendation }: { recommendation: Recommendation }) {
  if (!recommendation?.product) return null;
  const { product, title, reason, ranking_score } = recommendation;
  // Only the backend's own ranking score is shown; none is invented.
  const score =
    typeof ranking_score === "number" && Number.isFinite(ranking_score) ? ranking_score : null;

  return (
    <article className="group relative flex gap-4 rounded-lg border border-border bg-card p-3 transition-colors hover:border-foreground/30">
      <div className="h-28 w-22 shrink-0 overflow-hidden rounded-md bg-secondary">
        <ProductImage
          product={product}
          className="transition-transform duration-500 group-hover:scale-105"
        />
      </div>
      <div className="flex min-w-0 flex-1 flex-col py-1">
        <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-brand">
          <Sparkles className="size-3" aria-hidden="true" />
          {title}
        </p>
        <h3 className="mt-1.5 line-clamp-1 text-sm">
          <Link
            to="/product/$productId"
            params={{ productId: product.id }}
            className="after:absolute after:inset-0 after:content-[''] hover:underline underline-offset-4 focus-visible:outline-none focus-visible:underline"
          >
            {product.name}
          </Link>
        </h3>
        <p className="text-xs text-muted-foreground">
          {[product.brand, product.category].filter(Boolean).join(" · ")}
        </p>
        <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
          {reason}
        </p>
        <div className="mt-auto flex items-center justify-between gap-3 pt-2">
          <Price product={product} size="sm" />
          {score !== null && (
            <span
              className="text-[11px] tabular-nums text-muted-foreground"
              title="Backend ranking score (not a percentage)"
            >
              Ranking score: {score.toFixed(2)}
            </span>
          )}
        </div>
      </div>
    </article>
  );
}

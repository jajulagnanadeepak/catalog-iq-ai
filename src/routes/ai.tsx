import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Search } from "lucide-react";

import { AppShell } from "@/components/layout/app-shell";
import { AI_TOOLS } from "@/components/layout/nav-config";

/** How each tool actually works, so shoppers know what to expect. */
const HOW: Record<string, string> = {
  "/copilot":
    "Rule-based intent detection (budget, occasion, category) plus semantic search. It does not use a large language model.",
  "/stylist":
    "Rule-based outfit builder: scores in-stock products for your occasion and style, then combines a top, trousers and footwear within budget.",
  "/visual-search":
    "A CLIP image model compares your photo with store product photos and ranks them by visual similarity.",
  "/budget":
    "An optimiser that picks the best-rated products per category whose combined price fits your budget.",
  "/seasonal":
    "Rule-based seasonal scoring of product tags and categories for the season you choose.",
};

export const Route = createFileRoute("/ai")({
  head: () => ({
    meta: [
      { title: "AI Studio — CatalogIQ AI" },
      {
        name: "description",
        content: "Semantic search, a shopping copilot, stylist, visual search and budget planner.",
      },
    ],
  }),
  component: AiStudio,
});

function AiStudio() {
  return (
    <AppShell
      eyebrow="AI Studio"
      title="Shop with AI tools"
      description="Every tool works over the real store catalogue. Each card says honestly how it works."
      breadcrumbs={[{ label: "Home", to: "/" }, { label: "AI Studio" }]}
    >
      <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <li>
          <Link
            to="/search"
            className="group flex h-full flex-col rounded-xl border border-border bg-card p-6 shadow-card transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="grid size-11 place-items-center rounded-lg bg-accent text-primary">
              <Search className="size-5" aria-hidden="true" />
            </span>
            <h2 className="mt-4 text-lg">Semantic search</h2>
            <p className="mt-1.5 text-sm text-muted-foreground">
              Describe what you want in plain words, like “warm coat for rainy commutes”.
            </p>
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
              Sentence-transformer embeddings with a FAISS index, reranked by rules.
            </p>
            <span className="mt-auto inline-flex items-center gap-1 pt-5 text-sm font-semibold text-primary">
              Open{" "}
              <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
            </span>
          </Link>
        </li>
        {AI_TOOLS.map(({ to, label, description, icon: Icon }) => (
          <li key={to}>
            <Link
              to={to}
              className="group flex h-full flex-col rounded-xl border border-border bg-card p-6 shadow-card transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-elevated focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="grid size-11 place-items-center rounded-lg bg-accent text-primary">
                <Icon className="size-5" aria-hidden="true" />
              </span>
              <h2 className="mt-4 text-lg">{label}</h2>
              <p className="mt-1.5 text-sm text-muted-foreground">{description}</p>
              <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{HOW[to]}</p>
              <span className="mt-auto inline-flex items-center gap-1 pt-5 text-sm font-semibold text-primary">
                Open{" "}
                <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </AppShell>
  );
}

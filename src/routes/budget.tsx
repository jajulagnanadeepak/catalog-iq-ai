import { createFileRoute } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Info, Loader2, Wallet } from "lucide-react";
import { toast } from "sonner";

import { formatPrice } from "@/lib/format";
import { ProductCard, ProductGrid } from "@/components/catalog/product-card";
import { ProductGridSkeleton } from "@/components/catalog/skeletons";
import { ChoiceChips } from "@/components/common/choice-chips";
import { EmptyState, ErrorState, Notice } from "@/components/common/states";
import { AppShell } from "@/components/layout/app-shell";
import { SHOP_CATEGORIES } from "@/components/layout/nav-config";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getApiErrorMessage } from "@/lib/api/errors";
import { postBudget } from "@/lib/api/services";
import type { BudgetPayload } from "@/lib/api/types";
import { cn } from "@/lib/utils";

const BUDGET_FAILED = "Could not optimize budget. Please try again.";

export const Route = createFileRoute("/budget")({
  head: () => ({
    meta: [
      { title: "Budget Planner — CatalogIQ AI" },
      { name: "description", content: "Build the best basket within a fixed budget." },
    ],
  }),
  component: BudgetPage,
});

const PRIORITIES: Record<string, BudgetPayload["priority"]> = {
  "Best value": "value",
  Balanced: "balanced",
  "Highest quality": "quality",
};
const PRIORITY_LABEL = Object.fromEntries(
  Object.entries(PRIORITIES).map(([k, v]) => [v, k]),
) as Record<BudgetPayload["priority"], string>;

function BudgetPage() {
  const [budget, setBudget] = useState("600");
  const [priority, setPriority] = useState<BudgetPayload["priority"]>("balanced");
  const [categories, setCategories] = useState<string[]>(["Tops", "Footwear", "Bags"]);
  const [formError, setFormError] = useState<string | null>(null);

  const optimize = useMutation({
    mutationFn: postBudget,
    onError: (err: unknown) => toast.error(getApiErrorMessage(err, BUDGET_FAILED)),
  });

  function toggle(cat: string) {
    setCategories((c) => (c.includes(cat) ? c.filter((x) => x !== cat) : [...c, cat]));
  }

  function submit(e?: FormEvent) {
    e?.preventDefault();
    const numericBudget = Number(budget);
    if (!Number.isFinite(numericBudget) || numericBudget <= 0) {
      setFormError("Please enter a valid budget greater than $0.");
      return;
    }
    if (categories.length === 0) {
      setFormError("Please select at least one category.");
      return;
    }
    setFormError(null);
    optimize.mutate({ budget: numericBudget, categories, priority });
  }

  const result = optimize.data;
  const usedPct = result ? Math.min(100, (result.spent / Math.max(1, result.budget)) * 100) : 0;

  return (
    <AppShell
      title="Budget Planner"
      eyebrow="AI studio"
      description="Set a ceiling and the categories you need — the planner picks the strongest basket that fits."
    >
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[340px_1fr] lg:gap-14">
        <form
          onSubmit={submit}
          noValidate
          aria-label="Budget constraints"
          className="h-fit space-y-6 rounded-lg border border-border bg-card p-6 lg:sticky lg:top-32"
        >
          <h2 className="font-display text-xl">Your constraints</h2>
          <div className="space-y-2">
            <Label htmlFor="budget">Total budget (USD)</Label>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">
                $
              </span>
              <Input
                id="budget"
                inputMode="numeric"
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
                className="h-11 pl-7 text-base tabular-nums"
              />
            </div>
          </div>

          <ChoiceChips
            label="Optimise for"
            options={Object.keys(PRIORITIES)}
            value={PRIORITY_LABEL[priority]}
            onChange={(label) => setPriority(PRIORITIES[label] ?? "balanced")}
          />

          <fieldset>
            <legend className="mb-2.5 text-sm font-medium">Categories</legend>
            <div className="grid grid-cols-2 gap-2">
              {SHOP_CATEGORIES.map((c) => {
                const checked = categories.includes(c);
                return (
                  <label
                    key={c}
                    className={cn(
                      "flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                      checked
                        ? "border-foreground bg-secondary"
                        : "border-border hover:border-foreground/40",
                    )}
                  >
                    <Checkbox checked={checked} onCheckedChange={() => toggle(c)} />
                    {c}
                  </label>
                );
              })}
            </div>
          </fieldset>

          {formError && (
            <p role="alert" className="text-sm text-destructive">
              {formError}
            </p>
          )}

          <Button type="submit" size="lg" className="w-full" disabled={optimize.isPending}>
            {optimize.isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Wallet className="size-4" />
            )}
            {optimize.isPending ? "Optimising…" : "Optimise basket"}
          </Button>
          <Notice icon={Info} className="text-xs">
            Uses live catalogue prices. The planner is a rule-based optimiser, not a language model.
          </Notice>
        </form>

        <div className="min-w-0 space-y-10" aria-live="polite">
          {optimize.isPending && <ProductGridSkeleton count={3} className="xl:grid-cols-3" />}

          {optimize.isError && (
            <ErrorState
              title="Budget optimisation failed"
              message={getApiErrorMessage(
                optimize.error,
                "We couldn't calculate a basket with these settings. Try adjusting your budget or categories.",
              )}
              onRetry={() => submit()}
              retryLabel="Retry optimisation"
            />
          )}

          {!optimize.isPending && !optimize.isError && !result && (
            <EmptyState
              icon={Wallet}
              title="No plan yet"
              description="Set a budget and pick categories — the planner will assemble the highest-value basket that fits."
            />
          )}

          {!optimize.isPending && result && result.allocations.length === 0 && (
            <EmptyState
              icon={Wallet}
              title="No items match your budget"
              description={`No catalogue items in the selected categories fit within ${formatPrice(result.budget)}. Try a higher budget or more categories.`}
            />
          )}

          {!optimize.isPending && result && result.allocations.length > 0 && (
            <>
              <section
                aria-label="Budget summary"
                className="rounded-lg border border-border bg-card p-6"
              >
                <dl className="grid grid-cols-3 gap-4">
                  {[
                    ["Budget", result.budget],
                    ["Allocated", result.spent],
                    ["Remaining", result.saved],
                  ].map(([label, value]) => (
                    <div key={label}>
                      <dt className="eyebrow">{label}</dt>
                      <dd className="mt-1 font-display text-2xl tabular-nums sm:text-3xl">
                        {formatPrice(Number(value)).replace(/\.00$/, "")}
                      </dd>
                    </div>
                  ))}
                </dl>
                <div
                  className="mt-6 flex h-3 overflow-hidden rounded-full bg-secondary"
                  role="img"
                  aria-label={`${usedPct.toFixed(0)}% of budget allocated`}
                >
                  {result.allocations.map((a, i) => (
                    <div
                      key={a.product.id}
                      className={cn(
                        "h-full border-r border-card last:border-r-0",
                        i % 2 ? "bg-brand" : "bg-foreground",
                      )}
                      style={{ width: `${(a.amount / Math.max(1, result.budget)) * 100}%` }}
                      title={`${a.category}: ${formatPrice(a.amount)}`}
                    />
                  ))}
                </div>
                <p className="mt-3 text-xs text-muted-foreground">
                  {usedPct.toFixed(0)}% of budget allocated across {result.allocations.length}{" "}
                  {result.allocations.length === 1 ? "item" : "items"}.
                </p>
                <ul className="mt-5 divide-y divide-border border-t border-border text-sm">
                  {result.allocations.map((a, i) => (
                    <li key={a.product.id} className="flex items-center justify-between py-2.5">
                      <span className="flex items-center gap-2.5">
                        <span
                          className={cn(
                            "size-2.5 rounded-full",
                            i % 2 ? "bg-brand" : "bg-foreground",
                          )}
                          aria-hidden="true"
                        />
                        {a.category}
                      </span>
                      <span className="tabular-nums">{formatPrice(a.amount)}</span>
                    </li>
                  ))}
                </ul>
              </section>

              <section>
                <h2 className="mb-6 font-display text-2xl">Your basket</h2>
                <ProductGrid dense>
                  {result.allocations.map((a) => (
                    <ProductCard key={a.product.id} product={a.product} eyebrow={a.category} />
                  ))}
                </ProductGrid>
              </section>
            </>
          )}
        </div>
      </div>
    </AppShell>
  );
}

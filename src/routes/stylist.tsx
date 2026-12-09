import { createFileRoute } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Info, Loader2, Shirt, Sparkles } from "lucide-react";
import { toast } from "sonner";

import { ProductCard, ProductGrid } from "@/components/catalog/product-card";
import { ProductGridSkeleton } from "@/components/catalog/skeletons";
import { ChoiceChips } from "@/components/common/choice-chips";
import { EmptyState, ErrorState, Notice } from "@/components/common/states";
import { AppShell } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { getApiErrorMessage } from "@/lib/api/errors";
import { postStylist } from "@/lib/api/services";

export const Route = createFileRoute("/stylist")({
  head: () => ({
    meta: [
      { title: "AI Stylist — CatalogIQ AI" },
      { name: "description", content: "Complete outfits for an occasion, style and budget." },
    ],
  }),
  component: StylistPage,
});

const STYLIST_FAILED = "Could not generate looks. Please try again.";
const OCCASIONS = ["Everyday", "Work", "Evening", "Travel", "Wedding guest"] as const;
const STYLES = ["Minimal", "Classic", "Street", "Utility", "Romantic"] as const;
const BODY_TYPES = ["Rectangle", "Athletic", "Pear", "Hourglass", "Oval"];

function StylistPage() {
  const [occasion, setOccasion] = useState<string>("Evening");
  const [style, setStyle] = useState<string>("Minimal");
  const [bodyType, setBodyType] = useState("Athletic");
  const [budget, setBudget] = useState("800");
  const [budgetError, setBudgetError] = useState<string | null>(null);
  const [notes, setNotes] = useState("");

  const looks = useMutation({
    mutationFn: postStylist,
    // getApiErrorMessage also handles 422 responses, whose `detail` is a list.
    onError: (err: unknown) => toast.error(getApiErrorMessage(err, STYLIST_FAILED)),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    const numericBudget = Number(budget);
    if (!Number.isFinite(numericBudget) || numericBudget <= 0) {
      const msg = "Please enter a valid budget greater than $0.";
      setBudgetError(msg);
      return;
    }
    setBudgetError(null);
    looks.mutate({ occasion, style, bodyType, budget: numericBudget, notes });
  }

  return (
    <AppShell
      title="AI Stylist"
      eyebrow="AI studio"
      description="Tell us the occasion and the look you like — the stylist assembles complete outfits from in-stock pieces."
    >
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[340px_1fr] lg:gap-14">
        <form
          onSubmit={submit}
          noValidate
          aria-label="Style brief"
          className="h-fit space-y-6 rounded-lg border border-border bg-card p-6 lg:sticky lg:top-32"
        >
          <h2 className="font-display text-xl">Your brief</h2>
          <ChoiceChips
            label="Occasion"
            options={OCCASIONS}
            value={occasion}
            onChange={setOccasion}
          />
          <ChoiceChips label="Style" options={STYLES} value={style} onChange={setStyle} />

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="body-type">Body type</Label>
              <Select value={bodyType} onValueChange={setBodyType}>
                <SelectTrigger id="body-type" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {BODY_TYPES.map((b) => (
                    <SelectItem key={b} value={b}>
                      {b}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="budget">Budget (USD)</Label>
              <Input
                id="budget"
                inputMode="numeric"
                value={budget}
                aria-invalid={budgetError ? true : undefined}
                aria-describedby={budgetError ? "budget-error" : undefined}
                onChange={(e) => setBudget(e.target.value)}
              />
            </div>
          </div>
          {budgetError && (
            <p id="budget-error" role="alert" className="-mt-3 text-xs text-destructive">
              {budgetError}
            </p>
          )}

          <div className="space-y-2">
            <Label htmlFor="notes">Notes</Label>
            <Textarea
              id="notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Avoid bright colours, prefer natural fabrics…"
            />
          </div>

          <Button type="submit" size="lg" className="w-full" disabled={looks.isPending}>
            {looks.isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Sparkles className="size-4" />
            )}
            {looks.isPending ? "Styling…" : "Generate looks"}
          </Button>
          <Notice icon={Info} className="text-xs">
            Looks are assembled by rules that match occasion, style and budget to catalogue tags.
          </Notice>
        </form>

        <div className="min-w-0 space-y-14" aria-live="polite">
          {looks.isPending && <ProductGridSkeleton count={3} className="xl:grid-cols-3" />}

          {looks.isError && (
            <ErrorState
              icon={Shirt}
              title="Couldn't generate looks"
              message={getApiErrorMessage(looks.error, STYLIST_FAILED)}
            >
              <Button size="sm" variant="ghost" onClick={() => looks.reset()}>
                Dismiss
              </Button>
            </ErrorState>
          )}

          {!looks.isPending && !looks.isError && !looks.data && (
            <EmptyState
              icon={Shirt}
              title="No looks yet"
              description="Fill in the brief and the stylist will assemble complete outfits from in-stock catalogue items."
            />
          )}

          {!looks.isPending && looks.data?.length === 0 && (
            <EmptyState
              icon={Shirt}
              title="No complete looks for this brief"
              description="Try a higher budget or a different occasion."
            />
          )}

          {!looks.isPending &&
            looks.data?.map((look, i) => (
              <article key={look.id} aria-labelledby={`look-${look.id}`}>
                <div className="mb-6 flex flex-wrap items-end justify-between gap-3 border-b border-border pb-4">
                  <div className="max-w-2xl">
                    <p className="eyebrow">Look {i + 1}</p>
                    <h2 id={`look-${look.id}`} className="mt-1 text-2xl">
                      {look.title}
                    </h2>
                    <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                      {look.summary}
                    </p>
                  </div>
                  <span className="rounded-full bg-secondary px-3 py-1 text-sm tabular-nums">
                    Look total ${look.total.toFixed(0)}
                  </span>
                </div>
                <ProductGrid dense>
                  {look.items.map((p) => (
                    <ProductCard key={p.id} product={p} />
                  ))}
                </ProductGrid>
              </article>
            ))}
        </div>
      </div>
    </AppShell>
  );
}

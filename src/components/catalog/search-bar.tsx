import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, Loader2, Search } from "lucide-react";

import { cn } from "@/lib/utils";

export function SearchBar({
  defaultValue = "",
  placeholder = "Describe what you're looking for…",
  onSearch,
  suggestions = [],
  loading,
  className,
}: {
  defaultValue?: string;
  placeholder?: string;
  onSearch: (value: string) => void;
  suggestions?: string[];
  loading?: boolean;
  className?: string;
}) {
  const [value, setValue] = useState(defaultValue);
  useEffect(() => setValue(defaultValue), [defaultValue]);

  function submit(e: FormEvent) {
    e.preventDefault();
    onSearch(value.trim());
  }

  return (
    <div className={cn("w-full", className)}>
      <form role="search" onSubmit={submit} className="group relative">
        <label htmlFor="semantic-search" className="sr-only">
          Search the catalogue in your own words
        </label>
        <Search
          className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <input
          id="semantic-search"
          type="search"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={placeholder}
          className="h-14 w-full rounded-lg border border-input bg-card pl-12 pr-32 text-base shadow-[var(--shadow-card)] placeholder:text-muted-foreground/80 focus-visible:border-foreground/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/30"
        />
        <button
          type="submit"
          disabled={loading}
          className="absolute right-2 top-1/2 inline-flex h-10 -translate-y-1/2 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition hover:bg-primary/85 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          {loading ? (
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          ) : (
            <ArrowRight className="size-4" aria-hidden="true" />
          )}
          <span className="hidden sm:inline">{loading ? "Searching" : "Search"}</span>
          <span className="sr-only sm:hidden">Search</span>
        </button>
      </form>

      {suggestions.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">Try:</span>
          {suggestions.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => {
                setValue(s);
                onSearch(s);
              }}
              className="rounded-full border border-border bg-background px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Clock, Search, Tag, X } from "lucide-react";

import { getSearchSuggestions } from "@/lib/api/services";
import type { SearchSuggestions } from "@/lib/api/types";
import { formatPrice } from "@/lib/format";
import { addRecentSearch, clearRecentSearches, getRecentSearches } from "@/lib/recent";
import { cn } from "@/lib/utils";

type Option =
  | { kind: "query"; label: string }
  | { kind: "recent"; label: string }
  | { kind: "product"; id: string; label: string; sub: string; image?: string | undefined }
  | { kind: "brand"; label: string }
  | { kind: "category"; label: string };

const EMPTY: SearchSuggestions = { products: [], brands: [], categories: [] };

/**
 * Header search with autocomplete. Suggestions come from GET /products/suggest
 * (store products, brands, categories); Enter runs semantic search on /search.
 * Recent searches are kept in this browser only.
 */
export function SearchAutocomplete({
  className,
  onDone,
  inputId,
}: {
  className?: string | undefined;
  onDone?: () => void;
  inputId: string;
}) {
  const navigate = useNavigate();
  const listId = useId();
  const [value, setValue] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [data, setData] = useState<SearchSuggestions>(EMPTY);
  const [recent, setRecent] = useState<string[]>([]);
  const boxRef = useRef<HTMLDivElement>(null);

  // Debounced suggestions; stale requests are aborted.
  useEffect(() => {
    const q = value.trim();
    if (q.length < 2) {
      setData(EMPTY);
      return;
    }
    const ctrl = new AbortController();
    const t = window.setTimeout(() => {
      getSearchSuggestions(q, ctrl.signal)
        .then(setData)
        .catch(() => setData(EMPTY));
    }, 180);
    return () => {
      window.clearTimeout(t);
      ctrl.abort();
    };
  }, [value]);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  const q = value.trim();
  const options: Option[] = q
    ? [
        { kind: "query", label: q },
        ...data.products.map((p): Option => ({
          kind: "product",
          id: p.id,
          label: p.name,
          sub: [p.brand, p.price != null ? formatPrice(p.price, p.currency ?? "USD") : null]
            .filter(Boolean)
            .join(" · "),
          image: p.image,
        })),
        ...data.brands.map((b): Option => ({ kind: "brand", label: b })),
        ...data.categories.map((c): Option => ({ kind: "category", label: c })),
      ]
    : recent.map((r): Option => ({ kind: "recent", label: r }));

  function finish() {
    setValue("");
    setOpen(false);
    setActive(-1);
    onDone?.();
  }

  function choose(o: Option) {
    if (o.kind === "query" || o.kind === "recent") {
      addRecentSearch(o.label);
      void navigate({ to: "/search", search: { q: o.label } });
    } else if (o.kind === "product") {
      void navigate({ to: "/product/$productId", params: { productId: o.id } });
    } else if (o.kind === "brand") {
      void navigate({ to: "/shop", search: { brand: o.label } });
    } else {
      void navigate({ to: "/shop", search: { category: o.label } });
    }
    finish();
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    const picked = active >= 0 ? options[active] : undefined;
    if (picked) return choose(picked);
    if (q) choose({ kind: "query", label: q });
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((i) => Math.min(options.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(-1, i - 1));
    } else if (e.key === "Escape") {
      setOpen(false);
      setActive(-1);
    }
  }

  const showList = open && options.length > 0;
  const optionId = (i: number) => `${listId}-opt-${i}`;

  return (
    <div ref={boxRef} className={cn("relative", className)}>
      <form role="search" onSubmit={submit}>
        <label htmlFor={inputId} className="sr-only">
          Search products, brands and categories
        </label>
        <Search
          className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <input
          id={inputId}
          type="search"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? optionId(active) : undefined}
          autoComplete="off"
          value={value}
          onFocus={() => {
            setRecent(getRecentSearches());
            setOpen(true);
          }}
          onChange={(e) => {
            setValue(e.target.value);
            setActive(-1);
            setOpen(true);
          }}
          onKeyDown={onKey}
          placeholder="Search products, brands or describe what you need…"
          className="h-11 w-full rounded-full border border-input bg-card pl-10 pr-4 text-sm shadow-sm placeholder:text-muted-foreground/80 focus-visible:border-primary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/15"
        />
      </form>

      {showList && (
        <div className="absolute inset-x-0 top-full z-50 mt-2 overflow-hidden rounded-xl border border-border bg-popover shadow-elevated">
          {!q && (
            <div className="flex items-center justify-between px-4 pb-1 pt-3">
              <p className="eyebrow">Recent searches</p>
              <button
                type="button"
                className="text-xs text-muted-foreground hover:text-foreground"
                onClick={() => {
                  clearRecentSearches();
                  setRecent([]);
                }}
              >
                Clear
              </button>
            </div>
          )}
          <ul id={listId} role="listbox" className="max-h-[420px] overflow-y-auto py-1.5">
            {options.map((o, i) => (
              <li
                key={`${o.kind}-${o.label}-${i}`}
                id={optionId(i)}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(o)}
                onMouseEnter={() => setActive(i)}
                className={cn(
                  "flex cursor-pointer items-center gap-3 px-4 py-2 text-sm",
                  i === active && "bg-accent",
                )}
              >
                {o.kind === "product" ? (
                  <span className="size-10 shrink-0 overflow-hidden rounded-md bg-muted">
                    {o.image && (
                      <img src={o.image} alt="" className="size-full object-cover" loading="lazy" />
                    )}
                  </span>
                ) : o.kind === "recent" ? (
                  <Clock className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                ) : o.kind === "query" ? (
                  <Search className="size-4 shrink-0 text-primary" aria-hidden="true" />
                ) : (
                  <Tag className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate">
                    {o.kind === "query" ? (
                      <>
                        Search for <strong>“{o.label}”</strong>
                      </>
                    ) : (
                      o.label
                    )}
                  </span>
                  {o.kind === "product" && o.sub && (
                    <span className="block truncate text-xs text-muted-foreground">{o.sub}</span>
                  )}
                  {(o.kind === "brand" || o.kind === "category") && (
                    <span className="block text-xs text-muted-foreground">
                      {o.kind === "brand" ? "Brand" : "Category"}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {value && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => setValue("")}
          className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-muted-foreground hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}

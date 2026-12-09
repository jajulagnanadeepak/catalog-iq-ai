import { useId } from "react";

import { cn } from "@/lib/utils";

/** Single-choice chip group with radio semantics and arrow-key support. */
export function ChoiceChips({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly string[];
  value: string;
  onChange: (v: string) => void;
}) {
  const id = useId();
  return (
    <div>
      <p id={id} className="mb-2.5 text-sm font-medium">
        {label}
      </p>
      <div
        role="radiogroup"
        aria-labelledby={id}
        className="flex flex-wrap gap-2"
        onKeyDown={(e) => {
          const i = options.indexOf(value);
          if (e.key === "ArrowRight" || e.key === "ArrowDown") {
            e.preventDefault();
            onChange(options[(i + 1) % options.length]!);
          } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
            e.preventDefault();
            onChange(options[(i - 1 + options.length) % options.length]!);
          }
        }}
      >
        {options.map((o) => {
          const checked = o === value;
          return (
            <button
              key={o}
              type="button"
              role="radio"
              aria-checked={checked}
              tabIndex={checked ? 0 : -1}
              onClick={() => onChange(o)}
              className={cn(
                "rounded-full border px-3.5 py-1.5 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
                checked
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-background text-muted-foreground hover:border-foreground/40 hover:text-foreground",
              )}
            >
              {o}
            </button>
          );
        })}
      </div>
    </div>
  );
}

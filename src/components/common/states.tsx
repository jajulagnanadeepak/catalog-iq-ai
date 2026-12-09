import type { ReactNode } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Section heading used across storefront, account and admin pages. */
export function SectionHeader({
  eyebrow,
  title,
  description,
  action,
  className,
  as: Heading = "h2",
}: {
  eyebrow?: string | undefined;
  title: string;
  description?: ReactNode | undefined;
  action?: ReactNode | undefined;
  className?: string | undefined;
  as?: "h1" | "h2" | "h3" | undefined;
}) {
  return (
    <div className={cn("mb-6 flex flex-wrap items-end justify-between gap-4", className)}>
      <div className="min-w-0 max-w-2xl">
        {eyebrow && <p className="eyebrow mb-2">{eyebrow}</p>}
        <Heading className="text-2xl text-foreground sm:text-3xl">{title}</Heading>
        {description && (
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{description}</p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/** A calm, centred empty state: icon, message, optional next step. */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon?: LucideIcon | undefined;
  title: string;
  description?: ReactNode | undefined;
  action?: ReactNode | undefined;
  className?: string | undefined;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border bg-card/60 px-6 py-14 text-center",
        className,
      )}
    >
      {Icon && (
        <span className="grid size-12 place-items-center rounded-full bg-secondary text-muted-foreground">
          <Icon className="size-5 stroke-[1.5]" aria-hidden="true" />
        </span>
      )}
      <p className="font-display text-lg text-foreground">{title}</p>
      {description && (
        <div className="max-w-md text-sm leading-relaxed text-muted-foreground">{description}</div>
      )}
      {action && <div className="mt-2 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}

/** Error state with the real error message and an optional retry. */
export function ErrorState({
  title,
  message,
  onRetry,
  retryLabel = "Retry",
  icon: Icon = AlertTriangle,
  className,
  children,
}: {
  title: string;
  message?: ReactNode | undefined;
  onRetry?: (() => void) | undefined;
  retryLabel?: string | undefined;
  icon?: LucideIcon | undefined;
  className?: string | undefined;
  children?: ReactNode | undefined;
}) {
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col items-center justify-center gap-3 rounded-lg border border-destructive/25 bg-destructive/[0.03] px-6 py-12 text-center",
        className,
      )}
    >
      <span className="grid size-11 place-items-center rounded-full bg-destructive/10 text-destructive">
        <Icon className="size-5" aria-hidden="true" />
      </span>
      <p className="font-medium text-foreground">{title}</p>
      {message && <p className="max-w-md text-sm text-muted-foreground">{message}</p>}
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry} className="mt-1">
          <RefreshCw className="size-4" />
          {retryLabel}
        </Button>
      )}
      {children}
    </div>
  );
}

/** Small honest notice, e.g. "Demo checkout — no payment is taken". */
export function Notice({
  icon: Icon,
  children,
  tone = "neutral",
  className,
}: {
  icon?: LucideIcon | undefined;
  children: ReactNode;
  tone?: "neutral" | "brand" | "warning" | undefined;
  className?: string | undefined;
}) {
  return (
    <div
      className={cn(
        "flex items-start gap-2.5 rounded-md border px-3.5 py-3 text-sm",
        tone === "neutral" && "border-border bg-secondary/60 text-muted-foreground",
        tone === "brand" && "border-brand/25 bg-brand-soft text-foreground",
        tone === "warning" && "border-warning/40 bg-warning/10 text-foreground",
        className,
      )}
    >
      {Icon && <Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />}
      <div className="min-w-0">{children}</div>
    </div>
  );
}

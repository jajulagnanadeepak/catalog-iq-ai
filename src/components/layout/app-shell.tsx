import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";

import { Footer } from "@/components/layout/footer";
import { SiteHeader } from "@/components/layout/site-header";
import { cn } from "@/lib/utils";

export interface Crumb {
  label: string;
  /** Internal path; omit for the current page. */
  to?: string;
  search?: Record<string, string>;
}

export function Breadcrumbs({ items, className }: { items: Crumb[]; className?: string }) {
  return (
    <nav aria-label="Breadcrumb" className={className}>
      <ol className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        {items.map((c, i) => (
          <li key={`${c.label}-${i}`} className="flex items-center gap-1.5">
            {i > 0 && <ChevronRight className="size-3" aria-hidden="true" />}
            {c.to ? (
              <Link
                to={c.to as "/"}
                search={c.search as never}
                className="hover:text-foreground hover:underline underline-offset-4"
              >
                {c.label}
              </Link>
            ) : (
              <span aria-current="page" className="text-foreground">
                {c.label}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** Storefront frame: announcement bar, header, page heading, content, footer. */
export function StoreLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
      >
        Skip to content
      </a>
      <SiteHeader />
      <main id="main" className="flex-1">
        {children}
      </main>
      <Footer />
    </div>
  );
}

/**
 * Standard page: storefront frame plus a page heading. Pages pass a title,
 * optional description, actions and breadcrumbs.
 */
export function AppShell({
  title,
  description,
  actions,
  eyebrow,
  breadcrumbs,
  hideTitle = false,
  contentClassName,
  children,
}: {
  title: string;
  description?: ReactNode | undefined;
  actions?: ReactNode | undefined;
  eyebrow?: string | undefined;
  breadcrumbs?: Crumb[] | undefined;
  /** Keep the h1 for screen readers but hide it visually (page renders its own). */
  hideTitle?: boolean | undefined;
  contentClassName?: string | undefined;
  children: ReactNode;
}) {
  return (
    <StoreLayout>
      <div className="container-page pt-6 sm:pt-8">
        {breadcrumbs && breadcrumbs.length > 0 && (
          <Breadcrumbs items={breadcrumbs} className="mb-5" />
        )}
        <div
          className={cn(
            "flex flex-wrap items-end justify-between gap-4 border-b border-border pb-6",
            hideTitle && "sr-only",
          )}
        >
          <div className="min-w-0 max-w-3xl">
            {eyebrow && <p className="eyebrow mb-2">{eyebrow}</p>}
            <h1 className="text-3xl text-foreground sm:text-4xl">{title}</h1>
            {description && (
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground sm:text-[15px]">
                {description}
              </p>
            )}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      </div>
      <div className={cn("container-page animate-rise py-8", contentClassName)}>{children}</div>
    </StoreLayout>
  );
}

import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Heart, LayoutGrid, LogIn, MapPin, Package, User } from "lucide-react";

import { useAuth } from "@/components/auth-context";
import { EmptyState } from "@/components/common/states";
import { AppShell } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { ORDER_STATUS_LABEL } from "@/lib/order-status";
import { cn } from "@/lib/utils";

const ACCOUNT_NAV = [
  { to: "/dashboard", label: "Overview", icon: LayoutGrid },
  { to: "/orders", label: "Orders", icon: Package },
  { to: "/wishlist", label: "Wishlist", icon: Heart },
  { to: "/addresses", label: "Addresses", icon: MapPin },
  { to: "/profile", label: "Profile & settings", icon: User },
] as const;

export function AccountNav() {
  return (
    <nav aria-label="Account">
      <ul className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible lg:pb-0">
        {ACCOUNT_NAV.map(({ to, label, icon: Icon }) => (
          <li key={to} className="shrink-0">
            <Link
              to={to}
              className={cn(
                "flex items-center gap-2.5 whitespace-nowrap rounded-md px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                "data-[status=active]:bg-secondary data-[status=active]:font-medium data-[status=active]:text-foreground",
              )}
            >
              <Icon className="size-4" aria-hidden="true" />
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Account pages: page heading plus a persistent account navigation. */
export function AccountLayout({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description?: ReactNode | undefined;
  actions?: ReactNode | undefined;
  children: ReactNode;
}) {
  return (
    <AppShell
      title={title}
      description={description}
      actions={actions}
      eyebrow="Your account"
      breadcrumbs={[
        { label: "Home", to: "/" },
        { label: "Account", to: "/dashboard" },
        { label: title },
      ]}
    >
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[220px_1fr] lg:gap-12">
        <aside className="lg:sticky lg:top-32 lg:h-fit">
          <AccountNav />
        </aside>
        <div className="min-w-0">{children}</div>
      </div>
    </AppShell>
  );
}

/** Shown on account pages when nobody is signed in. */
export function SignInPrompt({ title, description }: { title: string; description: string }) {
  return (
    <EmptyState
      icon={LogIn}
      title={title}
      description={description}
      action={
        <>
          <Button asChild>
            <Link to="/login">Log in</Link>
          </Button>
          <Button asChild variant="outline">
            <Link to="/signup">Create account</Link>
          </Button>
        </>
      }
    />
  );
}

const TONE = {
  good: "bg-success/10 text-success",
  wait: "bg-warning/15 text-[#92400e] dark:text-warning",
  bad: "bg-destructive/10 text-destructive",
  info: "bg-accent text-primary",
} as const;

function toneFor(status: string) {
  if (["delivered", "confirmed", "returned", "refunded"].includes(status)) return TONE.good;
  if (["pending_payment", "return_requested"].includes(status)) return TONE.wait;
  if (["cancelled", "payment_failed", "expired"].includes(status)) return TONE.bad;
  return TONE.info;
}

export function OrderStatusBadge({ status, demo }: { status: string; demo: boolean }) {
  const label = ORDER_STATUS_LABEL[status] ?? status.replace(/_/g, " ");
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium",
          toneFor(status),
        )}
      >
        <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
        {label}
      </span>
      {demo && (
        <span className="rounded-full border border-border px-2.5 py-0.5 text-xs text-muted-foreground">
          Demo order — not charged
        </span>
      )}
    </span>
  );
}

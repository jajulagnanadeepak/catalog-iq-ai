import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Info } from "lucide-react";

import {
  totalsByCurrency,
  useAdminInventory,
  useAdminOrders,
  useStoreCatalogue,
} from "@/components/admin/admin-data";
import { AdminPage, StatCard } from "@/components/admin/admin-shell";
import { OrderStatusBadge } from "@/components/account/account-layout";
import { ErrorState, Notice } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatMoney } from "@/lib/api/commerce";
import { getApiErrorMessage } from "@/lib/api/errors";
import { formatOrderDate } from "@/lib/format";

export const Route = createFileRoute("/admin/")({
  head: () => ({ meta: [{ title: "Dashboard — CatalogIQ Admin" }] }),
  component: AdminDashboard,
});

function lastNDays(n: number) {
  const days: string[] = [];
  const d = new Date();
  for (let i = n - 1; i >= 0; i--) {
    const x = new Date(d);
    x.setDate(d.getDate() - i);
    days.push(x.toISOString().slice(0, 10));
  }
  return days;
}

function AdminDashboard() {
  const orders = useAdminOrders();
  const inventory = useAdminInventory();
  const catalogue = useStoreCatalogue();

  const o = orders.data ?? [];
  const units = o.reduce((n, x) => n + x.items.reduce((m, l) => m + l.quantity, 0), 0);
  const customers = new Set(o.map((x) => x.email ?? "unknown")).size;
  const totals = totalsByCurrency(o);
  const outOfStock = inventory.data?.filter((r) => !r.in_stock) ?? [];
  const lowStock =
    inventory.data?.filter((r) => r.in_stock && r.quantity !== null && r.quantity <= 3) ?? [];

  const days = lastNDays(14);
  const perDay = days.map((day) => o.filter((x) => x.created_at.slice(0, 10) === day).length);
  const maxDay = Math.max(1, ...perDay);

  const loading = (v: React.ReactNode) =>
    orders.isPending ? <Skeleton className="h-8 w-16" /> : v;

  return (
    <AdminPage title="Dashboard" description="Store activity from the live admin API.">
      {orders.isError ? (
        <ErrorState
          title="Orders could not be loaded"
          message={getApiErrorMessage(orders.error, "Please try again.")}
          onRetry={() => void orders.refetch()}
          className="mb-8"
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Orders" value={loading(o.length)} hint="All demo orders placed" />
          <StatCard
            label="Order value"
            value={loading(
              totals.length === 0
                ? formatMoney(0)
                : totals.map((t) => formatMoney(t.total, t.currency)).join(" · "),
            )}
            hint="Demo orders — no payment was taken"
          />
          <StatCard label="Units ordered" value={loading(units)} hint="Across all orders" />
          <StatCard
            label="Ordering customers"
            value={loading(customers)}
            hint="Distinct emails on orders"
          />
        </div>
      )}

      <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Store products"
          value={
            catalogue.isPending ? (
              <Skeleton className="h-8 w-12" />
            ) : catalogue.isError ? (
              "Unavailable"
            ) : (
              catalogue.data.total
            )
          }
          unavailable={catalogue.isError}
          hint="In the store catalogue"
        />
        <StatCard
          label="Out of stock"
          value={
            inventory.isPending ? (
              <Skeleton className="h-8 w-12" />
            ) : inventory.isError ? (
              "Unavailable"
            ) : (
              outOfStock.length
            )
          }
          unavailable={inventory.isError}
          hint="Store products not available to buy"
        />
        <StatCard
          label="Low tracked stock"
          value={
            inventory.isPending ? (
              <Skeleton className="h-8 w-12" />
            ) : inventory.isError ? (
              "Unavailable"
            ) : (
              lowStock.length
            )
          }
          unavailable={inventory.isError}
          hint="3 units or fewer"
        />
        <StatCard
          label="Registered users"
          value="Not available"
          unavailable
          hint="The API has no admin users endpoint"
        />
      </div>

      <div className="mt-8 grid grid-cols-1 gap-6 xl:grid-cols-[1.6fr_1fr]">
        <section className="rounded-lg border border-border bg-card">
          <div className="flex items-center justify-between border-b border-border px-5 py-4">
            <h2 className="font-display text-lg">Recent orders</h2>
            <Button asChild variant="ghost" size="sm">
              <Link to="/admin/orders">
                All orders <ArrowRight className="size-4" />
              </Link>
            </Button>
          </div>
          {orders.isPending ? (
            <div className="space-y-2 p-5">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : o.length === 0 ? (
            <p className="p-8 text-center text-sm text-muted-foreground">No orders yet.</p>
          ) : (
            <ul className="divide-y divide-border">
              {o.slice(0, 6).map((x) => (
                <li
                  key={x.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm"
                >
                  <div className="min-w-0">
                    <p className="truncate">{x.email ?? "unknown"}</p>
                    <p className="text-xs text-muted-foreground">
                      <span className="font-mono">#{x.id.slice(-8).toUpperCase()}</span> ·{" "}
                      {formatOrderDate(x.created_at, true)}
                    </p>
                  </div>
                  <div className="flex items-center gap-4">
                    <OrderStatusBadge status={x.status} demo={false} />
                    <span className="tabular-nums">{formatMoney(x.total, x.currency)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="space-y-6">
          <section className="rounded-lg border border-border bg-card p-5">
            <h2 className="font-display text-lg">Orders, last 14 days</h2>
            {orders.isPending ? (
              <Skeleton className="mt-4 h-28 w-full" />
            ) : (
              <>
                <div
                  className="mt-5 flex h-28 items-end gap-1"
                  role="img"
                  aria-label={`Orders per day over the last 14 days: ${perDay.join(", ")}`}
                >
                  {perDay.map((n, i) => (
                    <div
                      key={days[i]}
                      className="flex h-full flex-1 flex-col justify-end"
                      title={`${days[i]}: ${n}`}
                    >
                      <div
                        className="rounded-t-sm bg-foreground/85"
                        style={{
                          height: n === 0 ? "2px" : `${(n / maxDay) * 100}%`,
                          opacity: n === 0 ? 0.25 : 1,
                        }}
                      />
                    </div>
                  ))}
                </div>
                <div className="mt-2 flex justify-between text-[11px] text-muted-foreground">
                  <span>{formatOrderDate(days[0]!)}</span>
                  <span>Today</span>
                </div>
              </>
            )}
          </section>

          <section className="rounded-lg border border-border bg-card p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg">Stock alerts</h2>
              <Button asChild variant="ghost" size="sm">
                <Link to="/admin/products">Manage</Link>
              </Button>
            </div>
            {inventory.isPending ? (
              <Skeleton className="mt-4 h-16 w-full" />
            ) : inventory.isError ? (
              <p className="mt-3 text-sm text-destructive">
                {getApiErrorMessage(inventory.error, "Inventory could not be loaded.")}
              </p>
            ) : outOfStock.length + lowStock.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">No stock alerts.</p>
            ) : (
              <ul className="mt-3 divide-y divide-border text-sm">
                {[...outOfStock, ...lowStock].slice(0, 6).map((r) => (
                  <li key={r.product_id} className="flex justify-between gap-3 py-2">
                    <span className="truncate">{r.name ?? r.product_id}</span>
                    <span className={r.in_stock ? "text-warning" : "text-destructive"}>
                      {r.in_stock ? `${r.quantity} left` : "Out of stock"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      <Notice icon={Info} className="mt-8">
        Revenue, traffic and conversion analytics aren&apos;t collected, so they aren&apos;t shown.
        All figures above come from orders and inventory returned by the admin API.
      </Notice>
    </AdminPage>
  );
}

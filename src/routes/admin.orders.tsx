import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { Search } from "lucide-react";

import { useAdminOrders } from "@/components/admin/admin-data";
import { AdminPage } from "@/components/admin/admin-shell";
import { OrderStatusBadge } from "@/components/account/account-layout";
import { EmptyState, ErrorState } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { formatMoney, type Order } from "@/lib/api/commerce";
import { getApiErrorMessage } from "@/lib/api/errors";
import { formatOrderDate } from "@/lib/format";

export const Route = createFileRoute("/admin/orders")({
  head: () => ({ meta: [{ title: "Orders — CatalogIQ Admin" }] }),
  component: AdminOrders,
});

function OrderDetail({ order, onClose }: { order: Order | null; onClose: () => void }) {
  return (
    <Sheet open={order !== null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
        {order && (
          <>
            <SheetHeader>
              <SheetTitle className="font-display text-xl font-normal">
                Order #{order.id.slice(-8).toUpperCase()}
              </SheetTitle>
              <SheetDescription>{formatOrderDate(order.created_at, true)}</SheetDescription>
            </SheetHeader>
            <div className="space-y-6 px-4 pb-6">
              <OrderStatusBadge status={order.status} demo={order.demo} />
              <dl className="grid grid-cols-[110px_1fr] gap-y-2 text-sm">
                <dt className="text-muted-foreground">Customer</dt>
                <dd className="truncate">{order.email ?? "unknown"}</dd>
                <dt className="text-muted-foreground">Payment</dt>
                <dd>
                  {order.payment_status === "not_charged_demo"
                    ? "Not charged (demo)"
                    : order.payment_status}
                </dd>
                <dt className="text-muted-foreground">Full ID</dt>
                <dd className="break-all font-mono text-xs">{order.id}</dd>
              </dl>
              <ul className="divide-y divide-border border-y border-border text-sm">
                {order.items.map((l) => (
                  <li key={l.product_id} className="flex justify-between gap-3 py-3">
                    <span>
                      <Link
                        to="/product/$productId"
                        params={{ productId: l.product_id }}
                        className="hover:underline underline-offset-4"
                      >
                        {l.name}
                      </Link>
                      <span className="block text-xs text-muted-foreground">
                        {l.quantity} × {formatMoney(l.unit_price, l.currency)}
                      </span>
                    </span>
                    <span className="tabular-nums">{formatMoney(l.line_total, l.currency)}</span>
                  </li>
                ))}
              </ul>
              <div className="flex justify-between font-medium">
                <span>Total</span>
                <span className="tabular-nums">{formatMoney(order.total, order.currency)}</span>
              </div>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

function AdminOrders() {
  const orders = useAdminOrders();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const [selected, setSelected] = useState<Order | null>(null);

  const statuses = [...new Set((orders.data ?? []).map((o) => o.status))];
  const rows = (orders.data ?? []).filter((o) => {
    const text = `${o.id} ${o.email ?? ""} ${o.items.map((l) => l.name).join(" ")}`.toLowerCase();
    if (q.trim() && !text.includes(q.trim().toLowerCase())) return false;
    if (status !== "all" && o.status !== status) return false;
    return true;
  });

  return (
    <AdminPage
      title="Orders"
      crumbs={[{ label: "Orders" }]}
      description="Every demo order across all customers."
    >
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative min-w-56 flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            aria-label="Search orders"
            placeholder="Search order ID, email or product"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="pl-9"
          />
        </div>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="w-40" aria-label="Status filter">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            {statuses.map((s) => (
              <SelectItem key={s} value={s} className="capitalize">
                {s.replace(/_/g, " ")}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {orders.isPending ? (
        <div className="space-y-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : orders.isError ? (
        <ErrorState
          title="Orders could not be loaded"
          message={getApiErrorMessage(orders.error, "Please try again.")}
          onRetry={() => void orders.refetch()}
        />
      ) : rows.length === 0 ? (
        <EmptyState
          title={orders.data.length === 0 ? "No orders yet" : "No orders match"}
          description={
            orders.data.length === 0
              ? "Orders appear here when customers check out."
              : "Try a different search or status."
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-card">
          <table className="w-full min-w-[720px] text-sm">
            <caption className="sr-only">All orders</caption>
            <thead className="border-b border-border bg-secondary/50 text-left">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">
                  Order
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Customer
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Date
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Items
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Status
                </th>
                <th scope="col" className="px-4 py-3 text-right font-medium">
                  Total
                </th>
                <th scope="col" className="px-4 py-3">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((o) => (
                <tr key={o.id} className="hover:bg-secondary/30">
                  <td className="px-4 py-3 font-mono text-xs">#{o.id.slice(-8).toUpperCase()}</td>
                  <td className="max-w-56 truncate px-4 py-3">{o.email ?? "unknown"}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                    {formatOrderDate(o.created_at)}
                  </td>
                  <td className="px-4 py-3 tabular-nums">
                    {o.items.reduce((n, l) => n + l.quantity, 0)}
                  </td>
                  <td className="px-4 py-3">
                    <OrderStatusBadge status={o.status} demo={false} />
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {formatMoney(o.total, o.currency)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Button variant="ghost" size="sm" onClick={() => setSelected(o)}>
                      Details
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {orders.data && orders.data.length > 0 && (
        <p className="mt-3 text-xs text-muted-foreground">
          Showing {rows.length} of {orders.data.length} orders · all are demo orders, no payment
          taken
        </p>
      )}
      <OrderDetail order={selected} onClose={() => setSelected(null)} />
    </AdminPage>
  );
}

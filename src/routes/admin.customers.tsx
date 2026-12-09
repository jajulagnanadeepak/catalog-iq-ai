import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Info, Search, Users } from "lucide-react";

import { customersFromOrders, useAdminOrders } from "@/components/admin/admin-data";
import { AdminPage } from "@/components/admin/admin-shell";
import { EmptyState, ErrorState, Notice } from "@/components/common/states";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { formatMoney } from "@/lib/api/commerce";
import { getApiErrorMessage } from "@/lib/api/errors";
import { formatOrderDate } from "@/lib/format";

export const Route = createFileRoute("/admin/customers")({
  head: () => ({ meta: [{ title: "Customers — CatalogIQ Admin" }] }),
  component: AdminCustomers,
});

function AdminCustomers() {
  const orders = useAdminOrders();
  const [q, setQ] = useState("");
  const customers = customersFromOrders(orders.data ?? []).filter((c) =>
    c.email.toLowerCase().includes(q.trim().toLowerCase()),
  );

  return (
    <AdminPage
      title="Customers"
      crumbs={[{ label: "Customers" }]}
      description="Customers who have placed at least one order."
    >
      <Notice icon={Info} className="mb-6">
        The API doesn&apos;t expose a list of user accounts, roles or account status to admins, so
        this page is built from order records only. Accounts without orders aren&apos;t listed, and
        roles are changed by an operator from the command line.
      </Notice>

      <div className="relative mb-4 max-w-md">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          type="search"
          aria-label="Search customers"
          placeholder="Search by email"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="pl-9"
        />
      </div>

      {orders.isPending ? (
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : orders.isError ? (
        <ErrorState
          title="Customers could not be loaded"
          message={getApiErrorMessage(orders.error, "Please try again.")}
          onRetry={() => void orders.refetch()}
        />
      ) : customers.length === 0 ? (
        <EmptyState
          icon={Users}
          title={q ? "No customers match" : "No customers yet"}
          description={
            q ? "Try a different email." : "Customers appear here after their first order."
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-card">
          <table className="w-full min-w-[600px] text-sm">
            <caption className="sr-only">Customers with orders</caption>
            <thead className="border-b border-border bg-secondary/50 text-left">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">
                  Customer
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Orders
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Units
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Last order
                </th>
                <th scope="col" className="px-4 py-3 text-right font-medium">
                  Order value (demo)
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {customers.map((c) => (
                <tr key={c.email} className="hover:bg-secondary/30">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-secondary text-xs font-semibold uppercase">
                        {c.email.slice(0, 2)}
                      </span>
                      <span className="truncate">{c.email}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3 tabular-nums">{c.orders}</td>
                  <td className="px-4 py-3 tabular-nums">{c.units}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                    {formatOrderDate(c.lastOrder)}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {c.totals.map((t) => formatMoney(t.total, t.currency)).join(" · ")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AdminPage>
  );
}

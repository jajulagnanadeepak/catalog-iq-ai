import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { Loader2, Search } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { ORDER_STATUS_LABEL } from "@/lib/order-status";
import { formatAddress } from "@/lib/api/account";
import { OrderTimeline } from "@/components/account/order-parts";
import { paymentLabel } from "@/lib/order-status";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Label } from "@/components/ui/label";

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
import {
  ADMIN_NEXT,
  adminRefundOrder,
  adminSetOrderStatus,
  formatMoney,
  type AdminTarget,
  type Order,
} from "@/lib/api/commerce";
import { getApiErrorMessage } from "@/lib/api/errors";
import { formatOrderDate } from "@/lib/format";

export const Route = createFileRoute("/admin/orders")({
  head: () => ({ meta: [{ title: "Orders — CatalogIQ Admin" }] }),
  component: AdminOrders,
});

function AdminOrderControls({ order }: { order: Order }) {
  const qc = useQueryClient();
  const next = ADMIN_NEXT[order.status] ?? [];
  const [target, setTarget] = useState<AdminTarget | "">("");
  const [carrier, setCarrier] = useState(order.carrier ?? "");
  const [tracking, setTracking] = useState(order.tracking_number ?? "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const done = (o: Order) => {
    qc.setQueryData<Order[]>(["admin", "orders"], (rows) =>
      rows?.map((r) => (r.id === o.id ? o : r)),
    );
    setTarget("");
    setNote("");
  };

  async function apply(e: React.FormEvent) {
    e.preventDefault();
    if (!target) return;
    if (target === "shipped" && (!carrier.trim() || !tracking.trim()))
      return setError("Enter the carrier and tracking number.");
    setBusy(true);
    setError(null);
    try {
      done(
        await adminSetOrderStatus(order.id, {
          status: target,
          ...(target === "shipped"
            ? { carrier: carrier.trim(), tracking_number: tracking.trim() }
            : {}),
          ...(note.trim() ? { note: note.trim() } : {}),
        }),
      );
      toast.success(`Order moved to ${ORDER_STATUS_LABEL[target] ?? target}.`);
    } catch (err) {
      setError(getApiErrorMessage(err, "The update failed."));
    } finally {
      setBusy(false);
    }
  }

  async function refund() {
    setBusy(true);
    setError(null);
    try {
      done(await adminRefundOrder(order.id));
      toast.success("Refund initiated through Razorpay.");
    } catch (err) {
      setError(getApiErrorMessage(err, "The refund failed."));
    } finally {
      setBusy(false);
    }
  }

  if (next.length === 0 && order.payment_status !== "paid") {
    return (
      <p className="text-sm text-muted-foreground">
        No further actions for an order that is{" "}
        {ORDER_STATUS_LABEL[order.status]?.toLowerCase() ?? order.status}.
      </p>
    );
  }
  return (
    <div className="space-y-4 rounded-lg border border-border p-4">
      {next.length > 0 && (
        <form onSubmit={apply} className="space-y-3">
          <Label htmlFor="next-status">Update status</Label>
          <Select value={target} onValueChange={(v) => setTarget(v as AdminTarget)}>
            <SelectTrigger id="next-status">
              <SelectValue placeholder="Choose the next step" />
            </SelectTrigger>
            <SelectContent>
              {next.map((s) => (
                <SelectItem key={s} value={s}>
                  {s === "delivered" && order.status === "return_requested"
                    ? "Reject return (keep delivered)"
                    : s === "returned"
                      ? "Accept return (refunds if paid)"
                      : (ORDER_STATUS_LABEL[s] ?? s)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {target === "shipped" && (
            <div className="grid grid-cols-2 gap-2">
              <Input
                aria-label="Carrier"
                placeholder="Carrier"
                value={carrier}
                onChange={(e) => setCarrier(e.target.value)}
              />
              <Input
                aria-label="Tracking number"
                placeholder="Tracking number"
                value={tracking}
                onChange={(e) => setTracking(e.target.value)}
              />
            </div>
          )}
          {target && (
            <Input
              aria-label="Note (optional)"
              placeholder="Note for the history (optional)"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          )}
          {target === "cancelled" && order.payment_status === "paid" && (
            <p className="text-xs text-muted-foreground">
              Cancelling refunds the full amount through Razorpay.
            </p>
          )}
          <Button type="submit" size="sm" disabled={!target || busy}>
            {busy && <Loader2 className="size-4 animate-spin" />} Apply
          </Button>
        </form>
      )}
      {order.payment_status === "paid" && !["cancelled", "returned"].includes(order.status) && (
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="outline" size="sm" disabled={busy}>
              Refund in full
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                Refund {formatMoney(order.total, order.currency)}?
              </AlertDialogTitle>
              <AlertDialogDescription>
                Razorpay returns the full amount to the customer&apos;s payment method. This
                can&apos;t be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={() => void refund()}>Refund</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

function OrderDetail({ order, onClose }: { order: Order | null; onClose: () => void }) {
  return (
    <Sheet open={order !== null} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
        {order && (
          <>
            <SheetHeader>
              <SheetTitle className="font-display text-xl font-bold">
                Order #{order.id.slice(-8).toUpperCase()}
              </SheetTitle>
              <SheetDescription>{formatOrderDate(order.created_at, true)}</SheetDescription>
            </SheetHeader>
            <div className="space-y-6 px-4 pb-6">
              <div className="flex flex-wrap items-center gap-2">
                <OrderStatusBadge status={order.status} demo={order.demo} />
                {order.needs_review && (
                  <span className="rounded-full bg-destructive/10 px-2.5 py-0.5 text-xs font-medium text-destructive">
                    Needs review: paid after it closed
                  </span>
                )}
              </div>
              <AdminOrderControls
                key={`${order.id}-${order.status}-${order.payment_status}`}
                order={order}
              />
              <dl className="grid grid-cols-[110px_1fr] gap-y-2 text-sm">
                <dt className="text-muted-foreground">Customer</dt>
                <dd className="truncate">{order.email ?? "deleted account"}</dd>
                <dt className="text-muted-foreground">Payment</dt>
                <dd>{paymentLabel(order)}</dd>
                {order.shipping_address && (
                  <>
                    <dt className="text-muted-foreground">Ship to</dt>
                    <dd>
                      {order.shipping_address.full_name}, {formatAddress(order.shipping_address)} ·{" "}
                      {order.shipping_address.phone}
                    </dd>
                  </>
                )}
                {order.tracking_number && (
                  <>
                    <dt className="text-muted-foreground">Tracking</dt>
                    <dd>
                      {order.carrier} · <span className="font-mono">{order.tracking_number}</span>
                    </dd>
                  </>
                )}
                {(order.cancel_reason || order.return_reason) && (
                  <>
                    <dt className="text-muted-foreground">Reason</dt>
                    <dd>{order.return_reason ?? order.cancel_reason}</dd>
                  </>
                )}
                <dt className="text-muted-foreground">Full ID</dt>
                <dd className="break-all font-mono text-xs">{order.id}</dd>
              </dl>
              <ul className="divide-y divide-border border-y border-border text-sm">
                {order.items.map((l, i) => (
                  <li key={`${l.product_id}-${i}`} className="flex justify-between gap-3 py-3">
                    <span>
                      <Link
                        to="/product/$productId"
                        params={{ productId: l.product_id }}
                        className="underline-offset-4 hover:underline"
                      >
                        {l.name}
                      </Link>
                      <span className="block text-xs text-muted-foreground">
                        {[l.color, l.size && `Size ${l.size}`].filter(Boolean).join(" · ")}
                        {(l.color || l.size) && " · "}
                        {l.quantity} × {formatMoney(l.unit_price, l.currency)}
                      </span>
                    </span>
                    <span className="tabular-nums">{formatMoney(l.line_total, l.currency)}</span>
                  </li>
                ))}
              </ul>
              <div className="flex justify-between font-medium">
                <span>Total charged</span>
                <span className="tabular-nums">{formatMoney(order.total, order.currency)}</span>
              </div>
              <section>
                <h3 className="mb-3 text-sm font-semibold">History</h3>
                <OrderTimeline order={order} />
              </section>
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
  const [selectedId, setSelected] = useState<string | null>(null);
  const selected = orders.data?.find((o) => o.id === selectedId) ?? null;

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
      description="Every order across all customers: fulfil, cancel and refund."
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
                    <Button variant="ghost" size="sm" onClick={() => setSelected(o.id)}>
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

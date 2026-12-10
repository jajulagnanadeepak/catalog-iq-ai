import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ScrollText } from "lucide-react";
import { useState } from "react";

import { AdminPage } from "@/components/admin/admin-shell";
import { EmptyState, ErrorState } from "@/components/common/states";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { getAuditLog } from "@/lib/api/admin";
import { getApiErrorMessage } from "@/lib/api/errors";
import { formatOrderDate } from "@/lib/format";

export const Route = createFileRoute("/admin/audit")({
  head: () => ({ meta: [{ title: "Audit log — CatalogIQ Admin" }] }),
  component: AuditLog,
});

const LABELS: Record<string, string> = {
  "order.status": "Order status changed",
  "order.refund": "Order refunded",
  "coupon.upsert": "Coupon saved",
  "product.create": "Product created",
  "product.update": "Product edited",
  "product.archive": "Product archived",
  "product.restore": "Product restored",
  "product.image_upload": "Image uploaded",
  "product.images": "Images reordered",
  "user.update": "User role/status changed",
};

function describe(detail: Record<string, unknown> | null | undefined): string {
  if (!detail) return "";
  return Object.entries(detail)
    .map(([k, v]) =>
      v && typeof v === "object" && "from" in v && "to" in v
        ? `${k}: ${String((v as { from: unknown }).from)} → ${String((v as { to: unknown }).to)}`
        : `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`,
    )
    .join(" · ");
}

function AuditLog() {
  const [action, setAction] = useState("all");
  const log = useQuery({
    queryKey: ["admin", "audit", action],
    queryFn: () => getAuditLog(action === "all" ? undefined : action),
  });

  return (
    <AdminPage
      title="Audit log"
      crumbs={[{ label: "Audit log" }]}
      description="Every admin change, newest first. Entries can't be edited or deleted from the app."
    >
      <div className="mb-4">
        <Select value={action} onValueChange={setAction}>
          <SelectTrigger className="w-52" aria-label="Filter by action">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All actions</SelectItem>
            <SelectItem value="order">Orders</SelectItem>
            <SelectItem value="product">Products</SelectItem>
            <SelectItem value="user">Users</SelectItem>
            <SelectItem value="coupon">Coupons</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {log.isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : log.isError ? (
        <ErrorState
          title="The audit log could not be loaded"
          message={getApiErrorMessage(log.error, "Please try again.")}
          onRetry={() => void log.refetch()}
        />
      ) : log.data.length === 0 ? (
        <EmptyState
          icon={ScrollText}
          title="No admin actions yet"
          description="Changes made in the admin area appear here."
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-card">
          <table className="w-full min-w-[720px] text-sm">
            <caption className="sr-only">Admin audit log</caption>
            <thead className="border-b border-border bg-secondary/50 text-left">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">
                  When
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Admin
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Action
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Target
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Details
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {log.data.map((e) => (
                <tr key={e.id}>
                  <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                    {formatOrderDate(e.at, true)}
                  </td>
                  <td className="px-4 py-3">
                    {e.actor_email ?? <span className="font-mono text-xs">{e.actor}</span>}
                  </td>
                  <td className="px-4 py-3">{LABELS[e.action] ?? e.action}</td>
                  <td className="px-4 py-3 font-mono text-xs">{e.target}</td>
                  <td className="px-4 py-3 text-xs text-muted-foreground">{describe(e.detail)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AdminPage>
  );
}

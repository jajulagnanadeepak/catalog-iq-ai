import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, TicketPercent } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { AdminPage } from "@/components/admin/admin-shell";
import { EmptyState, ErrorState } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { getAdminCoupons, putAdminCoupon, type Coupon } from "@/lib/api/commerce";
import { getApiErrorMessage } from "@/lib/api/errors";
import { formatOrderDate, formatPrice } from "@/lib/format";

export const Route = createFileRoute("/admin/coupons")({
  head: () => ({ meta: [{ title: "Coupons — CatalogIQ Admin" }] }),
  component: AdminCoupons,
});

type Draft = {
  code: string;
  kind: "percent" | "fixed";
  value: string;
  min_subtotal: string;
  max_uses: string;
  expires_at: string;
  description: string;
};

const EMPTY: Draft = {
  code: "",
  kind: "percent",
  value: "",
  min_subtotal: "",
  max_uses: "",
  expires_at: "",
  description: "",
};

function CouponForm({ onDone }: { onDone: () => void }) {
  const qc = useQueryClient();
  const [d, setD] = useState<Draft>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setD((x) => ({ ...x, [k]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    const value = Number(d.value);
    if (!/^[A-Za-z0-9_-]{3,40}$/.test(d.code))
      return setError("Code: 3–40 letters, digits, - or _.");
    if (!(value > 0)) return setError("Enter a discount value above zero.");
    if (d.kind === "percent" && value > 90)
      return setError("Percentage coupons are capped at 90%.");
    setBusy(true);
    setError(null);
    try {
      await putAdminCoupon(d.code, {
        kind: d.kind,
        value,
        min_subtotal: Number(d.min_subtotal) || 0,
        max_uses: d.max_uses ? Number(d.max_uses) : null,
        expires_at: d.expires_at ? new Date(`${d.expires_at}T23:59:59`).toISOString() : null,
        active: true,
        description: d.description.trim() || null,
      });
      await qc.invalidateQueries({ queryKey: ["admin", "coupons"] });
      toast.success(`Coupon ${d.code.toUpperCase()} saved.`);
      onDone();
    } catch (err) {
      setError(getApiErrorMessage(err, "The coupon could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      noValidate
      className="grid gap-4 rounded-xl border border-border bg-card p-5 sm:grid-cols-3"
    >
      <div className="space-y-1.5">
        <Label htmlFor="c-code">Code</Label>
        <Input id="c-code" value={d.code} onChange={set("code")} placeholder="WELCOME10" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="c-kind">Type</Label>
        <select
          id="c-kind"
          value={d.kind}
          onChange={set("kind")}
          className="h-10 w-full rounded-md border border-input bg-card px-3 text-sm"
        >
          <option value="percent">Percent off</option>
          <option value="fixed">Fixed amount off</option>
        </select>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="c-value">{d.kind === "percent" ? "Percent" : "Amount"}</Label>
        <Input id="c-value" inputMode="decimal" value={d.value} onChange={set("value")} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="c-min">Minimum subtotal (optional)</Label>
        <Input
          id="c-min"
          inputMode="decimal"
          value={d.min_subtotal}
          onChange={set("min_subtotal")}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="c-max">Usage limit (optional)</Label>
        <Input id="c-max" inputMode="numeric" value={d.max_uses} onChange={set("max_uses")} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="c-exp">Expires (optional)</Label>
        <Input id="c-exp" type="date" value={d.expires_at} onChange={set("expires_at")} />
      </div>
      <div className="space-y-1.5 sm:col-span-3">
        <Label htmlFor="c-desc">Internal description (optional)</Label>
        <Input id="c-desc" value={d.description} onChange={set("description")} />
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive sm:col-span-3">
          {error}
        </p>
      )}
      <div className="flex gap-2 sm:col-span-3">
        <Button type="submit" disabled={busy}>
          {busy && <Loader2 className="size-4 animate-spin" />} Save coupon
        </Button>
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function AdminCoupons() {
  const qc = useQueryClient();
  const coupons = useQuery({ queryKey: ["admin", "coupons"], queryFn: getAdminCoupons });
  const [adding, setAdding] = useState(false);

  async function toggle(c: Coupon) {
    try {
      const { code, used_count: _used, ...rest } = c;
      await putAdminCoupon(code, { ...rest, active: !c.active });
      await qc.invalidateQueries({ queryKey: ["admin", "coupons"] });
      toast.success(`${code} ${c.active ? "deactivated" : "activated"}.`);
    } catch (err) {
      toast.error(getApiErrorMessage(err, "The coupon could not be updated."));
    }
  }

  return (
    <AdminPage
      title="Coupons"
      crumbs={[{ label: "Coupons" }]}
      description="Discount codes are validated and applied by the server at checkout."
      actions={
        !adding && (
          <Button onClick={() => setAdding(true)}>
            <Plus className="size-4" /> New coupon
          </Button>
        )
      }
    >
      <div className="space-y-6">
        {adding && <CouponForm onDone={() => setAdding(false)} />}
        {coupons.isPending ? (
          <Skeleton className="h-40 w-full" />
        ) : coupons.isError ? (
          <ErrorState
            title="Coupons could not be loaded"
            message={getApiErrorMessage(coupons.error, "Please try again.")}
            onRetry={() => void coupons.refetch()}
          />
        ) : coupons.data.length === 0 ? (
          <EmptyState
            icon={TicketPercent}
            title="No coupons yet"
            description="Create a code to offer a percentage or fixed discount."
          />
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="bg-secondary/60 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-medium">Code</th>
                  <th className="px-4 py-3 font-medium">Discount</th>
                  <th className="px-4 py-3 font-medium">Minimum</th>
                  <th className="px-4 py-3 font-medium">Used</th>
                  <th className="px-4 py-3 font-medium">Expires</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {coupons.data.map((c) => (
                  <tr key={c.code}>
                    <td className="px-4 py-3 font-mono font-medium">{c.code}</td>
                    <td className="px-4 py-3">
                      {c.kind === "percent" ? `${c.value}% off` : `${formatPrice(c.value)} off`}
                    </td>
                    <td className="px-4 py-3">
                      {c.min_subtotal ? formatPrice(c.min_subtotal) : "—"}
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      {c.used_count}
                      {c.max_uses ? ` / ${c.max_uses}` : ""}
                    </td>
                    <td className="px-4 py-3">
                      {c.expires_at ? formatOrderDate(c.expires_at) : "Never"}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={
                          c.active
                            ? "rounded-full bg-success/10 px-2.5 py-0.5 text-xs font-medium text-success"
                            : "rounded-full bg-secondary px-2.5 py-0.5 text-xs text-muted-foreground"
                        }
                      >
                        {c.active ? "Active" : "Inactive"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button size="sm" variant="ghost" onClick={() => void toggle(c)}>
                        {c.active ? "Deactivate" : "Activate"}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AdminPage>
  );
}

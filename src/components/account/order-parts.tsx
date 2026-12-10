import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Check, Circle, FileText, Loader2, RotateCcw, ShoppingBag, XCircle } from "lucide-react";
import { toast } from "sonner";

import { ORDER_STATUS_LABEL } from "@/lib/order-status";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  cancelOrder,
  CUSTOMER_CANCELLABLE,
  requestReturn,
  type Order,
  type StatusEvent,
} from "@/lib/api/commerce";
import { getApiErrorMessage } from "@/lib/api/errors";
import type { Product } from "@/lib/api/types";
import { formatOrderDate } from "@/lib/format";
import { useCart } from "@/lib/store/cart-wishlist";
import { cn } from "@/lib/utils";

const PAID_FLOW = [
  "pending_payment",
  "confirmed",
  "processing",
  "shipped",
  "out_for_delivery",
  "delivered",
];
const DEMO_FLOW = ["placed", "processing", "shipped", "out_for_delivery", "delivered"];
const STEP_LABEL: Record<string, string> = {
  pending_payment: "Order placed",
  placed: "Order placed",
  confirmed: "Payment confirmed",
  processing: "Processing",
  shipped: "Shipped",
  out_for_delivery: "Out for delivery",
  delivered: "Delivered",
};
const TERMINAL = ["cancelled", "payment_failed", "expired", "return_requested", "returned"];

/**
 * Timeline built only from the order's recorded history. Future steps are
 * shown as upcoming, never with invented dates; ``out_for_delivery`` can be
 * skipped by the store, so it is marked skipped once the order is delivered.
 */
export function OrderTimeline({ order }: { order: Order }) {
  const history = order.status_history ?? [];
  const seen = new Map<string, StatusEvent>();
  history.forEach((h) => seen.set(h.status, h));

  if (TERMINAL.includes(order.status)) {
    return (
      <ol className="space-y-4" aria-label="Order history">
        {history.map((h, i) => (
          <li key={`${h.status}-${i}`} className="flex gap-3">
            <span
              className={cn(
                "mt-0.5 grid size-6 shrink-0 place-items-center rounded-full",
                ["cancelled", "payment_failed", "expired"].includes(h.status)
                  ? "bg-destructive/10 text-destructive"
                  : "bg-primary text-primary-foreground",
              )}
            >
              {["cancelled", "payment_failed", "expired"].includes(h.status) ? (
                <XCircle className="size-3.5" />
              ) : (
                <Check className="size-3.5" />
              )}
            </span>
            <div>
              <p className="text-sm font-medium">{ORDER_STATUS_LABEL[h.status] ?? h.status}</p>
              <p className="text-xs text-muted-foreground">
                {formatOrderDate(h.at, true)}
                {h.note ? ` · ${h.note}` : ""}
              </p>
            </div>
          </li>
        ))}
      </ol>
    );
  }

  const flow = order.payment_method === "razorpay" ? PAID_FLOW : DEMO_FLOW;
  const currentIndex = flow.indexOf(order.status);
  return (
    <ol className="space-y-0" aria-label="Order progress">
      {flow.map((step, i) => {
        const event = seen.get(step);
        const done = Boolean(event) || i < currentIndex;
        const skipped = !event && done;
        const current = i === currentIndex;
        return (
          <li key={step} className="relative flex gap-3 pb-6 last:pb-0">
            {i < flow.length - 1 && (
              <span
                aria-hidden="true"
                className={cn(
                  "absolute left-3 top-7 h-[calc(100%-1.75rem)] w-px",
                  i < currentIndex ? "bg-primary" : "bg-border",
                )}
              />
            )}
            <span
              className={cn(
                "relative grid size-6 shrink-0 place-items-center rounded-full border",
                done && !skipped
                  ? "border-primary bg-primary text-primary-foreground"
                  : current
                    ? "border-primary text-primary"
                    : "border-border text-muted-foreground",
              )}
            >
              {done && !skipped ? (
                <Check className="size-3.5" />
              ) : (
                <Circle className="size-2 fill-current" />
              )}
            </span>
            <div>
              <p
                className={cn("text-sm", done || current ? "font-medium" : "text-muted-foreground")}
              >
                {STEP_LABEL[step]}
                {current && <span className="sr-only"> (current)</span>}
              </p>
              <p className="text-xs text-muted-foreground">
                {event
                  ? `${formatOrderDate(event.at, true)}${event.note ? ` · ${event.note}` : ""}`
                  : skipped
                    ? "Skipped"
                    : "Upcoming"}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function ReasonDialog({
  trigger,
  title,
  description,
  confirmLabel,
  minLength = 3,
  onConfirm,
}: {
  trigger: React.ReactNode;
  title: string;
  description: string;
  confirmLabel: string;
  minLength?: number;
  onConfirm: (reason: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (reason.trim().length < minLength) return setError("Please tell us briefly why.");
    setBusy(true);
    setError(null);
    try {
      await onConfirm(reason.trim());
      setOpen(false);
    } catch (err) {
      setError(getApiErrorMessage(err, "That didn't work. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-w-md">
        <form onSubmit={submit} noValidate>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <div className="my-5 space-y-1.5">
            <Label htmlFor="reason">Reason</Label>
            <Textarea
              id="reason"
              value={reason}
              maxLength={500}
              onChange={(e) => setReason(e.target.value)}
              aria-invalid={error ? true : undefined}
            />
            {error && (
              <p role="alert" className="text-xs text-destructive">
                {error}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="size-4 animate-spin" />} {confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function OrderActions({
  order,
  products,
}: {
  order: Order;
  products: Map<string, Product> | undefined;
}) {
  const qc = useQueryClient();
  const { addItem } = useCart();
  const save = (o: Order) => {
    qc.setQueryData(["orders", order.id], o);
    void qc.invalidateQueries({ queryKey: ["orders"], exact: true });
  };
  const paid = order.payment_status === "paid";

  function reorder() {
    let added = 0;
    const missing: string[] = [];
    for (const line of order.items) {
      const product = products?.get(line.product_id);
      if (!product || product.inStock === false) {
        missing.push(line.name);
        continue;
      }
      addItem(product, line.quantity, {
        ...(line.size ? { size: line.size } : {}),
        ...(line.color ? { color: line.color } : {}),
      });
      added += 1;
    }
    if (added)
      toast.success(`Added ${added} item${added === 1 ? "" : "s"} to your bag at current prices.`);
    if (missing.length) toast.error(`Unavailable now: ${missing.join(", ")}`);
  }

  return (
    <div className="flex flex-wrap gap-2">
      <Button asChild variant="outline">
        <Link to="/order/$orderId/invoice" params={{ orderId: order.id }}>
          <FileText className="size-4" /> {order.demo ? "Order summary" : "Invoice"}
        </Link>
      </Button>
      <Button variant="outline" onClick={reorder} disabled={!products}>
        <ShoppingBag className="size-4" /> Buy again
      </Button>
      {CUSTOMER_CANCELLABLE.includes(order.status) && (
        <ReasonDialog
          trigger={
            <Button variant="outline" className="text-destructive hover:text-destructive">
              <XCircle className="size-4" /> Cancel order
            </Button>
          }
          title="Cancel this order?"
          description={
            paid
              ? "We'll cancel the order and refund the full amount to your original payment method through Razorpay. Refunds usually take 5–7 working days to appear."
              : "We'll cancel the order and release the items. You have not been charged."
          }
          confirmLabel="Cancel order"
          onConfirm={async (reason) => {
            save(await cancelOrder(order.id, reason));
            toast.success(
              paid ? "Order cancelled. Your refund has been initiated." : "Order cancelled.",
            );
          }}
        />
      )}
      {order.status === "delivered" && (
        <ReasonDialog
          trigger={
            <Button variant="outline">
              <RotateCcw className="size-4" /> Request a return
            </Button>
          }
          title="Request a return"
          description="Returns are accepted within 30 days of delivery. The store reviews each request; refunds go back to your original payment method once the return is accepted."
          confirmLabel="Submit request"
          onConfirm={async (reason) => {
            save(await requestReturn(order.id, reason));
            toast.success("Return requested. We'll review it shortly.");
          }}
        />
      )}
    </div>
  );
}

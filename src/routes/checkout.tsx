import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CreditCard,
  FlaskConical,
  Info,
  Loader2,
  Lock,
  MapPin,
  Plus,
  ShoppingBag,
  Tag,
  X,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { AddressForm } from "@/components/account/address-form";
import { formatAddress } from "@/lib/api/account";
import { useAuth } from "@/components/auth-context";
import { OrderSummary } from "@/components/cart/order-summary";
import { ProductImage } from "@/components/catalog/product-card";
import { EmptyState, ErrorState, Notice } from "@/components/common/states";
import { AppShell } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { addAddress, listAddresses, type AddressInput } from "@/lib/api/account";
import {
  getPaymentsConfig,
  getQuote,
  placeOrder,
  reportPaymentFailed,
  verifyRazorpayPayment,
  type DeliveryMethod,
} from "@/lib/api/commerce";
import { getApiErrorMessage } from "@/lib/api/errors";
import { getShoppingSessionId } from "@/lib/api/tracking";
import { formatPrice } from "@/lib/format";
import { openRazorpayCheckout } from "@/lib/razorpay";
import { lineKey, toCartLine, useCart } from "@/lib/store/cart-wishlist";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/checkout")({
  head: () => ({ meta: [{ title: "Checkout — CatalogIQ AI" }] }),
  component: CheckoutPage,
});

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={`step-${n}`} className="rounded-xl border border-border bg-card p-6">
      <div className="mb-5 flex items-center gap-3">
        <span className="grid size-7 place-items-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
          {n}
        </span>
        <h2 id={`step-${n}`} className="font-display text-lg">
          {title}
        </h2>
      </div>
      {children}
    </section>
  );
}

function newIdempotencyKey() {
  return `co-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

type Method = "razorpay" | "demo";

const choice = (on: boolean) =>
  on ? "border-primary bg-accent/50 ring-1 ring-primary" : "border-border hover:border-primary/50";

function CheckoutPage() {
  const { items, count, total, clear } = useCart();
  const { user, isAuthenticated, isLoading } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [addressId, setAddressId] = useState<string | null>(null);
  const [addingAddress, setAddingAddress] = useState(false);
  const [delivery, setDelivery] = useState<DeliveryMethod>("standard");
  const [couponInput, setCouponInput] = useState("");
  const [coupon, setCoupon] = useState<string | undefined>(undefined);
  const [method, setMethod] = useState<Method | null>(null);
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One key per checkout attempt: a double click or a network retry returns
  // the same order instead of creating (and charging for) a second one.
  const attemptKey = useRef(newIdempotencyKey());

  const lines = useMemo(() => items.map(toCartLine), [items]);
  const config = useQuery({ queryKey: ["payments-config"], queryFn: getPaymentsConfig });
  const addresses = useQuery({
    queryKey: ["addresses"],
    queryFn: listAddresses,
    enabled: isAuthenticated,
  });
  const quote = useQuery({
    queryKey: ["quote", lines, delivery, coupon],
    queryFn: () => getQuote(lines, delivery, coupon),
    enabled: isAuthenticated && lines.length > 0,
    placeholderData: keepPreviousData,
    retry: false,
  });

  const razorpayOn = config.data?.razorpay.enabled === true;
  const demoOn = config.data?.demo_checkout === true;
  const chosenMethod: Method | null = method ?? (razorpayOn ? "razorpay" : demoOn ? "demo" : null);
  const selectedAddress =
    addresses.data?.find((a) => a.id === addressId) ??
    addresses.data?.find((a) => a.is_default) ??
    addresses.data?.[0];
  const couponError =
    coupon && quote.isError ? getApiErrorMessage(quote.error, "Invalid coupon.") : null;
  const needsAddress = chosenMethod === "razorpay";

  async function saveAddress(a: AddressInput) {
    const list = await addAddress(a);
    queryClient.setQueryData(["addresses"], list);
    const added = list.find((x) => x.line1 === a.line1 && x.postal_code === a.postal_code);
    setAddressId(added?.id ?? null);
    setAddingAddress(false);
  }

  function finish(orderId: string, message: string) {
    clear();
    void queryClient.invalidateQueries({ queryKey: ["orders"] });
    attemptKey.current = newIdempotencyKey();
    toast.success(message);
    void navigate({ to: "/order/$orderId", params: { orderId } });
  }

  async function submit() {
    if (!chosenMethod) return;
    if (needsAddress && !selectedAddress) {
      setError("Add a shipping address to continue.");
      return;
    }
    setError(null);
    setPlacing(true);
    try {
      const order = await placeOrder(lines, {
        sessionId: getShoppingSessionId(),
        paymentMethod: chosenMethod,
        delivery,
        coupon,
        addressId: selectedAddress?.id,
        idempotencyKey: attemptKey.current,
      });
      if (chosenMethod === "demo") {
        finish(order.id, "Demo order placed. No payment was taken.");
        return;
      }
      if (order.payment_status === "paid") {
        finish(order.id, "Payment already confirmed for this order.");
        return;
      }
      if (!order.payment) throw new Error("The payment could not be started. Please try again.");
      const outcome = await openRazorpayCheckout(order.payment, {
        name: selectedAddress?.full_name ?? user?.full_name,
        email: user?.email,
        contact: selectedAddress?.phone ?? user?.phone,
      });
      if (outcome.kind === "success") {
        // The browser callback alone proves nothing: the server checks the signature.
        const confirmed = await verifyRazorpayPayment({ order_id: order.id, ...outcome.response });
        finish(confirmed.id, "Payment confirmed. Thank you for your order!");
        return;
      }
      await reportPaymentFailed(
        order.id,
        outcome.kind === "failed" ? outcome.reason : "Checkout closed before paying",
      ).catch(() => undefined);
      attemptKey.current = newIdempotencyKey();
      setError(
        outcome.kind === "failed"
          ? `Payment failed: ${outcome.reason}. You have not been charged. Please try again.`
          : "Payment was not completed. Your bag is saved, so you can try again.",
      );
    } catch (err) {
      setError(getApiErrorMessage(err, "The order couldn't be placed. Please try again."));
    } finally {
      setPlacing(false);
    }
  }

  if (items.length === 0 && !placing) {
    return (
      <AppShell
        title="Checkout"
        breadcrumbs={[{ label: "Bag", to: "/cart" }, { label: "Checkout" }]}
      >
        <EmptyState
          icon={ShoppingBag}
          title="Nothing to check out"
          description="Your bag is empty. Add a few pieces first."
          action={
            <Button asChild>
              <Link to="/shop">Shop all</Link>
            </Button>
          }
        />
      </AppShell>
    );
  }

  const options = quote.data?.delivery_options ?? [];
  const payLabel = placing
    ? "Processing…"
    : chosenMethod === "demo"
      ? "Place demo order"
      : quote.data
        ? `Pay ${formatPrice(quote.data.total, quote.data.currency)}`
        : "Pay";

  return (
    <AppShell
      title="Checkout"
      breadcrumbs={[{ label: "Bag", to: "/cart" }, { label: "Checkout" }]}
      description="Delivery, payment and a final review."
    >
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          {!isLoading && !isAuthenticated ? (
            <Step n={1} title="Account">
              <p className="mb-3 text-sm text-muted-foreground">
                Orders are saved to your account, so log in or create one to continue. Your bag is
                kept.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button asChild>
                  <Link to="/login">Log in</Link>
                </Button>
                <Button asChild variant="outline">
                  <Link to="/signup">Create account</Link>
                </Button>
              </div>
            </Step>
          ) : (
            <>
              <Step n={1} title="Shipping address">
                {addresses.isPending ? (
                  <p className="text-sm text-muted-foreground">Loading saved addresses…</p>
                ) : addresses.isError ? (
                  <ErrorState
                    title="Addresses could not be loaded"
                    message={getApiErrorMessage(addresses.error, "Please try again.")}
                    onRetry={() => void addresses.refetch()}
                  />
                ) : addingAddress || addresses.data.length === 0 ? (
                  <AddressForm
                    idPrefix="checkout-addr"
                    submitLabel="Use this address"
                    onSubmit={saveAddress}
                    onCancel={addresses.data.length ? () => setAddingAddress(false) : undefined}
                  />
                ) : (
                  <div className="space-y-3">
                    <fieldset className="grid gap-3 sm:grid-cols-2">
                      <legend className="sr-only">Choose a shipping address</legend>
                      {addresses.data.map((a) => (
                        <label
                          key={a.id}
                          className={cn(
                            "flex cursor-pointer gap-3 rounded-lg border p-4 text-sm transition-colors",
                            choice(selectedAddress?.id === a.id),
                          )}
                        >
                          <input
                            type="radio"
                            name="address"
                            className="mt-1 accent-primary"
                            checked={selectedAddress?.id === a.id}
                            onChange={() => setAddressId(a.id)}
                          />
                          <span>
                            <span className="block font-medium">{a.full_name}</span>
                            <span className="block text-muted-foreground">{formatAddress(a)}</span>
                            <span className="block text-muted-foreground">{a.phone}</span>
                          </span>
                        </label>
                      ))}
                    </fieldset>
                    <Button variant="outline" size="sm" onClick={() => setAddingAddress(true)}>
                      <Plus className="size-4" /> New address
                    </Button>
                  </div>
                )}
              </Step>

              <Step n={2} title="Delivery">
                {options.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Calculating delivery options…</p>
                ) : (
                  <fieldset className="grid gap-3 sm:grid-cols-2">
                    <legend className="sr-only">Delivery speed</legend>
                    {options.map((o) => (
                      <label
                        key={o.method}
                        className={cn(
                          "flex cursor-pointer items-center justify-between gap-3 rounded-lg border p-4 text-sm",
                          choice(delivery === o.method),
                        )}
                      >
                        <span className="flex items-center gap-3">
                          <input
                            type="radio"
                            name="delivery"
                            className="accent-primary"
                            checked={delivery === o.method}
                            onChange={() => setDelivery(o.method)}
                          />
                          <span>
                            <span className="block font-medium">{o.label}</span>
                            {o.estimate && (
                              <span className="block text-muted-foreground">{o.estimate}</span>
                            )}
                          </span>
                        </span>
                        <span className="font-medium tabular-nums">
                          {o.fee === 0 ? "Free" : formatPrice(o.fee, quote.data?.currency)}
                        </span>
                      </label>
                    ))}
                  </fieldset>
                )}
                <p className="mt-3 text-xs text-muted-foreground">
                  Orders are packed and shipped by the store. The carrier and tracking number appear
                  on your order once it ships. We don&apos;t promise delivery dates we can&apos;t
                  guarantee.
                </p>
              </Step>

              <Step n={3} title="Payment">
                {config.isPending ? (
                  <p className="text-sm text-muted-foreground">Checking payment options…</p>
                ) : config.isError ? (
                  <ErrorState
                    title="Payment options could not be loaded"
                    message={getApiErrorMessage(config.error, "Please try again.")}
                    onRetry={() => void config.refetch()}
                  />
                ) : !razorpayOn && !demoOn ? (
                  <Notice icon={Info} tone="neutral">
                    Online payment isn&apos;t available right now. {config.data.razorpay.reason}
                  </Notice>
                ) : (
                  <fieldset className="space-y-3">
                    <legend className="sr-only">Payment method</legend>
                    {razorpayOn && (
                      <PayOption
                        checked={chosenMethod === "razorpay"}
                        onChange={() => setMethod("razorpay")}
                        icon={CreditCard}
                        title="Pay securely with Razorpay"
                        detail={
                          config.data.razorpay.mode === "test"
                            ? "Test mode: use Razorpay test cards or UPI. No real money moves."
                            : "Cards, UPI, net banking and wallets. Card details go directly to Razorpay."
                        }
                        badge={config.data.razorpay.mode === "test" ? "Test mode" : undefined}
                      />
                    )}
                    {demoOn && (
                      <PayOption
                        checked={chosenMethod === "demo"}
                        onChange={() => setMethod("demo")}
                        icon={FlaskConical}
                        title="Demo order (no payment)"
                        detail="Records the order for testing. Nothing is charged and nothing ships."
                      />
                    )}
                    {!razorpayOn && (
                      <p className="text-xs text-muted-foreground">
                        Card payments are unavailable: {config.data.razorpay.reason}
                      </p>
                    )}
                  </fieldset>
                )}
              </Step>
            </>
          )}

          <Step n={isAuthenticated ? 4 : 2} title={`Review items (${count})`}>
            <ul className="divide-y divide-border">
              {items.map((item) => (
                <li key={lineKey(item)} className="flex items-center gap-4 py-3">
                  <div className="h-16 w-13 shrink-0 overflow-hidden rounded-md bg-secondary">
                    <ProductImage product={item.product} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{item.product.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {[item.color, item.size && `Size ${item.size}`, `Qty ${item.quantity}`]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  <span className="text-sm tabular-nums">
                    {formatPrice(
                      item.product.price * item.quantity,
                      item.product.currency || "USD",
                    )}
                  </span>
                </li>
              ))}
            </ul>
            <Button asChild variant="link" size="sm" className="mt-2 px-0">
              <Link to="/cart">Edit bag</Link>
            </Button>
          </Step>
        </div>

        <OrderSummary subtotal={total} count={count} totals={quote.data} pending={quote.isFetching}>
          {isAuthenticated && (
            <form
              className="space-y-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                setCoupon(couponInput.trim().toUpperCase() || undefined);
              }}
            >
              <Label htmlFor="coupon" className="flex items-center gap-1.5 text-xs">
                <Tag className="size-3.5" /> Coupon code
              </Label>
              {coupon && !couponError ? (
                <div className="flex items-center justify-between rounded-md bg-success/10 px-3 py-2 text-sm text-success">
                  <span className="font-medium">{coupon} applied</span>
                  <button
                    type="button"
                    aria-label="Remove coupon"
                    onClick={() => {
                      setCoupon(undefined);
                      setCouponInput("");
                    }}
                  >
                    <X className="size-4" />
                  </button>
                </div>
              ) : (
                <div className="flex gap-2">
                  <Input
                    id="coupon"
                    value={couponInput}
                    onChange={(e) => setCouponInput(e.target.value)}
                    placeholder="Enter code"
                    aria-invalid={couponError ? true : undefined}
                    aria-describedby={couponError ? "coupon-error" : undefined}
                  />
                  <Button type="submit" variant="outline" disabled={!couponInput.trim()}>
                    Apply
                  </Button>
                </div>
              )}
              {couponError && (
                <p id="coupon-error" role="alert" className="text-xs text-destructive">
                  {couponError}
                </p>
              )}
            </form>
          )}
          {quote.isError && !coupon && (
            <p role="alert" className="text-sm text-destructive">
              {getApiErrorMessage(quote.error, "Your bag couldn't be priced. Please review it.")}
            </p>
          )}
          {error && (
            <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {error}
            </p>
          )}
          <Button
            size="lg"
            className="w-full"
            disabled={
              !isAuthenticated ||
              placing ||
              !chosenMethod ||
              !quote.data ||
              Boolean(couponError) ||
              (needsAddress && !selectedAddress)
            }
            onClick={() => void submit()}
          >
            {placing ? <Loader2 className="size-4 animate-spin" /> : <Lock className="size-4" />}
            {payLabel}
          </Button>
          {needsAddress && !selectedAddress && isAuthenticated && (
            <p className="flex items-center justify-center gap-1.5 text-center text-xs text-muted-foreground">
              <MapPin className="size-3.5" /> Add a shipping address to continue.
            </p>
          )}
        </OrderSummary>
      </div>
    </AppShell>
  );
}

function PayOption({
  checked,
  onChange,
  icon: Icon,
  title,
  detail,
  badge,
}: {
  checked: boolean;
  onChange: () => void;
  icon: typeof CreditCard;
  title: string;
  detail: string;
  badge?: string | undefined;
}) {
  return (
    <label
      className={cn("flex cursor-pointer gap-3 rounded-lg border p-4 text-sm", choice(checked))}
    >
      <input
        type="radio"
        name="payment"
        className="mt-1 accent-primary"
        checked={checked}
        onChange={onChange}
      />
      <Icon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
      <span>
        <span className="flex items-center gap-2 font-medium">
          {title}
          {badge && (
            <span className="rounded-full bg-warning/15 px-2 py-0.5 text-[11px] font-semibold text-[#92400e]">
              {badge}
            </span>
          )}
        </span>
        <span className="block text-muted-foreground">{detail}</span>
      </span>
    </label>
  );
}

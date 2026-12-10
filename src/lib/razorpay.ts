/**
 * Razorpay Checkout (WS-P4).
 *
 * The official script is loaded on demand, in the browser only. Card/UPI
 * details are entered in Razorpay's own frame and never reach this app.
 * The success callback is NOT proof of payment: its signature is verified
 * by the server before the order is confirmed.
 */
import type { PaymentHandoff } from "@/lib/api/commerce";

const SCRIPT_URL = "https://checkout.razorpay.com/v1/checkout.js";

export interface RazorpaySuccess {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
}

interface RazorpayInstance {
  open(): void;
  on(event: "payment.failed", cb: (resp: { error?: { description?: string } }) => void): void;
}

type RazorpayCtor = new (options: Record<string, unknown>) => RazorpayInstance;

declare global {
  interface Window {
    Razorpay?: RazorpayCtor;
  }
}

let loading: Promise<RazorpayCtor> | null = null;

export function loadRazorpay(): Promise<RazorpayCtor> {
  if (typeof window === "undefined")
    return Promise.reject(new Error("Payments run in the browser."));
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  loading ??= new Promise<RazorpayCtor>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () =>
      window.Razorpay ? resolve(window.Razorpay) : reject(new Error("Razorpay failed to load."));
    script.onerror = () => {
      loading = null;
      reject(new Error("Couldn't reach Razorpay. Check your connection and try again."));
    };
    document.head.appendChild(script);
  });
  return loading;
}

export type CheckoutOutcome =
  | { kind: "success"; response: RazorpaySuccess }
  | { kind: "failed"; reason: string }
  | { kind: "dismissed" };

/** Opens Razorpay Checkout and resolves once the customer finishes or closes it. */
export async function openRazorpayCheckout(
  handoff: PaymentHandoff,
  prefill: {
    name?: string | null | undefined;
    email?: string | null | undefined;
    contact?: string | null | undefined;
  },
): Promise<CheckoutOutcome> {
  const Razorpay = await loadRazorpay();
  return new Promise<CheckoutOutcome>((resolve) => {
    let lastFailure: string | null = null;
    const rzp = new Razorpay({
      key: handoff.key_id,
      order_id: handoff.razorpay_order_id,
      amount: handoff.amount_minor,
      currency: handoff.currency,
      name: "CatalogIQ AI",
      description: "Order payment",
      prefill: {
        ...(prefill.name ? { name: prefill.name } : {}),
        ...(prefill.email ? { email: prefill.email } : {}),
        ...(prefill.contact ? { contact: prefill.contact } : {}),
      },
      theme: { color: "#2563EB" },
      handler: (response: RazorpaySuccess) => resolve({ kind: "success", response }),
      modal: {
        // Customers can retry inside the modal after a failure, so only report
        // the failure once they close it.
        ondismiss: () =>
          resolve(lastFailure ? { kind: "failed", reason: lastFailure } : { kind: "dismissed" }),
      },
    });
    rzp.on("payment.failed", (resp) => {
      lastFailure = resp.error?.description ?? "Payment failed";
    });
    rzp.open();
  });
}

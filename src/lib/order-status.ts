/** Customer-facing order and payment wording (WS-P4). */
import type { Order } from "@/lib/api/commerce";

export const ORDER_STATUS_LABEL: Record<string, string> = {
  pending_payment: "Awaiting payment",
  placed: "Placed",
  confirmed: "Payment confirmed",
  processing: "Processing",
  shipped: "Shipped",
  out_for_delivery: "Out for delivery",
  delivered: "Delivered",
  cancelled: "Cancelled",
  payment_failed: "Payment failed",
  expired: "Expired",
  return_requested: "Return requested",
  returned: "Returned",
  refunded: "Refunded",
};

export function paymentLabel(order: Order): string {
  switch (order.payment_status) {
    case "not_charged_demo":
      return "Not charged (demo)";
    case "created":
      return "Awaiting payment";
    case "paid":
      return "Paid via Razorpay";
    case "failed":
      return "Payment failed — not charged";
    case "refund_pending":
      return "Refund in progress";
    case "refunded":
      return "Refunded";
    default:
      return order.payment_status.replace(/_/g, " ");
  }
}

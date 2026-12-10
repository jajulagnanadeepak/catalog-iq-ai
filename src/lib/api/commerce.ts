/** Server-side cart, checkout, payments, orders and admin tools (WS-M, WS-P4). */
import { apiClient } from "./client";

export interface CartLine {
  product_id: string;
  quantity: number;
  size?: string;
  color?: string;
}

export interface OrderLine {
  product_id: string;
  name: string;
  unit_price: number;
  currency: string;
  quantity: number;
  line_total: number;
  size?: string | null;
  color?: string | null;
  sku?: string | null;
  image?: string | null;
}

export type DeliveryMethod = "standard" | "express";

export interface DeliveryOption {
  method: DeliveryMethod;
  label: string;
  fee: number;
  /** Only present when a shipping provider actually supplies an estimate. */
  estimate?: string | null;
}

export interface Totals {
  currency: string;
  subtotal: number;
  discount: number;
  shipping: number;
  tax: number;
  total: number;
  total_minor: number;
  coupon_code: string | null;
  tax_rate: number;
  tax_configured: boolean;
  delivery: DeliveryOption;
}

export interface Quote extends Totals {
  delivery_options: DeliveryOption[];
}

export interface ShippingAddress {
  full_name: string;
  phone: string;
  line1: string;
  line2?: string | null;
  city: string;
  state: string;
  postal_code: string;
  country: string;
}

export interface StatusEvent {
  status: string;
  at: string;
  by?: string;
  note?: string;
}

export interface PaymentHandoff {
  provider: "razorpay";
  key_id: string;
  razorpay_order_id: string;
  amount_minor: number;
  currency: string;
}

export interface Order {
  id: string;
  items: OrderLine[];
  total: number;
  currency: string;
  status: string;
  demo: boolean;
  payment_status: string;
  created_at: string;
  email?: string | null;
  totals?: Totals;
  delivery?: DeliveryOption;
  shipping_address?: ShippingAddress | null;
  status_history?: StatusEvent[];
  payment_method?: "demo" | "razorpay";
  razorpay_order_id?: string;
  carrier?: string;
  tracking_number?: string;
  cancel_reason?: string;
  return_reason?: string;
  needs_review?: boolean;
  /** Present only on a freshly created, unpaid Razorpay order. */
  payment?: PaymentHandoff;
}

export interface PaymentsConfig {
  razorpay: {
    enabled: boolean;
    mode: "test" | "live" | null;
    key_id?: string;
    reason: string | null;
  };
  demo_checkout: boolean;
}

export interface Coupon {
  code: string;
  kind: "percent" | "fixed";
  value: number;
  min_subtotal: number;
  max_uses: number | null;
  used_count: number;
  expires_at: string | null;
  active: boolean;
  description?: string | null;
}

export interface InventoryRow {
  product_id: string;
  name: string | null;
  in_stock: boolean;
  quantity: number | null;
}

export async function getServerCart(): Promise<CartLine[]> {
  const { data } = await apiClient.get<{ items: CartLine[] }>("/cart");
  return (data.items ?? []).map(({ product_id, quantity, size, color }) => ({
    product_id,
    quantity,
    ...(size ? { size } : {}),
    ...(color ? { color } : {}),
  }));
}

export async function putServerCart(items: CartLine[]): Promise<void> {
  await apiClient.put("/cart", { items });
}

export interface PlaceOrderOptions {
  sessionId?: string | undefined;
  paymentMethod?: "demo" | "razorpay";
  delivery?: DeliveryMethod;
  coupon?: string | undefined;
  addressId?: string | undefined;
  idempotencyKey?: string | undefined;
}

export async function placeOrder(items: CartLine[], opts: PlaceOrderOptions = {}): Promise<Order> {
  const { data } = await apiClient.post<Order>("/orders", {
    items,
    ...(opts.sessionId ? { session_id: opts.sessionId } : {}),
    ...(opts.paymentMethod ? { payment_method: opts.paymentMethod } : {}),
    ...(opts.delivery ? { delivery: opts.delivery } : {}),
    ...(opts.coupon ? { coupon: opts.coupon } : {}),
    ...(opts.addressId ? { address_id: opts.addressId } : {}),
    ...(opts.idempotencyKey ? { idempotency_key: opts.idempotencyKey } : {}),
  });
  return data;
}

export async function getQuote(
  items: CartLine[],
  delivery: DeliveryMethod,
  coupon?: string,
): Promise<Quote> {
  const { data } = await apiClient.post<Quote>("/checkout/quote", {
    items,
    delivery,
    ...(coupon ? { coupon } : {}),
  });
  return data;
}

export async function getPaymentsConfig(): Promise<PaymentsConfig> {
  return (await apiClient.get<PaymentsConfig>("/payments/config")).data;
}

export async function verifyRazorpayPayment(body: {
  order_id: string;
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}): Promise<Order> {
  return (await apiClient.post<Order>("/payments/razorpay/verify", body)).data;
}

export async function reportPaymentFailed(orderId: string, reason: string): Promise<Order> {
  return (await apiClient.post<Order>("/payments/razorpay/failed", { order_id: orderId, reason }))
    .data;
}

export async function cancelOrder(orderId: string, reason: string): Promise<Order> {
  return (await apiClient.post<Order>(`/orders/${encodeURIComponent(orderId)}/cancel`, { reason }))
    .data;
}

export async function requestReturn(orderId: string, reason: string): Promise<Order> {
  return (await apiClient.post<Order>(`/orders/${encodeURIComponent(orderId)}/return`, { reason }))
    .data;
}

export type AdminTarget =
  "processing" | "shipped" | "out_for_delivery" | "delivered" | "returned" | "cancelled";

export async function adminSetOrderStatus(
  orderId: string,
  body: { status: AdminTarget; carrier?: string; tracking_number?: string; note?: string },
): Promise<Order> {
  return (await apiClient.patch<Order>(`/admin/orders/${encodeURIComponent(orderId)}/status`, body))
    .data;
}

export async function adminRefundOrder(orderId: string): Promise<Order> {
  return (await apiClient.post<Order>(`/admin/orders/${encodeURIComponent(orderId)}/refund`)).data;
}

export async function getAdminCoupons(): Promise<Coupon[]> {
  return (await apiClient.get<Coupon[]>("/admin/coupons")).data;
}

export async function putAdminCoupon(
  code: string,
  body: Omit<Coupon, "code" | "used_count">,
): Promise<Coupon> {
  return (await apiClient.put<Coupon>(`/admin/coupons/${encodeURIComponent(code)}`, body)).data;
}

/** Which admin actions the backend accepts from each status. */
export const ADMIN_NEXT: Record<string, AdminTarget[]> = {
  placed: ["processing", "cancelled"],
  confirmed: ["processing", "cancelled"],
  processing: ["shipped", "cancelled"],
  shipped: ["out_for_delivery", "delivered"],
  out_for_delivery: ["delivered"],
  return_requested: ["returned", "delivered"],
};

export const CUSTOMER_CANCELLABLE = ["pending_payment", "placed", "confirmed", "processing"];

export async function getOrders(): Promise<Order[]> {
  return (await apiClient.get<Order[]>("/orders")).data;
}

export async function getOrder(orderId: string): Promise<Order> {
  return (await apiClient.get<Order>(`/orders/${encodeURIComponent(orderId)}`)).data;
}

export async function getAdminOrders(): Promise<Order[]> {
  return (await apiClient.get<Order[]>("/admin/orders")).data;
}

export async function getAdminInventory(): Promise<InventoryRow[]> {
  return (await apiClient.get<InventoryRow[]>("/admin/inventory")).data;
}

export async function setAdminInventory(productId: string, quantity: number): Promise<void> {
  await apiClient.put(`/admin/inventory/${encodeURIComponent(productId)}`, { quantity });
}

export function formatMoney(amount: number, currency = "USD"): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(amount);
}

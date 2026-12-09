/** Server-side cart, demo checkout, orders and admin tools (WS-M). */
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

export async function placeOrder(items: CartLine[], sessionId?: string): Promise<Order> {
  const { data } = await apiClient.post<Order>("/orders", {
    items,
    ...(sessionId ? { session_id: sessionId } : {}),
  });
  return data;
}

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

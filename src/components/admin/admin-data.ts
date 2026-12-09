import { useQuery } from "@tanstack/react-query";

import { getAdminInventory, getAdminOrders, type Order } from "@/lib/api/commerce";
import { getProducts } from "@/lib/api/services";

export const useAdminOrders = () =>
  useQuery({ queryKey: ["admin", "orders"], queryFn: getAdminOrders });

export const useAdminInventory = () =>
  useQuery({ queryKey: ["admin", "inventory"], queryFn: getAdminInventory });

/** Store catalogue (≤100 products), used to enrich admin rows with images and prices. */
export const useStoreCatalogue = () =>
  useQuery({
    queryKey: ["products", "index-admin"],
    queryFn: () => getProducts({ pageSize: 100 }),
    staleTime: 5 * 60_000,
  });

/** Order totals grouped by currency (orders are never summed across currencies). */
export function totalsByCurrency(orders: Order[]): { currency: string; total: number }[] {
  const map = new Map<string, number>();
  for (const o of orders) map.set(o.currency, (map.get(o.currency) ?? 0) + o.total);
  return [...map.entries()].map(([currency, total]) => ({ currency, total }));
}

export interface CustomerSummary {
  email: string;
  orders: number;
  units: number;
  totals: { currency: string; total: number }[];
  lastOrder: string;
}

/** Customers derived from orders (there is no admin users endpoint). */
export function customersFromOrders(orders: Order[]): CustomerSummary[] {
  const byEmail = new Map<string, Order[]>();
  for (const o of orders) {
    const key = o.email ?? "unknown";
    byEmail.set(key, [...(byEmail.get(key) ?? []), o]);
  }
  return [...byEmail.entries()]
    .map(([email, list]) => ({
      email,
      orders: list.length,
      units: list.reduce((n, o) => n + o.items.reduce((m, l) => m + l.quantity, 0), 0),
      totals: totalsByCurrency(list),
      lastOrder:
        list
          .map((o) => o.created_at)
          .sort()
          .at(-1) ?? "",
    }))
    .sort((a, b) => b.lastOrder.localeCompare(a.lastOrder));
}

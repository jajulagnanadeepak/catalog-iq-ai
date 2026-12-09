/**
 * Recently viewed products and recent searches, kept in this browser only
 * (localStorage). Nothing here is sent to the server.
 */
import { useEffect, useState } from "react";
import type { Product } from "@/lib/api/types";

const VIEWED_KEY = "catalogiq_recently_viewed_v1";
const SEARCHES_KEY = "catalogiq_recent_searches_v1";
const EVENT = "catalogiq_recent_sync";
const MAX_VIEWED = 12;
const MAX_SEARCHES = 6;

function read<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    window.dispatchEvent(new Event(EVENT));
  } catch {
    // Storage full or disabled: recent items are a convenience only.
  }
}

export function recordProductView(product: Product) {
  if (product.purchasable === false) return;
  const rest = read<Product[]>(VIEWED_KEY, []).filter((p) => p.id !== product.id);
  write(VIEWED_KEY, [product, ...rest].slice(0, MAX_VIEWED));
}

export function getRecentlyViewed(): Product[] {
  const items = read<unknown>(VIEWED_KEY, []);
  return Array.isArray(items)
    ? (items as Product[]).filter((p) => p && typeof p.id === "string")
    : [];
}

export function useRecentlyViewed(excludeId?: string): Product[] {
  const [items, setItems] = useState<Product[]>([]);
  useEffect(() => {
    const sync = () => setItems(getRecentlyViewed());
    sync();
    window.addEventListener(EVENT, sync);
    return () => window.removeEventListener(EVENT, sync);
  }, []);
  return excludeId ? items.filter((p) => p.id !== excludeId) : items;
}

export function getRecentSearches(): string[] {
  const items = read<unknown>(SEARCHES_KEY, []);
  return Array.isArray(items) ? items.filter((s): s is string => typeof s === "string") : [];
}

export function addRecentSearch(q: string) {
  const clean = q.trim().slice(0, 100);
  if (!clean) return;
  const rest = getRecentSearches().filter((s) => s.toLowerCase() !== clean.toLowerCase());
  write(SEARCHES_KEY, [clean, ...rest].slice(0, MAX_SEARCHES));
}

export function clearRecentSearches() {
  write(SEARCHES_KEY, []);
}

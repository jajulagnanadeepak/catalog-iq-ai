import { useState, useEffect } from "react";
import type { Product } from "@/lib/api/types";

export interface CartItem {
  product: Product;
  quantity: number;
  addedAt: number;
  /** Chosen variant; the server validates it against the product's options. */
  size?: string;
  color?: string;
}

export interface Variant {
  size?: string | undefined;
  color?: string | undefined;
}

/** Identifies one cart line: the same product in two sizes is two lines. */
export function lineKey(item: { product: { id: string } } & Variant): string {
  return [item.product.id, item.size ?? "", item.color ?? ""].join("|");
}

/** The line as the API expects it (ids, quantity and variant only; never prices). */
export function toCartLine(item: CartItem): {
  product_id: string;
  quantity: number;
  size?: string;
  color?: string;
} {
  return {
    product_id: item.product.id,
    quantity: item.quantity,
    ...(item.size ? { size: item.size } : {}),
    ...(item.color ? { color: item.color } : {}),
  };
}

/**
 * The variant to use when the shopper had no choice to make: a product with a
 * single size or colour uses it; otherwise undefined (the UI must ask).
 */
export function defaultVariant(product: Product): Variant {
  return {
    ...((product.sizes ?? []).length === 1 ? { size: product.sizes[0] } : {}),
    ...((product.colors ?? []).length === 1 ? { color: product.colors[0] } : {}),
  };
}

/** True when the product needs a size or colour choice before carting. */
export function needsVariantChoice(product: Product): boolean {
  return (product.sizes ?? []).length > 1 || (product.colors ?? []).length > 1;
}

export interface WishlistItem {
  product: Product;
  addedAt: number;
}

const CART_STORAGE_KEY = "catalogiq_cart_v1";
const WISHLIST_STORAGE_KEY = "catalogiq_wishlist_v1";
const SYNC_EVENT = "catalogiq_store_sync";

function safeGetStorage<T>(key: string, defaultValue: T): T {
  if (typeof window === "undefined") return defaultValue;
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : defaultValue;
  } catch (err) {
    console.error(`Error reading ${key} from localStorage:`, err);
    return defaultValue;
  }
}

function safeSetStorage<T>(key: string, value: T): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
    window.dispatchEvent(new Event(SYNC_EVENT));
  } catch (err) {
    console.error(`Error writing ${key} to localStorage:`, err);
  }
}

// Direct store helpers
export const cartStore = {
  getItems(): CartItem[] {
    return safeGetStorage<CartItem[]>(CART_STORAGE_KEY, []);
  },

  addItem(product: Product, quantity = 1, variant: Variant = defaultVariant(product)): CartItem[] {
    const current = this.getItems();
    const key = lineKey({ product, ...variant });
    const existingIndex = current.findIndex((item) => lineKey(item) === key);

    let updated: CartItem[];
    if (existingIndex >= 0) {
      updated = current.map((item, i) =>
        i === existingIndex ? { ...item, quantity: item.quantity + quantity } : item,
      );
    } else {
      updated = [
        {
          product,
          quantity,
          addedAt: Date.now(),
          ...(variant.size ? { size: variant.size } : {}),
          ...(variant.color ? { color: variant.color } : {}),
        },
        ...current,
      ];
    }

    safeSetStorage(CART_STORAGE_KEY, updated);
    return updated;
  },

  /** `key` is a lineKey(); a bare product id also matches its variant-less line. */
  updateQuantity(key: string, quantity: number): CartItem[] {
    const current = this.getItems();
    const match = (item: CartItem) => lineKey(item) === key || lineKey(item) === `${key}||`;
    const updated =
      quantity <= 0
        ? current.filter((item) => !match(item))
        : current.map((item) => (match(item) ? { ...item, quantity } : item));
    safeSetStorage(CART_STORAGE_KEY, updated);
    return updated;
  },

  removeItem(key: string): CartItem[] {
    return this.updateQuantity(key, 0);
  },

  clear(): void {
    safeSetStorage(CART_STORAGE_KEY, []);
  },

  getTotal(): number {
    return this.getItems().reduce((sum, item) => {
      const price = Number.isFinite(item.product.price) ? item.product.price : 0;
      return sum + price * item.quantity;
    }, 0);
  },

  getCount(): number {
    return this.getItems().reduce((sum, item) => sum + item.quantity, 0);
  },
};

export const wishlistStore = {
  getItems(): WishlistItem[] {
    return safeGetStorage<WishlistItem[]>(WISHLIST_STORAGE_KEY, []);
  },

  isWishlisted(productId: string): boolean {
    return this.getItems().some((item) => item.product.id === productId);
  },

  toggle(product: Product): { isWishlisted: boolean; items: WishlistItem[] } {
    const current = this.getItems();
    const exists = current.some((item) => item.product.id === product.id);

    let updated: WishlistItem[];
    if (exists) {
      updated = current.filter((item) => item.product.id !== product.id);
    } else {
      updated = [{ product, addedAt: Date.now() }, ...current];
    }

    safeSetStorage(WISHLIST_STORAGE_KEY, updated);
    return { isWishlisted: !exists, items: updated };
  },

  removeItem(productId: string): WishlistItem[] {
    const current = this.getItems();
    const updated = current.filter((item) => item.product.id !== productId);
    safeSetStorage(WISHLIST_STORAGE_KEY, updated);
    return updated;
  },
};

// React Hooks for reactivity across components
export function useCart() {
  const [items, setItems] = useState<CartItem[]>(() => cartStore.getItems());

  useEffect(() => {
    const handleSync = () => setItems(cartStore.getItems());
    window.addEventListener(SYNC_EVENT, handleSync);
    window.addEventListener("storage", handleSync);
    return () => {
      window.removeEventListener(SYNC_EVENT, handleSync);
      window.removeEventListener("storage", handleSync);
    };
  }, []);

  const total = items.reduce((sum, item) => {
    const price = Number.isFinite(item.product.price) ? item.product.price : 0;
    return sum + price * item.quantity;
  }, 0);

  const count = items.reduce((sum, item) => sum + item.quantity, 0);

  return {
    items,
    total,
    count,
    addItem: (product: Product, quantity = 1, variant?: Variant) =>
      cartStore.addItem(product, quantity, variant),
    updateQuantity: (key: string, quantity: number) => cartStore.updateQuantity(key, quantity),
    removeItem: (key: string) => cartStore.removeItem(key),
    clear: () => cartStore.clear(),
  };
}

export function useWishlist() {
  const [items, setItems] = useState<WishlistItem[]>(() => wishlistStore.getItems());

  useEffect(() => {
    const handleSync = () => setItems(wishlistStore.getItems());
    window.addEventListener(SYNC_EVENT, handleSync);
    window.addEventListener("storage", handleSync);
    return () => {
      window.removeEventListener(SYNC_EVENT, handleSync);
      window.removeEventListener("storage", handleSync);
    };
  }, []);

  const isWishlisted = (productId: string) => items.some((item) => item.product.id === productId);

  return {
    items,
    count: items.length,
    isWishlisted,
    toggle: (product: Product) => wishlistStore.toggle(product),
    removeItem: (productId: string) => wishlistStore.removeItem(productId),
  };
}

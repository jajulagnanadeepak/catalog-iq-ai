import axios from "axios";
import { apiClient } from "@/lib/api/client";

const SESSION_STORAGE_KEY = "catalogiq.session_id";

export type ShoppingEventType = "view" | "click" | "wishlist" | "cart" | "purchase";

export function getShoppingSessionId(): string {
  let sessionId = window.localStorage.getItem(SESSION_STORAGE_KEY);

  if (!sessionId) {
    sessionId = crypto.randomUUID();
    window.localStorage.setItem(SESSION_STORAGE_KEY, sessionId);
  }

  return sessionId;
}

export async function trackShoppingEvent(
  eventType: ShoppingEventType,
  product: { id: string; category?: string | undefined },
): Promise<void> {
  const payload = {
    session_id: getShoppingSessionId(),
    event_type: eventType,
    category: product.category ?? null,
    product_id: product.id,
  };

  try {
    await apiClient.post("/intent/event", payload);
  } catch (error: unknown) {
    // Tracking is best-effort and must never break the page. Details are
    // logged only in development builds.
    if (import.meta.env.DEV) {
      if (axios.isAxiosError(error)) {
        console.warn("[Shopping tracking] Request failed:", {
          message: error.message,
          status: error.response?.status,
          url: error.config?.url,
        });
      } else {
        console.warn("[Shopping tracking] Unexpected error:", error);
      }
    }
  }
}

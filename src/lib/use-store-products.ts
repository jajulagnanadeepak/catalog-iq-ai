import { useQuery } from "@tanstack/react-query";

import { getProducts } from "@/lib/api/services";
import type { Product } from "@/lib/api/types";

/**
 * The store catalogue indexed by id, used to show real product images next
 * to order lines (orders only store id, name and price).
 */
export function useStoreProductIndex(enabled = true) {
  return useQuery({
    queryKey: ["products", "index"],
    queryFn: () => getProducts({ pageSize: 100 }),
    enabled,
    staleTime: 5 * 60_000,
    select: (page) => new Map<string, Product>(page.items.map((p) => [p.id, p])),
  });
}

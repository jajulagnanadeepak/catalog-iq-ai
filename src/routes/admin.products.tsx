import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Info, Search } from "lucide-react";
import { toast } from "sonner";

import { useAdminInventory, useStoreCatalogue } from "@/components/admin/admin-data";
import { AdminPage } from "@/components/admin/admin-shell";
import { formatPrice, hasRealPrice } from "@/lib/format";
import { ProductImage } from "@/components/catalog/product-card";
import { EmptyState, ErrorState, Notice } from "@/components/common/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { setAdminInventory, type InventoryRow } from "@/lib/api/commerce";
import { getApiErrorMessage } from "@/lib/api/errors";
import type { Product } from "@/lib/api/types";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin/products")({
  head: () => ({ meta: [{ title: "Products & stock — CatalogIQ Admin" }] }),
  component: AdminProducts,
});

type Availability = "all" | "in" | "out" | "tracked";

function StockEditor({ row }: { row: InventoryRow }) {
  const queryClient = useQueryClient();
  const [value, setValue] = useState(row.quantity === null ? "" : String(row.quantity));
  const save = useMutation({
    mutationFn: (quantity: number) => setAdminInventory(row.product_id, quantity),
    onSuccess: () => {
      toast.success(`Stock saved for ${row.name ?? row.product_id}`);
      void queryClient.invalidateQueries({ queryKey: ["admin", "inventory"] });
    },
    onError: (err) => toast.error(getApiErrorMessage(err, "Could not save stock.")),
  });
  const quantity = Number(value);
  const valid = value.trim() !== "" && Number.isInteger(quantity) && quantity >= 0;
  const changed = value !== (row.quantity === null ? "" : String(row.quantity));

  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) save.mutate(quantity);
      }}
    >
      <Input
        aria-label={`Stock for ${row.name ?? row.product_id}`}
        aria-invalid={value.trim() !== "" && !valid ? true : undefined}
        className="h-8 w-20 tabular-nums"
        inputMode="numeric"
        placeholder="—"
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      <Button
        size="sm"
        variant={changed ? "default" : "outline"}
        type="submit"
        disabled={!valid || !changed || save.isPending}
      >
        {save.isPending ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}

function AdminProducts() {
  const inventory = useAdminInventory();
  const catalogue = useStoreCatalogue();
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("all");
  const [availability, setAvailability] = useState<Availability>("all");

  const byId = useMemo(
    () => new Map<string, Product>((catalogue.data?.items ?? []).map((p) => [p.id, p])),
    [catalogue.data],
  );
  const categories = useMemo(
    () => [...new Set((catalogue.data?.items ?? []).map((p) => p.category))].sort(),
    [catalogue.data],
  );

  const rows = (inventory.data ?? []).filter((r) => {
    const p = byId.get(r.product_id);
    const text = `${r.name ?? ""} ${p?.brand ?? ""} ${r.product_id}`.toLowerCase();
    if (q.trim() && !text.includes(q.trim().toLowerCase())) return false;
    if (category !== "all" && p?.category !== category) return false;
    if (availability === "in" && !r.in_stock) return false;
    if (availability === "out" && r.in_stock) return false;
    if (availability === "tracked" && r.quantity === null) return false;
    return true;
  });

  return (
    <AdminPage
      title="Products & stock"
      crumbs={[{ label: "Products" }]}
      description="Store products and their tracked stock. Checkout decrements tracked stock."
    >
      <Notice icon={Info} className="mb-6">
        Products are managed in the catalogue data, not here: the API supports updating stock but
        not creating or editing products. A blank stock value means stock isn&apos;t tracked.
      </Notice>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative min-w-56 flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            aria-label="Search products"
            placeholder="Search name, brand or ID"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="pl-9"
          />
        </div>
        <Select value={category} onValueChange={setCategory}>
          <SelectTrigger className="w-44" aria-label="Category filter">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All categories</SelectItem>
            {categories.map((c) => (
              <SelectItem key={c} value={c}>
                {c}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={availability} onValueChange={(v) => setAvailability(v as Availability)}>
          <SelectTrigger className="w-40" aria-label="Availability filter">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Any availability</SelectItem>
            <SelectItem value="in">In stock</SelectItem>
            <SelectItem value="out">Out of stock</SelectItem>
            <SelectItem value="tracked">Stock tracked</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {inventory.isPending ? (
        <div className="space-y-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      ) : inventory.isError ? (
        <ErrorState
          title="Inventory could not be loaded"
          message={getApiErrorMessage(inventory.error, "Please try again.")}
          onRetry={() => void inventory.refetch()}
        />
      ) : rows.length === 0 ? (
        <EmptyState title="No products match" description="Try a different search or filter." />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-card">
          <table className="w-full min-w-[720px] text-sm">
            <caption className="sr-only">Store products and stock</caption>
            <thead className="border-b border-border bg-secondary/50 text-left">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">
                  Product
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Category
                </th>
                <th scope="col" className="px-4 py-3 text-right font-medium">
                  Price
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Status
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Stock
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((r) => {
                const p = byId.get(r.product_id);
                return (
                  <tr key={r.product_id} className="hover:bg-secondary/30">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="h-12 w-10 shrink-0 overflow-hidden rounded bg-secondary">
                          <ProductImage
                            product={{ name: r.name ?? r.product_id, image: p?.image ?? "" }}
                          />
                        </div>
                        <div className="min-w-0">
                          <Link
                            to="/product/$productId"
                            params={{ productId: r.product_id }}
                            className="block truncate hover:underline underline-offset-4"
                          >
                            {r.name ?? r.product_id}
                          </Link>
                          <p className="truncate text-xs text-muted-foreground">
                            {p?.brand ? `${p.brand} · ` : ""}
                            <span className="font-mono">{r.product_id}</span>
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{p?.category ?? "—"}</td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {p && hasRealPrice(p) ? formatPrice(p.price, p.currency) : "—"}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={cn(
                          "inline-flex items-center gap-1.5 text-xs",
                          r.in_stock ? "text-success" : "text-destructive",
                        )}
                      >
                        <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
                        {r.in_stock ? "In stock" : "Out of stock"}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <StockEditor row={r} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {inventory.data && (
        <p className="mt-3 text-xs text-muted-foreground">
          Showing {rows.length} of {inventory.data.length} products
        </p>
      )}
    </AdminPage>
  );
}

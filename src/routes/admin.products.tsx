import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Archive, ArchiveRestore, Info, Pencil, Plus, Search } from "lucide-react";
import { toast } from "sonner";

import { ProductEditor } from "@/components/admin/product-editor";
import { archiveProduct, getAdminProducts, type AdminProduct } from "@/lib/api/admin";
import { AdminPage } from "@/components/admin/admin-shell";
import { formatPrice } from "@/lib/format";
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
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin/products")({
  head: () => ({ meta: [{ title: "Products & stock — CatalogIQ Admin" }] }),
  component: AdminProducts,
});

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
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("all");
  const [status, setStatus] = useState<"active" | "archived" | "all">("active");
  const [editing, setEditing] = useState<AdminProduct | "new" | null>(null);
  const products = useQuery({
    queryKey: ["admin", "products", status],
    queryFn: () => getAdminProducts(undefined, status),
  });
  const categories = useMemo(
    () => [...new Set((products.data ?? []).map((p) => p.category))].sort(),
    [products.data],
  );
  const archive = useMutation({
    mutationFn: ({ id, archived }: { id: string; archived: boolean }) =>
      archiveProduct(id, archived),
    onSuccess: (p) => {
      toast.success(
        p.archived ? `${p.name} archived and hidden from the store.` : `${p.name} restored.`,
      );
      void qc.invalidateQueries({ queryKey: ["admin", "products"] });
    },
    onError: (err) => toast.error(getApiErrorMessage(err, "The product could not be updated.")),
  });

  const rows = (products.data ?? []).filter((p) => {
    const text = `${p.name} ${p.brand} ${p.id} ${p.sku ?? ""}`.toLowerCase();
    if (q.trim() && !text.includes(q.trim().toLowerCase())) return false;
    if (category !== "all" && p.category !== category) return false;
    return true;
  });

  return (
    <AdminPage
      title="Products & stock"
      crumbs={[{ label: "Products" }]}
      description="Create, edit and archive store products, upload images and set tracked stock."
      actions={
        <Button onClick={() => setEditing("new")}>
          <Plus className="size-4" /> New product
        </Button>
      }
    >
      <Notice icon={Info} className="mb-6">
        Archiving hides a product from the store and stops new orders; past orders keep their lines.
        A blank stock value means stock isn&apos;t tracked.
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
            placeholder="Search name, brand, ID or SKU"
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
        <Select value={status} onValueChange={(v) => setStatus(v as typeof status)}>
          <SelectTrigger className="w-40" aria-label="Status filter">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="active">Active</SelectItem>
            <SelectItem value="archived">Archived</SelectItem>
            <SelectItem value="all">All products</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {products.isPending ? (
        <div className="space-y-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      ) : products.isError ? (
        <ErrorState
          title="Products could not be loaded"
          message={getApiErrorMessage(products.error, "Please try again.")}
          onRetry={() => void products.refetch()}
        />
      ) : rows.length === 0 ? (
        <EmptyState title="No products match" description="Try a different search or filter." />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border bg-card">
          <table className="w-full min-w-[820px] text-sm">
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
                <th scope="col" className="px-4 py-3">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((p) => (
                <tr key={p.id} className={cn("hover:bg-secondary/30", p.archived && "opacity-70")}>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <div className="h-12 w-10 shrink-0 overflow-hidden rounded bg-secondary">
                        <ProductImage product={{ name: p.name, image: p.image ?? "" }} />
                      </div>
                      <div className="min-w-0">
                        <Link
                          to="/product/$productId"
                          params={{ productId: p.id }}
                          className="block truncate underline-offset-4 hover:underline"
                        >
                          {p.name}
                        </Link>
                        <p className="truncate text-xs text-muted-foreground">
                          {p.brand} · <span className="font-mono">{p.id}</span>
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">{p.category}</td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {formatPrice(p.price, p.currency)}
                    {p.original_price ? (
                      <span className="block text-xs text-muted-foreground line-through">
                        {formatPrice(p.original_price, p.currency)}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1.5 text-xs",
                        p.archived
                          ? "text-muted-foreground"
                          : p.in_stock !== false
                            ? "text-success"
                            : "text-destructive",
                      )}
                    >
                      <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
                      {p.archived ? "Archived" : p.in_stock !== false ? "In stock" : "Out of stock"}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    {!p.archived && (
                      <StockEditor
                        row={{
                          product_id: p.id,
                          name: p.name,
                          in_stock: p.in_stock !== false,
                          quantity: p.stock ?? null,
                        }}
                      />
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex justify-end gap-1">
                      <Button size="sm" variant="ghost" onClick={() => setEditing(p)}>
                        <Pencil className="size-3.5" /> Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={archive.isPending}
                        onClick={() => archive.mutate({ id: p.id, archived: !p.archived })}
                      >
                        {p.archived ? (
                          <ArchiveRestore className="size-3.5" />
                        ) : (
                          <Archive className="size-3.5" />
                        )}
                        {p.archived ? "Restore" : "Archive"}
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {products.data && (
        <p className="mt-3 text-xs text-muted-foreground">
          Showing {rows.length} of {products.data.length} products
        </p>
      )}
      <ProductEditor
        open={editing !== null}
        product={editing === "new" ? null : editing}
        onClose={() => setEditing(null)}
      />
    </AdminPage>
  );
}

import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/layout/app-shell";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PanelSkeleton } from "@/components/catalog/skeletons";
import { useAuth } from "@/components/auth-context";
import {
  formatMoney,
  getAdminInventory,
  getAdminOrders,
  setAdminInventory,
  type InventoryRow,
} from "@/lib/api/commerce";
import { getApiErrorMessage } from "@/lib/api/errors";

export const Route = createFileRoute("/admin")({
  head: () => ({ meta: [{ title: "Admin — CatalogIQ AI" }] }),
  component: AdminPage,
});

function AdminPage() {
  const { user, isLoading } = useAuth();
  const isAdmin = user?.role === "admin";

  return (
    <AppShell title="Admin" description="Store inventory and all demo orders">
      {isLoading ? (
        <PanelSkeleton />
      ) : !isAdmin ? (
        <Card className="p-12 text-center">
          <p className="font-medium">Admin access required</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Admin rights are granted by an operator from the command line.
          </p>
        </Card>
      ) : (
        <div className="grid gap-6 xl:grid-cols-2">
          <InventoryPanel />
          <OrdersPanel />
        </div>
      )}
    </AppShell>
  );
}

function InventoryPanel() {
  const inventory = useQuery({ queryKey: ["admin", "inventory"], queryFn: getAdminInventory });
  return (
    <Card className="gap-4 p-5 shadow-card">
      <h2 className="text-base font-semibold">Inventory</h2>
      <p className="text-xs text-muted-foreground">
        Blank = not tracked (unlimited while in stock). Checkout decrements tracked stock.
      </p>
      {inventory.isPending ? (
        <PanelSkeleton />
      ) : inventory.isError ? (
        <p className="text-sm text-destructive">
          {getApiErrorMessage(inventory.error, "Inventory could not be loaded.")}
        </p>
      ) : (
        <ul className="divide-y divide-border/60">
          {inventory.data.map((row) => (
            <InventoryItem key={row.product_id} row={row} />
          ))}
        </ul>
      )}
    </Card>
  );
}

function InventoryItem({ row }: { row: InventoryRow }) {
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

  return (
    <li className="flex items-center justify-between gap-3 py-2 text-sm">
      <span className="min-w-0 truncate">
        {row.name ?? row.product_id}
        {!row.in_stock && (
          <span className="ml-2 text-xs text-muted-foreground">(out of stock)</span>
        )}
      </span>
      <div className="flex items-center gap-2">
        <Input
          aria-label={`Stock for ${row.name ?? row.product_id}`}
          className="h-8 w-20"
          inputMode="numeric"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <Button
          size="sm"
          variant="outline"
          disabled={!valid || save.isPending}
          onClick={() => save.mutate(quantity)}
        >
          Save
        </Button>
      </div>
    </li>
  );
}

function OrdersPanel() {
  const orders = useQuery({ queryKey: ["admin", "orders"], queryFn: getAdminOrders });
  return (
    <Card className="gap-4 p-5 shadow-card">
      <h2 className="text-base font-semibold">All orders</h2>
      {orders.isPending ? (
        <PanelSkeleton />
      ) : orders.isError ? (
        <p className="text-sm text-destructive">
          {getApiErrorMessage(orders.error, "Orders could not be loaded.")}
        </p>
      ) : orders.data.length === 0 ? (
        <p className="text-sm text-muted-foreground">No orders yet.</p>
      ) : (
        <ul className="divide-y divide-border/60 text-sm">
          {orders.data.map((o) => (
            <li key={o.id} className="flex justify-between gap-3 py-2">
              <span className="truncate">
                {o.email ?? "unknown"} · {o.items.reduce((n, l) => n + l.quantity, 0)} items
              </span>
              <span>{formatMoney(o.total, o.currency)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

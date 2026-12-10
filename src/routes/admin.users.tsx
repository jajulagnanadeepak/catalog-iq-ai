import { createFileRoute } from "@tanstack/react-router";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { Search, ShieldCheck, Users } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { AdminPage } from "@/components/admin/admin-shell";
import { useAuth } from "@/components/auth-context";
import { EmptyState, ErrorState } from "@/components/common/states";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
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
import { getAdminUsers, updateAdminUser, type AdminUser } from "@/lib/api/admin";
import { getApiErrorMessage } from "@/lib/api/errors";
import { formatOrderDate } from "@/lib/format";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/admin/users")({
  head: () => ({ meta: [{ title: "Users — CatalogIQ Admin" }] }),
  component: AdminUsers,
});

function ConfirmAction({
  label,
  title,
  description,
  destructive,
  onConfirm,
}: {
  label: string;
  title: string;
  description: string;
  destructive?: boolean;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          size="sm"
          variant="ghost"
          className={cn(destructive && "text-destructive hover:text-destructive")}
        >
          {label}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>{label}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function AdminUsers() {
  const { user: me } = useAuth();
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [role, setRole] = useState("all");
  const [status, setStatus] = useState("all");
  const [page, setPage] = useState(1);
  const users = useQuery({
    queryKey: ["admin", "users", q, role, status, page],
    queryFn: () => getAdminUsers({ ...(q.trim() ? { q: q.trim() } : {}), role, status, page }),
    placeholderData: keepPreviousData,
  });

  async function change(
    u: AdminUser,
    body: { role?: "customer" | "admin"; is_active?: boolean },
    done: string,
  ) {
    try {
      await updateAdminUser(u.id, body);
      await qc.invalidateQueries({ queryKey: ["admin", "users"] });
      toast.success(done);
    } catch (err) {
      toast.error(getApiErrorMessage(err, "The user could not be updated."));
    }
  }

  const pages = users.data ? Math.max(1, Math.ceil(users.data.total / users.data.page_size)) : 1;

  return (
    <AdminPage
      title="Users"
      crumbs={[{ label: "Users" }]}
      description="Registered accounts. Role and status changes sign the user out everywhere."
    >
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="relative min-w-56 flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            aria-label="Search users"
            placeholder="Search email or name"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            className="pl-9"
          />
        </div>
        <Select value={role} onValueChange={(v) => (setRole(v), setPage(1))}>
          <SelectTrigger className="w-36" aria-label="Role filter">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All roles</SelectItem>
            <SelectItem value="customer">Customers</SelectItem>
            <SelectItem value="admin">Admins</SelectItem>
          </SelectContent>
        </Select>
        <Select value={status} onValueChange={(v) => (setStatus(v), setPage(1))}>
          <SelectTrigger className="w-36" aria-label="Status filter">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Any status</SelectItem>
            <SelectItem value="active">Active</SelectItem>
            <SelectItem value="suspended">Suspended</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {users.isPending ? (
        <Skeleton className="h-64 w-full" />
      ) : users.isError ? (
        <ErrorState
          title="Users could not be loaded"
          message={getApiErrorMessage(users.error, "Please try again.")}
          onRetry={() => void users.refetch()}
        />
      ) : users.data.items.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No users match"
          description="Try a different search or filter."
        />
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg border border-border bg-card">
            <table className="w-full min-w-[760px] text-sm">
              <caption className="sr-only">Registered users</caption>
              <thead className="border-b border-border bg-secondary/50 text-left">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">
                    User
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Role
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Status
                  </th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">
                    Orders
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Joined
                  </th>
                  <th scope="col" className="px-4 py-3">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {users.data.items.map((u) => {
                  const self = u.id === me?.id;
                  return (
                    <tr key={u.id}>
                      <td className="px-4 py-3">
                        <p className="font-medium">{u.full_name || "—"}</p>
                        <p className="text-xs text-muted-foreground">{u.email}</p>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 text-xs",
                            u.role === "admin"
                              ? "font-semibold text-primary"
                              : "text-muted-foreground",
                          )}
                        >
                          {u.role === "admin" && <ShieldCheck className="size-3.5" />}
                          {u.role === "admin" ? "Admin" : "Customer"}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={cn(
                            "rounded-full px-2.5 py-0.5 text-xs font-medium",
                            u.is_active
                              ? "bg-success/10 text-success"
                              : "bg-destructive/10 text-destructive",
                          )}
                        >
                          {u.is_active ? "Active" : "Suspended"}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">{u.orders}</td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {u.created_at ? formatOrderDate(u.created_at) : "—"}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {self ? (
                          <span className="text-xs text-muted-foreground">You</span>
                        ) : (
                          <div className="flex justify-end gap-1">
                            <ConfirmAction
                              label={u.role === "admin" ? "Make customer" : "Make admin"}
                              title={
                                u.role === "admin"
                                  ? `Remove admin access from ${u.email}?`
                                  : `Give ${u.email} admin access?`
                              }
                              description={
                                u.role === "admin"
                                  ? "They lose access to the admin area immediately."
                                  : "Admins can manage products, orders, refunds, coupons and users."
                              }
                              onConfirm={() =>
                                void change(
                                  u,
                                  { role: u.role === "admin" ? "customer" : "admin" },
                                  "Role updated.",
                                )
                              }
                            />
                            <ConfirmAction
                              label={u.is_active ? "Suspend" : "Reactivate"}
                              destructive={u.is_active}
                              title={u.is_active ? `Suspend ${u.email}?` : `Reactivate ${u.email}?`}
                              description={
                                u.is_active
                                  ? "They are signed out everywhere and can't log in until reactivated. Their orders are kept."
                                  : "They can log in again."
                              }
                              onConfirm={() =>
                                void change(
                                  u,
                                  { is_active: !u.is_active },
                                  u.is_active ? "User suspended." : "User reactivated.",
                                )
                              }
                            />
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
            <span>
              {users.data.total} user{users.data.total === 1 ? "" : "s"}
            </span>
            {pages > 1 && (
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  Previous
                </Button>
                <span>
                  Page {page} of {pages}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page >= pages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            )}
          </div>
        </>
      )}
    </AdminPage>
  );
}

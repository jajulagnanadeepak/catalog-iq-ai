import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import { LogIn, ShieldAlert } from "lucide-react";

import { AdminFrame } from "@/components/admin/admin-shell";
import { useAuth } from "@/components/auth-context";
import { EmptyState } from "@/components/common/states";
import { StoreLayout } from "@/components/layout/app-shell";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

export const Route = createFileRoute("/admin")({
  head: () => ({ meta: [{ title: "Admin — CatalogIQ AI" }] }),
  component: AdminLayout,
});

/**
 * Gate for every /admin page. This only hides the UI: the backend enforces the
 * admin role on every /admin API call (require_admin), so nothing here grants access.
 */
function AdminLayout() {
  const { user, isLoading, isAuthenticated } = useAuth();

  if (isLoading) {
    return (
      <div className="mx-auto max-w-5xl space-y-4 p-10" role="status" aria-label="Checking access">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  if (!isAuthenticated || user?.role !== "admin") {
    return (
      <StoreLayout>
        <div className="container-page py-20">
          {!isAuthenticated ? (
            <EmptyState
              icon={LogIn}
              title="Sign in required"
              description="Log in with an administrator account to open the admin area."
              action={
                <Button asChild>
                  <Link to="/login">Log in</Link>
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={ShieldAlert}
              title="Admin access required"
              description="Your account doesn't have the admin role. Admin rights are granted by an operator from the command line."
              action={
                <Button asChild variant="outline">
                  <Link to="/">Back to the store</Link>
                </Button>
              }
            />
          )}
        </div>
      </StoreLayout>
    );
  }

  return (
    <AdminFrame>
      <Outlet />
    </AdminFrame>
  );
}

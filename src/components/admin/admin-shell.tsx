import { useState, type ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowUpRight,
  Boxes,
  LayoutDashboard,
  LogOut,
  Menu,
  ReceiptText,
  ScrollText,
  TicketPercent,
  UserCog,
  Users,
} from "lucide-react";
import { toast } from "sonner";

import { useAuth, getUserInitials } from "@/components/auth-context";
import { Breadcrumbs, type Crumb } from "@/components/layout/app-shell";
import { Logo, ThemeToggle } from "@/components/layout/brand";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

const ADMIN_NAV = [
  { to: "/admin", label: "Dashboard", icon: LayoutDashboard, exact: true },
  { to: "/admin/products", label: "Products & stock", icon: Boxes, exact: false },
  { to: "/admin/orders", label: "Orders", icon: ReceiptText, exact: false },
  { to: "/admin/customers", label: "Customers", icon: Users, exact: false },
  { to: "/admin/users", label: "Users", icon: UserCog, exact: false },
  { to: "/admin/coupons", label: "Coupons", icon: TicketPercent, exact: false },
  { to: "/admin/audit", label: "Audit log", icon: ScrollText, exact: false },
] as const;

function AdminNav({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav aria-label="Admin" className="flex flex-1 flex-col gap-1 p-3">
      {ADMIN_NAV.map(({ to, label, icon: Icon, exact }) => (
        <Link
          key={to}
          to={to}
          onClick={onNavigate}
          activeOptions={{ exact }}
          className="flex items-center gap-3 rounded-md px-3 py-2 text-sm text-sidebar-foreground/75 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring data-[status=active]:bg-sidebar-accent data-[status=active]:font-medium data-[status=active]:text-sidebar-foreground"
        >
          <Icon className="size-4" aria-hidden="true" />
          {label}
        </Link>
      ))}
      <div className="mt-auto border-t border-sidebar-border pt-3">
        <Link
          to="/"
          onClick={onNavigate}
          className="flex items-center gap-3 rounded-md px-3 py-2 text-sm text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-foreground"
        >
          <ArrowUpRight className="size-4" aria-hidden="true" /> View storefront
        </Link>
      </div>
    </nav>
  );
}

function SidebarBrand() {
  return (
    <div className="flex h-16 items-center gap-2 border-b border-sidebar-border px-5">
      <Logo />
      <span className="rounded-sm bg-primary px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-primary-foreground">
        Admin
      </span>
    </div>
  );
}

function AdminUserMenu() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="rounded-full"
          aria-label="Admin account menu"
        >
          <Avatar className="size-8">
            <AvatarFallback className="bg-primary text-[11px] font-semibold text-primary-foreground">
              {getUserInitials(user)}
            </AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="font-normal">
          <p className="truncate text-sm font-medium">{user?.full_name || "Administrator"}</p>
          <p className="truncate text-xs text-muted-foreground">{user?.email}</p>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link to="/profile">Your profile</Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/">Storefront</Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="text-destructive focus:text-destructive"
          onClick={() => {
            logout();
            toast.success("Signed out successfully");
            void navigate({ to: "/login" });
          }}
        >
          <LogOut className="size-4" /> Log out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Admin frame: fixed sidebar on desktop, drawer on mobile, top bar with breadcrumbs. */
export function AdminFrame({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex min-h-screen bg-background">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-sidebar-border bg-sidebar lg:flex">
        <SidebarBrand />
        <AdminNav />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-border bg-background/90 px-4 backdrop-blur sm:px-6">
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="lg:hidden"
                aria-label="Open admin menu"
              >
                <Menu className="size-5" />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="flex w-64 flex-col gap-0 bg-sidebar p-0">
              <SheetTitle className="sr-only">Admin navigation</SheetTitle>
              <SidebarBrand />
              <AdminNav onNavigate={() => setOpen(false)} />
            </SheetContent>
          </Sheet>
          <span className="text-sm font-medium lg:hidden">Admin</span>
          <div className="ml-auto flex items-center gap-1">
            <ThemeToggle />
            <AdminUserMenu />
          </div>
        </header>
        <main id="main" className="flex-1 px-4 py-8 sm:px-6 lg:px-10">
          {children}
        </main>
      </div>
    </div>
  );
}

export function AdminPage({
  title,
  description,
  crumbs,
  actions,
  children,
}: {
  title: string;
  description?: ReactNode | undefined;
  crumbs?: Crumb[] | undefined;
  actions?: ReactNode | undefined;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto max-w-7xl animate-rise">
      <Breadcrumbs items={[{ label: "Admin", to: "/admin" }, ...(crumbs ?? [])]} className="mb-4" />
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl">{title}</h1>
          {description && <p className="mt-1.5 text-sm text-muted-foreground">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      {children}
    </div>
  );
}

export function StatCard({
  label,
  value,
  hint,
  unavailable = false,
  className,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode | undefined;
  unavailable?: boolean | undefined;
  className?: string | undefined;
}) {
  return (
    <div className={cn("rounded-lg border border-border bg-card p-5", className)}>
      <p className="eyebrow">{label}</p>
      <p
        className={cn(
          "mt-3 tabular-nums",
          unavailable ? "text-sm text-muted-foreground" : "font-display text-3xl",
        )}
      >
        {value}
      </p>
      {hint && <p className="mt-1.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

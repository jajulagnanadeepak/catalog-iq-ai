import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  Heart,
  LayoutGrid,
  LogIn,
  LogOut,
  Menu,
  Package,
  Search,
  ShieldCheck,
  Sparkles,
  User,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";

import { CartSheet } from "@/components/cart/cart-sheet";
import { Logo, ThemeToggle } from "@/components/layout/brand";
import { AI_TOOLS, MAIN_NAV } from "@/components/layout/nav-config";
import { SearchAutocomplete } from "@/components/catalog/search-autocomplete";
import { useAuth, getUserInitials } from "@/components/auth-context";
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
import { useWishlist } from "@/lib/store/cart-wishlist";
import { cn } from "@/lib/utils";

const navLink =
  "relative py-1 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:text-foreground focus-visible:underline underline-offset-8 data-[status=active]:text-foreground";

function HeaderSearch({ className, onDone }: { className?: string; onDone?: () => void }) {
  return (
    <SearchAutocomplete
      className={className}
      inputId={onDone ? "mobile-site-search" : "site-search"}
      {...(onDone ? { onDone } : {})}
    />
  );
}

function WishlistLink({ className }: { className?: string }) {
  const { count } = useWishlist();
  return (
    <Button asChild variant="ghost" size="icon" className={cn("relative", className)}>
      <Link to="/wishlist" aria-label={`Wishlist with ${count} items`}>
        <Heart className="size-[18px]" />
        {count > 0 && (
          <span className="absolute right-0.5 top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-brand px-1 text-[10px] font-semibold leading-none text-brand-foreground">
            {count > 99 ? "99+" : count}
          </span>
        )}
      </Link>
    </Button>
  );
}

function AccountMenu() {
  const { user, isAuthenticated, logout } = useAuth();
  const navigate = useNavigate();

  if (!isAuthenticated) {
    return (
      <Button
        asChild
        variant="ghost"
        size="sm"
        className="hidden h-9 gap-1.5 px-2.5 sm:inline-flex"
      >
        <Link to="/login">
          <LogIn className="size-4" />
          Log in
        </Link>
      </Button>
    );
  }

  const handleLogout = () => {
    logout();
    toast.success("Signed out successfully");
    void navigate({ to: "/login" });
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="rounded-full" aria-label="Account menu">
          <Avatar className="size-8">
            <AvatarFallback className="bg-primary text-[11px] font-semibold text-primary-foreground">
              {getUserInitials(user)}
            </AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="font-normal">
          <p className="truncate text-sm font-medium">{user?.full_name || "Your account"}</p>
          <p className="truncate text-xs text-muted-foreground">{user?.email}</p>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link to="/dashboard">
            <LayoutGrid className="size-4" /> Account overview
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/orders">
            <Package className="size-4" /> Orders
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/wishlist">
            <Heart className="size-4" /> Wishlist
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/profile">
            <User className="size-4" /> Profile &amp; settings
          </Link>
        </DropdownMenuItem>
        {user?.role === "admin" && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link to="/admin">
                <ShieldCheck className="size-4" /> Admin
              </Link>
            </DropdownMenuItem>
          </>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={handleLogout}
          className="text-destructive focus:text-destructive"
        >
          <LogOut className="size-4" /> Log out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function MobileMenu() {
  const [open, setOpen] = useState(false);
  const { user, isAuthenticated } = useAuth();
  const close = () => setOpen(false);
  const item =
    "flex items-center gap-3 rounded-md px-3 py-2.5 text-sm text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open menu">
          <Menu className="size-5" />
        </Button>
      </SheetTrigger>
      <SheetContent
        side="left"
        className="flex w-[86vw] max-w-sm flex-col gap-0 overflow-y-auto p-0"
      >
        <SheetTitle className="sr-only">Menu</SheetTitle>
        <div className="border-b border-border p-5">
          <Logo />
          <HeaderSearch className="mt-4" onDone={close} />
        </div>
        <nav aria-label="Mobile" className="flex-1 space-y-6 p-3">
          <div>
            <p className="eyebrow px-3 pb-2 pt-2">Shop</p>
            {MAIN_NAV.filter((n) => n.to === "/shop").map((n) => (
              <Link
                key={n.label}
                to="/shop"
                search={n.search ?? {}}
                onClick={close}
                className={item}
              >
                {n.label}
              </Link>
            ))}
          </div>
          <div>
            <p className="eyebrow px-3 pb-2">AI Studio</p>
            <Link to="/ai" onClick={close} className={item}>
              <Sparkles className="size-4 text-primary" aria-hidden="true" /> All AI tools
            </Link>
            {AI_TOOLS.map(({ to, label, icon: Icon }) => (
              <Link key={to} to={to} onClick={close} className={item}>
                <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
                {label}
              </Link>
            ))}
          </div>
          <div>
            <p className="eyebrow px-3 pb-2">Account</p>
            {isAuthenticated ? (
              <>
                <Link to="/dashboard" onClick={close} className={item}>
                  <UserRound className="size-4 text-muted-foreground" /> Account overview
                </Link>
                <Link to="/orders" onClick={close} className={item}>
                  <Package className="size-4 text-muted-foreground" /> Orders
                </Link>
                <Link to="/wishlist" onClick={close} className={item}>
                  <Heart className="size-4 text-muted-foreground" /> Wishlist
                </Link>
                <Link to="/profile" onClick={close} className={item}>
                  <User className="size-4 text-muted-foreground" /> Profile &amp; settings
                </Link>
                {user?.role === "admin" && (
                  <Link to="/admin" onClick={close} className={item}>
                    <ShieldCheck className="size-4 text-muted-foreground" /> Admin
                  </Link>
                )}
              </>
            ) : (
              <>
                <Link to="/login" onClick={close} className={item}>
                  <LogIn className="size-4 text-muted-foreground" /> Log in
                </Link>
                <Link to="/signup" onClick={close} className={item}>
                  <User className="size-4 text-muted-foreground" /> Create account
                </Link>
              </>
            )}
          </div>
        </nav>
        <div className="flex items-center justify-between border-t border-border p-4 text-xs text-muted-foreground">
          <span>Appearance</span>
          <ThemeToggle />
        </div>
      </SheetContent>
    </Sheet>
  );
}

export function AnnouncementBar() {
  return (
    <div className="bg-deep text-white">
      <p className="container-page py-2 text-center text-[11px] font-medium tracking-wide sm:text-xs">
        Demo storefront — checkout places a real order record, but no payment is ever taken.
      </p>
    </div>
  );
}

export function SiteHeader() {
  return (
    <>
      <AnnouncementBar />
      <header className="sticky top-0 z-40 border-b border-border bg-background/90 backdrop-blur-md supports-[backdrop-filter]:bg-background/80">
        <div className="container-page flex h-[72px] items-center gap-3 lg:gap-8">
          <MobileMenu />
          <Logo />
          <HeaderSearch className="ml-auto hidden w-full max-w-xl md:block lg:ml-6" />
          <div className="ml-auto flex items-center gap-0.5 md:ml-0">
            <Button asChild variant="ghost" size="icon" className="md:hidden">
              <Link to="/search" aria-label="Search">
                <Search className="size-[18px]" />
              </Link>
            </Button>
            <ThemeToggle className="hidden sm:inline-flex" />
            <WishlistLink />
            <CartSheet />
            <AccountMenu />
          </div>
        </div>
        <nav aria-label="Main" className="hidden border-t border-border/70 bg-card lg:block">
          <div className="container-page flex h-11 items-center gap-6">
            {MAIN_NAV.map((n) =>
              n.to === "/ai" ? (
                <Link
                  key={n.label}
                  to="/ai"
                  className={cn(navLink, "inline-flex items-center gap-1.5")}
                >
                  <Sparkles className="size-3.5 text-primary" aria-hidden="true" />
                  {n.label}
                </Link>
              ) : (
                <Link
                  key={n.label}
                  to="/shop"
                  search={n.search ?? {}}
                  activeOptions={{ includeSearch: true, exact: true }}
                  className={cn(
                    navLink,
                    n.label === "Deals" && "font-semibold text-destructive hover:text-destructive",
                  )}
                >
                  {n.label}
                </Link>
              ),
            )}
          </div>
        </nav>
      </header>
    </>
  );
}

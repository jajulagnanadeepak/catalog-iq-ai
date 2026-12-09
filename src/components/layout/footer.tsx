import { Link } from "@tanstack/react-router";

import { Logo } from "@/components/layout/brand";
import { AI_TOOLS, SHOP_CATEGORIES } from "@/components/layout/nav-config";

const linkCls =
  "text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:underline";

export function Footer() {
  return (
    <footer className="mt-24 border-t border-border bg-secondary/50">
      <div className="container-page grid grid-cols-1 gap-10 py-14 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div className="max-w-xs">
          <Logo />
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
            A considered menswear and accessories edit, with AI search, styling and budget planning
            built in.
          </p>
          <p className="mt-4 text-xs text-muted-foreground">
            Demo store: prices are in USD and checkout never takes payment.
          </p>
        </div>

        <nav aria-label="Shop">
          <p className="eyebrow mb-4">Shop</p>
          <ul className="space-y-2.5">
            <li>
              <Link to="/shop" className={linkCls}>
                Shop all
              </Link>
            </li>
            {SHOP_CATEGORIES.map((c) => (
              <li key={c}>
                <Link to="/shop" search={{ category: c }} className={linkCls}>
                  {c}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <nav aria-label="AI studio">
          <p className="eyebrow mb-4">AI studio</p>
          <ul className="space-y-2.5">
            <li>
              <Link to="/search" className={linkCls}>
                Semantic search
              </Link>
            </li>
            {AI_TOOLS.map(({ to, label }) => (
              <li key={to}>
                <Link to={to} className={linkCls}>
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <nav aria-label="Account">
          <p className="eyebrow mb-4">Account</p>
          <ul className="space-y-2.5">
            <li>
              <Link to="/dashboard" className={linkCls}>
                Account overview
              </Link>
            </li>
            <li>
              <Link to="/orders" className={linkCls}>
                Orders
              </Link>
            </li>
            <li>
              <Link to="/wishlist" className={linkCls}>
                Wishlist
              </Link>
            </li>
            <li>
              <Link to="/cart" className={linkCls}>
                Shopping bag
              </Link>
            </li>
            <li>
              <Link to="/profile" className={linkCls}>
                Profile &amp; settings
              </Link>
            </li>
          </ul>
        </nav>
      </div>
      <div className="border-t border-border">
        <p className="container-page py-5 text-xs text-muted-foreground">
          © {new Date().getFullYear()} CatalogIQ AI. Product imagery from the store catalogue.
        </p>
      </div>
    </footer>
  );
}

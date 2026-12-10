import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { onApi, requests } from "../api";
import { renderRoute } from "../render";
import { cartStore } from "@/lib/store/cart-wishlist";
import type { Product } from "@/lib/api/types";

const customer = { id: "u1", email: "ada@example.com", is_active: true, role: "customer" };
const coat = {
  id: "p-001",
  name: "Wool Coat",
  price: 289,
  category: "Outerwear",
  inStock: true,
} as unknown as Product;

const order = {
  id: "665f00000000000000000001",
  items: [
    {
      product_id: "p-001",
      name: "Wool Coat",
      unit_price: 289,
      currency: "USD",
      quantity: 1,
      line_total: 289,
    },
  ],
  total: 289,
  currency: "USD",
  status: "placed",
  demo: true,
  payment_status: "not_charged_demo",
  created_at: "2026-12-09T10:00:00Z",
};

const totals = {
  currency: "USD",
  subtotal: 289,
  discount: 0,
  shipping: 0,
  tax: 0,
  total: 289,
  total_minor: 28900,
  coupon_code: null,
  tax_rate: 0,
  tax_configured: false,
  delivery: { method: "standard", label: "Standard delivery", fee: 0 },
};
const quote = {
  ...totals,
  delivery_options: [
    { method: "standard", label: "Standard delivery", fee: 0 },
    { method: "express", label: "Express delivery", fee: 15 },
  ],
};
const ADDRESS = {
  id: "a1",
  full_name: "Asha Rao",
  phone: "+91 98765 43210",
  line1: "12 MG Road",
  city: "Bengaluru",
  state: "Karnataka",
  postal_code: "560001",
  country: "IN",
  is_default: true,
};

function paymentsConfig(razorpay: boolean, demo = true) {
  onApi("GET /payments/config", {
    data: {
      razorpay: razorpay
        ? { enabled: true, mode: "test", key_id: "rzp_test_1", reason: null }
        : { enabled: false, mode: null, reason: "Razorpay keys are not configured on the server." },
      demo_checkout: demo,
    },
  });
}

describe("orders and demo checkout (WS-M)", () => {
  it("asks anonymous users to log in on /orders", async () => {
    renderRoute("/orders");
    expect(await screen.findByText("Log in to see your orders")).toBeInTheDocument();
  });

  it("checkout sends only ids and quantities and shows the confirmation", async () => {
    window.localStorage.setItem("catalogiq.token", "tok");
    cartStore.addItem(coat, 1);
    onApi("GET /auth/me", { data: customer });
    onApi("PUT /cart", { data: {} });
    onApi("POST /orders", { status: 201, data: order });
    onApi(`GET /orders/${order.id}`, { data: order });
    onApi("GET /account/addresses", { data: [ADDRESS] });
    onApi("POST /checkout/quote", { data: quote });
    paymentsConfig(false);
    const { router } = renderRoute("/orders");

    // The bag drawer links to the checkout page.
    await userEvent.click(
      await screen.findByRole("button", { name: /shopping cart with 1 items/i }),
    );
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("link", { name: /^checkout$/i }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/checkout"));

    // Demo checkout is clearly labelled, and card payment says why it is off.
    expect(await screen.findByText("Demo order (no payment)")).toBeInTheDocument();
    expect(screen.getByText(/Razorpay keys are not configured/)).toBeInTheDocument();
    await userEvent.click(await screen.findByRole("button", { name: /place demo order/i }));

    await waitFor(() =>
      expect(
        requests.find((r) => r.method === "POST" && r.url?.includes("/orders"))?.data,
      ).toMatchObject({
        items: [{ product_id: "p-001", quantity: 1 }],
        payment_method: "demo",
        delivery: "standard",
        address_id: "a1",
      }),
    );
    await waitFor(() => expect(router.state.location.pathname).toBe(`/order/${order.id}`));
    expect(await screen.findByText("Demo order — not charged")).toBeInTheDocument();
    expect(cartStore.getItems()).toEqual([]);
  });

  it("asks anonymous shoppers to log in before placing an order", async () => {
    cartStore.addItem(coat, 1);
    paymentsConfig(false);
    renderRoute("/checkout");
    expect(await screen.findByRole("button", { name: /place demo order/i })).toBeDisabled();
    expect(screen.getAllByRole("link", { name: /log in/i }).length).toBeGreaterThan(0);
    expect(requests.some((r) => r.method === "POST" && r.url === "/orders")).toBe(false);
  });

  it("shows an order history entry with a link to its details", async () => {
    window.localStorage.setItem("catalogiq.token", "tok");
    onApi("GET /auth/me", { data: customer });
    onApi("GET /orders", { data: [order] });
    renderRoute("/orders");
    expect(await screen.findByText("Demo order — not charged")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /view order/i })).toHaveAttribute(
      "href",
      `/order/${order.id}`,
    );
  });

  it("shows not-found for another customer's order", async () => {
    window.localStorage.setItem("catalogiq.token", "tok");
    onApi("GET /auth/me", { data: customer });
    onApi("GET /orders/nope", { status: 404, data: { detail: "Order not found." } });
    renderRoute("/order/nope");
    expect(await screen.findByText("Order not found")).toBeInTheDocument();
  });

  it("shows the cart page with server-safe totals and an empty state", async () => {
    cartStore.addItem(coat, 2);
    renderRoute("/cart");
    expect(await screen.findByText("Wool Coat")).toBeInTheDocument();
    expect(screen.getAllByText("$578.00").length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole("button", { name: /remove wool coat/i }));
    expect(await screen.findByText("Your bag is empty")).toBeInTheDocument();
  });

  it("hides admin tools from customers", async () => {
    window.localStorage.setItem("catalogiq.token", "tok");
    onApi("GET /auth/me", { data: customer });
    renderRoute("/admin");
    expect(await screen.findByText("Admin access required")).toBeInTheDocument();
  });

  it("asks anonymous visitors to sign in for admin", async () => {
    renderRoute("/admin");
    expect(await screen.findByText("Sign in required")).toBeInTheDocument();
    expect(requests.some((r) => r.url.startsWith("/admin"))).toBe(false);
  });

  it("shows and saves stock on the admin products page", async () => {
    window.localStorage.setItem("catalogiq.token", "tok");
    onApi("GET /auth/me", { data: { ...customer, role: "admin" } });
    onApi("GET /admin/products", {
      data: [
        {
          id: "p-001",
          name: "Wool Coat",
          brand: "Kiln",
          category: "Outerwear",
          price: 289,
          currency: "USD",
          description: "Coat",
          in_stock: true,
          stock: 3,
        },
      ],
    });
    onApi("PUT /admin/inventory/p-001", { data: {} });
    onApi("POST /admin/products/p-001/archive", {
      data: { id: "p-001", name: "Wool Coat", archived: true },
    });
    renderRoute("/admin/products");
    const input = await screen.findByLabelText("Stock for Wool Coat");
    expect(input).toHaveValue("3");
    await userEvent.clear(input);
    await userEvent.type(input, "7");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(
        requests.find((r) => r.method === "PUT" && r.url === "/admin/inventory/p-001")?.data,
      ).toEqual({
        quantity: 7,
      }),
    );
    await userEvent.click(screen.getByRole("button", { name: /Archive/ }));
    await waitFor(() =>
      expect(
        requests.find((r) => r.method === "POST" && r.url === "/admin/products/p-001/archive")
          ?.data,
      ).toEqual({ archived: true }),
    );
  });

  it("lists all orders and derives customers for admins", async () => {
    window.localStorage.setItem("catalogiq.token", "tok");
    onApi("GET /auth/me", { data: { ...customer, role: "admin" } });
    onApi("GET /admin/orders", { data: [{ ...order, email: "x@example.com" }] });
    renderRoute("/admin/orders");
    expect(await screen.findByText(/x@example.com/)).toBeInTheDocument();
  });

  it("suspends a user after confirmation and never offers actions on yourself", async () => {
    window.localStorage.setItem("catalogiq.token", "tok");
    onApi("GET /auth/me", { data: { ...customer, role: "admin" } });
    onApi("GET /admin/users", {
      data: {
        items: [
          {
            id: customer.id,
            email: customer.email,
            full_name: null,
            role: "admin",
            is_active: true,
            created_at: null,
            orders: 0,
          },
          {
            id: "u2",
            email: "shopper@example.com",
            full_name: "Sam",
            role: "customer",
            is_active: true,
            created_at: null,
            orders: 2,
          },
        ],
        total: 2,
        page: 1,
        page_size: 25,
      },
    });
    onApi("PATCH /admin/users/u2", { data: {} });
    renderRoute("/admin/users");
    expect(await screen.findByText("shopper@example.com")).toBeInTheDocument();
    expect(screen.getByText("You")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Suspend" })).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "Suspend" }));
    expect(requests.some((r) => r.method === "PATCH")).toBe(false); // needs confirmation
    const dialog = await screen.findByRole("alertdialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Suspend" }));
    await waitFor(() =>
      expect(
        requests.find((r) => r.method === "PATCH" && r.url === "/admin/users/u2")?.data,
      ).toEqual({
        is_active: false,
      }),
    );
  });

  it("admin dashboard shows backend metrics and verified revenue only", async () => {
    window.localStorage.setItem("catalogiq.token", "tok");
    onApi("GET /auth/me", { data: { ...customer, role: "admin" } });
    onApi("GET /admin/orders", { data: [{ ...order, email: "x@example.com" }] });
    onApi("GET /admin/metrics", {
      data: {
        products: { total: 13, active: 12, out_of_stock: 1 },
        users: { total: 41, admins: 1, suspended: 0 },
        orders: { total: 1, by_status: {}, demo: 1, pending_fulfilment: 1, returns_requested: 0 },
        revenue: [],
        daily: [],
        days: 30,
        categories: [],
        top_products: [],
        low_stock: [{ product_id: "p-001", name: "Wool Coat", quantity: 0 }],
      },
    });
    renderRoute("/admin");
    expect(await screen.findByText("41")).toBeInTheDocument();
    expect(screen.getByText("12")).toBeInTheDocument();
    expect(screen.getByText("$0.00")).toBeInTheDocument(); // demo order is not revenue
    expect(screen.getByText("Out of stock")).toBeInTheDocument();
    expect(screen.queryByText("Not available")).not.toBeInTheDocument();
  });
});

describe("Razorpay checkout and order lifecycle (WS-P4)", () => {
  type Handler = (r: {
    razorpay_payment_id: string;
    razorpay_order_id: string;
    razorpay_signature: string;
  }) => void;

  function stubRazorpay(outcome: "success" | "dismiss" | "fail") {
    const opened: Record<string, unknown>[] = [];
    window.Razorpay = class {
      private failed?: (r: { error?: { description?: string } }) => void;
      constructor(private options: Record<string, unknown>) {
        opened.push(options);
      }
      on(_: string, cb: (r: { error?: { description?: string } }) => void) {
        this.failed = cb;
      }
      open() {
        const opts = this.options as { handler: Handler; modal: { ondismiss: () => void } };
        if (outcome === "success")
          opts.handler({
            razorpay_payment_id: "pay_1",
            razorpay_order_id: "order_rzp1",
            razorpay_signature: "sig",
          });
        else {
          if (outcome === "fail") this.failed?.({ error: { description: "Card declined" } });
          opts.modal.ondismiss();
        }
      }
    } as unknown as NonNullable<typeof window.Razorpay>;
    return opened;
  }

  const pending = {
    ...order,
    demo: false,
    status: "pending_payment",
    payment_status: "created",
    payment_method: "razorpay",
    totals,
    payment: {
      provider: "razorpay",
      key_id: "rzp_test_1",
      razorpay_order_id: "order_rzp1",
      amount_minor: 28900,
      currency: "USD",
    },
  };

  function checkout() {
    window.localStorage.setItem("catalogiq.token", "tok");
    cartStore.addItem(coat, 1);
    onApi("GET /auth/me", { data: customer });
    onApi("PUT /cart", { data: {} });
    onApi("GET /account/addresses", { data: [ADDRESS] });
    onApi("POST /checkout/quote", { data: quote });
    onApi("POST /orders", { status: 201, data: pending });
    paymentsConfig(true);
  }

  it("pays with Razorpay and confirms only after server verification", async () => {
    checkout();
    const opened = stubRazorpay("success");
    const paid = {
      ...pending,
      status: "confirmed",
      payment_status: "paid",
      payment: undefined,
      created_at: new Date().toISOString(),
    };
    onApi("POST /payments/razorpay/verify", { data: paid });
    onApi(`GET /orders/${order.id}`, { data: paid });
    const { router } = renderRoute("/checkout");
    expect(await screen.findByText("Test mode")).toBeInTheDocument();
    await userEvent.click(await screen.findByRole("button", { name: /pay \$289\.00/i }));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/order/${order.id}`));
    expect(opened[0]).toMatchObject({ key: "rzp_test_1", order_id: "order_rzp1", amount: 28900 });
    expect(requests.find((r) => r.url === "/payments/razorpay/verify")?.data).toEqual({
      order_id: order.id,
      razorpay_payment_id: "pay_1",
      razorpay_order_id: "order_rzp1",
      razorpay_signature: "sig",
    });
    const placed = requests.find((r) => r.method === "POST" && r.url === "/orders")?.data as {
      idempotency_key: string;
      payment_method: string;
    };
    expect(placed.payment_method).toBe("razorpay");
    expect(placed.idempotency_key).toMatch(/^co-/);
    expect(await screen.findByText(/your payment is confirmed/i)).toBeInTheDocument();
    expect(cartStore.getItems()).toEqual([]);
  });

  it("keeps the bag and reports a failed payment honestly", async () => {
    checkout();
    stubRazorpay("fail");
    onApi("POST /payments/razorpay/failed", { data: { ...pending, status: "payment_failed" } });
    renderRoute("/checkout");
    await userEvent.click(await screen.findByRole("button", { name: /pay \$289\.00/i }));
    expect(await screen.findByText(/Payment failed: Card declined/)).toBeInTheDocument();
    expect(requests.some((r) => r.url === "/payments/razorpay/verify")).toBe(false);
    expect(requests.find((r) => r.url === "/payments/razorpay/failed")?.data).toMatchObject({
      reason: "Card declined",
    });
    expect(cartStore.getItems()).toHaveLength(1);
  });

  it("shows the server's coupon error and blocks payment", async () => {
    checkout();
    renderRoute("/checkout");
    await screen.findByText("Test mode");
    onApi("POST /checkout/quote", {
      status: 422,
      data: { detail: "That coupon has expired." },
    });
    await userEvent.type(screen.getByLabelText(/coupon code/i), "old");
    await userEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(await screen.findByText("That coupon has expired.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /pay/i })).toBeDisabled();
  });

  it("shows the timeline from recorded history and cancels with a refund notice", async () => {
    window.localStorage.setItem("catalogiq.token", "tok");
    onApi("GET /auth/me", { data: customer });
    const paid = {
      ...pending,
      payment: undefined,
      status: "confirmed",
      payment_status: "paid",
      created_at: "2026-01-01T10:00:00Z",
      status_history: [
        { status: "pending_payment", at: "2026-01-01T10:00:00Z" },
        { status: "confirmed", at: "2026-01-01T10:01:00Z", note: "Payment confirmed by Razorpay" },
      ],
    };
    onApi(`GET /orders/${order.id}`, { data: paid });
    onApi(`POST /orders/${order.id}/cancel`, {
      data: { ...paid, status: "cancelled", payment_status: "refunded" },
    });
    renderRoute(`/order/${order.id}`);
    const progress = await screen.findByRole("list", { name: "Order progress" });
    expect(
      within(progress).getByText("Payment confirmed by Razorpay", { exact: false }),
    ).toBeInTheDocument();
    expect(within(progress).getAllByText("Upcoming")).toHaveLength(4);
    expect(screen.getByText("Paid via Razorpay")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /cancel order/i }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/refund the full amount/)).toBeInTheDocument();
    await userEvent.type(within(dialog).getByLabelText("Reason"), "Ordered the wrong size");
    await userEvent.click(within(dialog).getByRole("button", { name: /cancel order/i }));
    expect(await screen.findByText("Refunded")).toBeInTheDocument();
  });
});

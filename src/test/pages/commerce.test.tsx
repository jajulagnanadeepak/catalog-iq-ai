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
    const { router } = renderRoute("/orders");

    // The bag drawer links to the checkout page.
    await userEvent.click(
      await screen.findByRole("button", { name: /shopping cart with 1 items/i }),
    );
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("link", { name: /^checkout$/i }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/checkout"));

    // Demo checkout is clearly labelled before the order is placed.
    expect(screen.getByText(/This is a demo checkout\./)).toBeInTheDocument();
    await userEvent.click(await screen.findByRole("button", { name: /place demo order/i }));

    await waitFor(() =>
      expect(
        requests.find((r) => r.method === "POST" && r.url?.includes("/orders"))?.data,
      ).toMatchObject({
        items: [{ product_id: "p-001", quantity: 1 }],
      }),
    );
    await waitFor(() => expect(router.state.location.pathname).toBe(`/order/${order.id}`));
    expect(await screen.findByText("Demo order — not charged")).toBeInTheDocument();
    expect(cartStore.getItems()).toEqual([]);
  });

  it("asks anonymous shoppers to log in before placing an order", async () => {
    cartStore.addItem(coat, 1);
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
    onApi("GET /admin/inventory", {
      data: [{ product_id: "p-001", name: "Wool Coat", in_stock: true, quantity: 3 }],
    });
    onApi("PUT /admin/inventory/p-001", { data: {} });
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
  });

  it("lists all orders and derives customers for admins", async () => {
    window.localStorage.setItem("catalogiq.token", "tok");
    onApi("GET /auth/me", { data: { ...customer, role: "admin" } });
    onApi("GET /admin/orders", { data: [{ ...order, email: "x@example.com" }] });
    renderRoute("/admin/orders");
    expect(await screen.findByText(/x@example.com/)).toBeInTheDocument();
  });

  it("admin dashboard shows real counts and marks unavailable metrics", async () => {
    window.localStorage.setItem("catalogiq.token", "tok");
    onApi("GET /auth/me", { data: { ...customer, role: "admin" } });
    onApi("GET /admin/orders", { data: [{ ...order, email: "x@example.com" }] });
    onApi("GET /admin/inventory", {
      data: [{ product_id: "p-001", name: "Wool Coat", in_stock: false, quantity: 0 }],
    });
    onApi("GET /products", { data: { items: [], total: 12, page: 1, page_size: 100 } });
    renderRoute("/admin");
    expect((await screen.findAllByText("$289.00")).length).toBe(2); // stat + recent order
    expect(screen.getByText("12")).toBeInTheDocument();
    // No users endpoint exists, so no number is invented.
    expect(screen.getByText("Not available")).toBeInTheDocument();
  });
});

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

  it("checkout sends only ids and quantities and shows the order", async () => {
    window.localStorage.setItem("catalogiq.token", "tok");
    cartStore.addItem(coat, 1);
    onApi("GET /auth/me", { data: customer });
    onApi("PUT /cart", { data: {} });
    onApi("POST /orders", { status: 201, data: order });
    onApi("GET /orders", { data: [order] });
    renderRoute("/orders");

    await userEvent.click(
      await screen.findByRole("button", { name: /shopping cart with 1 items/i }),
    );
    const dialog = await screen.findByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: /checkout/i }));

    await waitFor(() =>
      expect(
        requests.find((r) => r.method === "POST" && r.url?.includes("/orders"))?.data,
      ).toMatchObject({
        items: [{ product_id: "p-001", quantity: 1 }],
      }),
    );
    expect(await screen.findByText("Demo order — not charged")).toBeInTheDocument();
    expect(cartStore.getItems()).toEqual([]);
  });

  it("hides admin tools from customers", async () => {
    window.localStorage.setItem("catalogiq.token", "tok");
    onApi("GET /auth/me", { data: customer });
    renderRoute("/admin");
    expect(await screen.findByText("Admin access required")).toBeInTheDocument();
  });

  it("shows inventory and all orders to admins", async () => {
    window.localStorage.setItem("catalogiq.token", "tok");
    onApi("GET /auth/me", { data: { ...customer, role: "admin" } });
    onApi("GET /admin/inventory", {
      data: [{ product_id: "p-001", name: "Wool Coat", in_stock: true, quantity: 3 }],
    });
    onApi("GET /admin/orders", { data: [{ ...order, email: "x@example.com" }] });
    renderRoute("/admin");
    expect(await screen.findByLabelText("Stock for Wool Coat")).toHaveValue("3");
    expect(await screen.findByText(/x@example.com/)).toBeInTheDocument();
  });
});

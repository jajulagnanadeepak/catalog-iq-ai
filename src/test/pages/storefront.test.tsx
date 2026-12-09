import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { apiProduct, onApi, requests } from "../api";
import { renderRoute } from "../render";
import { cartStore, wishlistStore } from "@/lib/store/cart-wishlist";
import type { Product } from "@/lib/api/types";
import { pageWindow } from "@/lib/format";

describe("shop listing", () => {
  it("reads filters from the URL and sends them to the products API", async () => {
    const params: Record<string, unknown>[] = [];
    onApi("GET /products", ({ config }) => {
      params.push(config.params as Record<string, unknown>);
      return {
        data: {
          items: [apiProduct("o1", { category: "Outerwear" })],
          total: 1,
          page: 1,
          page_size: 12,
        },
      };
    });
    renderRoute("/shop?category=Outerwear&sort=price-asc");
    expect(await screen.findByText("Product o1")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Outerwear" })).toBeInTheDocument();
    expect(screen.getByText("1 product")).toBeInTheDocument();
    expect(params.at(-1)).toMatchObject({ category: "Outerwear", sort: "price-asc", page: 1 });
  });

  it("changes category from the filter panel and updates the URL", async () => {
    onApi("GET /products", { data: { items: [], total: 0, page: 1, page_size: 12 } });
    const { router } = renderRoute("/shop");
    expect(await screen.findByText("No products match these filters")).toBeInTheDocument();
    const filters = screen.getAllByLabelText("Filters")[0]!;
    await userEvent.click(within(filters).getByRole("button", { name: "Footwear" }));
    await waitFor(() => expect(router.state.location.search).toEqual({ category: "Footwear" }));
  });

  it("validates the price range before applying it", async () => {
    onApi("GET /products", { data: { items: [], total: 0, page: 1, page_size: 12 } });
    renderRoute("/shop");
    const filters = (await screen.findAllByLabelText("Filters"))[0]!;
    await userEvent.type(within(filters).getByLabelText("Minimum price"), "300");
    await userEvent.type(within(filters).getByLabelText("Maximum price"), "100");
    await userEvent.click(within(filters).getByRole("button", { name: /apply price/i }));
    expect(await within(filters).findByText("Minimum must be below maximum.")).toBeInTheDocument();
  });

  it("navigates to a category from the main navigation", async () => {
    onApi("GET /products", { data: { items: [], total: 0, page: 1, page_size: 12 } });
    onApi("GET /recommend", { data: [] });
    const { router } = renderRoute("/");
    const nav = await screen.findByRole("navigation", { name: "Main" });
    await userEvent.click(within(nav).getByRole("link", { name: "Bags" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/shop"));
    expect(router.state.location.search).toEqual({ category: "Bags" });
  });
});

describe("product page", () => {
  it("adds the chosen quantity to the bag", async () => {
    onApi("GET /products/p1", { data: apiProduct("p1") });
    onApi("GET /products", { data: [] });
    renderRoute("/product/p1");
    await userEvent.click(await screen.findByRole("button", { name: "Increase quantity" }));
    await userEvent.click(screen.getByRole("button", { name: /add to cart/i }));
    expect(cartStore.getItems()[0]?.quantity).toBe(2);
  });
});

describe("wishlist", () => {
  it("shows saved items and is honest that it is stored on this device", async () => {
    wishlistStore.toggle(apiProduct("w1", { inStock: true }) as unknown as Product);
    renderRoute("/wishlist");
    expect(await screen.findByText("Product w1")).toBeInTheDocument();
    expect(screen.getByText(/saved in this browser only/)).toBeInTheDocument();
  });

  it("shows an empty state", async () => {
    renderRoute("/wishlist");
    expect(await screen.findByText("Nothing saved yet")).toBeInTheDocument();
  });
});

describe("profile", () => {
  it("cancels unsaved edits without calling the API", async () => {
    window.localStorage.setItem("catalogiq.token", "tok");
    onApi("GET /auth/me", {
      data: { id: "u1", email: "ada@example.com", full_name: "Ada", preferred_size: "M" },
    });
    renderRoute("/profile");
    const size = await screen.findByLabelText("Preferred size");
    await userEvent.clear(size);
    await userEvent.type(size, "XL");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(size).toHaveValue("M");
    expect(screen.getByRole("button", { name: /save changes/i })).toBeDisabled();
    expect(requests.some((r) => r.method === "PUT")).toBe(false);
  });
});

describe("pagination window", () => {
  it("keeps first, last and neighbours with gaps", () => {
    expect(pageWindow(1, 3)).toEqual([1, 2, 3]);
    expect(pageWindow(6, 20)).toEqual([1, "gap", 5, 6, 7, "gap", 20]);
  });
});

describe("catalogue v2", () => {
  it("requires a size before adding a multi-size product, then records it", async () => {
    onApi("GET /products/p9", {
      data: apiProduct("p9", {
        sizes: ["S", "M"],
        colors: ["Blue"],
        images: ["https://img.test/p9.jpg", "https://img.test/p9b.jpg"],
      }),
    });
    onApi("GET /products", { data: [] });
    renderRoute("/product/p9");
    await userEvent.click(await screen.findByRole("button", { name: /add to cart/i }));
    expect(await screen.findByText("Choose a size.")).toBeInTheDocument();
    expect(cartStore.getItems()).toEqual([]);
    await userEvent.click(screen.getByRole("radio", { name: "M" }));
    await userEvent.click(screen.getByRole("button", { name: /add to cart/i }));
    expect(cartStore.getItems()[0]).toMatchObject({ size: "M", color: "Blue", quantity: 1 });
    // Gallery thumbnails for every image.
    expect(screen.getAllByRole("button", { name: /show image/i })).toHaveLength(2);
  });

  it("sends gender, brand and availability filters from the URL", async () => {
    const params: Record<string, unknown>[] = [];
    onApi("GET /products", ({ config }) => {
      params.push(config.params as Record<string, unknown>);
      return { data: { items: [], total: 0, page: 1, page_size: 12 } };
    });
    onApi("GET /products/facets", {
      data: { brands: [{ value: "Kiln", count: 3 }], sizes: [], colors: [] },
    });
    renderRoute("/shop?gender=women&brand=Kiln&inStock=true");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Kiln" }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(params.at(-1)).toMatchObject({ gender: "women", brand: "Kiln", inStock: true }),
    );
  });

  it("suggests products in the header search and opens one", async () => {
    onApi("GET /products", { data: [] });
    onApi("GET /recommend", { data: [] });
    onApi("GET /products/suggest", {
      data: {
        products: [{ id: "p-117", name: "Red Corset Maxi Dress", brand: "Marlow", price: 210 }],
        brands: ["Marlow"],
        categories: [],
      },
    });
    onApi("GET /products/p-117", { data: apiProduct("p-117", { name: "Red Corset Maxi Dress" }) });
    const { router } = renderRoute("/");
    await userEvent.type(await screen.findByRole("combobox"), "red");
    await userEvent.click(await screen.findByRole("option", { name: /Red Corset Maxi Dress/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/product/p-117"));
  });
});

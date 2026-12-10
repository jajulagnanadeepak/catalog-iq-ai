import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { apiProduct, onApi, requests } from "../api";
import { renderRoute } from "../render";

const searchReply = (ids: string[]) => ({
  data: {
    success: true,
    intent: { intent: "semantic_search" },
    count: ids.length,
    products: ids.map((id, i) => ({ rank: i + 1, score: 1 - i / 10, product: apiProduct(id) })),
  },
});

describe("semantic search", () => {
  it("searches with the URL query and renders real results", async () => {
    onApi("POST /semantic-search", searchReply(["a", "b"]));
    renderRoute("/search?q=black%20dress");
    expect(await screen.findByText("Product a")).toBeInTheDocument();
    expect(screen.getByText("Product b")).toBeInTheDocument();
    expect(screen.getByText("2 matches")).toBeInTheDocument();
    expect(requests.find((r) => r.url === "/semantic-search")?.data).toMatchObject({
      query: "black dress",
    });
  });

  it("labels weak matches instead of presenting them as good results", async () => {
    const reply = searchReply(["a"]);
    onApi("POST /semantic-search", { data: { ...reply.data, low_confidence: true } });
    renderRoute("/search?q=asdf");
    expect(await screen.findByText("Product a")).toBeInTheDocument();
    expect(screen.getByText(/None of these is a strong match/)).toBeInTheDocument();
  });

  it("explains out-of-catalogue searches", async () => {
    onApi("POST /semantic-search", {
      data: { success: true, count: 0, products: [], out_of_catalog: true, low_confidence: false },
    });
    renderRoute("/search?q=laptop%20charger");
    expect(await screen.findByText("We don't sell that")).toBeInTheDocument();
    expect(screen.queryByText(/None of these is a strong match/)).not.toBeInTheDocument();
  });

  it("runs a new search from the search bar", async () => {
    onApi("POST /semantic-search", ({ data }) =>
      searchReply((data as { query: string }).query === "linen shirt" ? ["linen"] : ["x"]),
    );
    renderRoute("/search?q=start");
    await screen.findByText("Product x");
    const box = screen.getByPlaceholderText(/Describe what you're looking for/);
    await userEvent.clear(box);
    await userEvent.type(box, "linen shirt{Enter}");
    expect(await screen.findByText("Product linen")).toBeInTheDocument();
  });

  it("shows an empty state", async () => {
    onApi("POST /semantic-search", searchReply([]));
    renderRoute("/search?q=nothing");
    expect(await screen.findByText("No matches found")).toBeInTheDocument();
  });

  it("shows a loading state while searching", async () => {
    onApi("POST /semantic-search", "pending");
    renderRoute("/search?q=slow");
    expect(await screen.findByText("Searching…")).toBeInTheDocument();
  });

  it("shows the API error and retries", async () => {
    let calls = 0;
    onApi("POST /semantic-search", () =>
      ++calls === 1
        ? { status: 503, data: { detail: "Semantic search is temporarily unavailable." } }
        : searchReply(["ok"]),
    );
    renderRoute("/search?q=coat");
    expect(await screen.findByText("Unable to load search results")).toBeInTheDocument();
    expect(screen.getByText("Semantic search is temporarily unavailable.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /retry search/i }));
    expect(await screen.findByText("Product ok")).toBeInTheDocument();
  });

  it("opens a product from the results", async () => {
    onApi("POST /semantic-search", searchReply(["p1"]));
    onApi("GET /products/p1", { data: apiProduct("p1") });
    onApi("GET /products", { data: [] });
    const { router } = renderRoute("/search?q=dress");
    await userEvent.click(await screen.findByText("Product p1"));
    await waitFor(() => expect(router.state.location.pathname).toBe("/product/p1"));
  });
});

describe("product details", () => {
  it("adds an in-stock product to the cart and tracks it", async () => {
    onApi("GET /products/p1", { data: apiProduct("p1") });
    onApi("GET /products", { data: [] });
    renderRoute("/product/p1");
    await userEvent.click(await screen.findByRole("button", { name: /add to cart/i }));
    expect(await screen.findByText("Product p1 added to cart")).toBeInTheDocument();
    await waitFor(() =>
      expect(
        requests
          .filter((r) => r.url === "/intent/event")
          .map((r) => (r.data as { event_type: string }).event_type),
      ).toEqual(["view", "cart"]),
    );
  });

  it("opens a reference-catalogue article from search without inventing data", async () => {
    onApi("GET /products/0108775015", {
      data: {
        id: "0108775015",
        name: "Strap top",
        source: "hm_reference",
        purchasable: false,
        category: "Garment Upper body",
        description: "Jersey top",
        price: null,
        rating: null,
        reviews: null,
        image: null,
        in_stock: null,
        colors: ["Black"],
      },
    });
    onApi("GET /products", { data: [] });
    renderRoute("/product/0108775015");
    expect(await screen.findByText("Catalogue reference item")).toBeInTheDocument();
    expect(screen.getByText("Price unavailable")).toBeInTheDocument();
    expect(screen.queryByText(/reviews/)).not.toBeInTheDocument();
    expect(screen.queryByText("In stock")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /add to cart/i })).toBeDisabled();
  });

  it("renders the catalogue product", async () => {
    onApi("GET /products/p1", { data: apiProduct("p1", { price: 59 }) });
    onApi("GET /products", { data: [apiProduct("p2")] });
    renderRoute("/product/p1");
    expect((await screen.findAllByRole("heading", { name: "Product p1" })).length).toBeGreaterThan(
      0,
    );
    expect(screen.getByText("A real catalogue description")).toBeInTheDocument();
    expect(await screen.findByText("You may also like")).toBeInTheDocument();
  });

  it("shows not-found for an unknown product (no substitute product)", async () => {
    onApi("GET /products/nope", { status: 404, data: { detail: "Product not found" } });
    onApi("GET /products", { data: [apiProduct("other")] });
    renderRoute("/product/nope");
    expect(await screen.findByText("Product not found")).toBeInTheDocument();
    expect(screen.queryByText("Product other")).not.toBeInTheDocument();
  });

  it("shows a load error for server failures", async () => {
    onApi("GET /products/p1", { status: 500, data: { detail: "Database unavailable" } });
    onApi("GET /products", { data: [] });
    renderRoute("/product/p1");
    // Two retries with backoff before the error is shown.
    expect(
      await screen.findByText("Database unavailable", {}, { timeout: 8000 }),
    ).toBeInTheDocument();
    expect(screen.getAllByText("Product unavailable").length).toBeGreaterThan(0);
    expect(requests.filter((r) => r.url === "/products/p1")).toHaveLength(3);
  }, 15000);

  it("marks out-of-stock products", async () => {
    onApi("GET /products/p1", { data: apiProduct("p1", { in_stock: false }) });
    onApi("GET /products", { data: [] });
    renderRoute("/product/p1");
    expect(await screen.findByText("Out of stock")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /add to cart/i })).toBeDisabled();
  });
});

describe("dashboard", () => {
  it("shows recommendations and catalogue products", async () => {
    onApi("GET /recommend", { data: [{ product: apiProduct("r1"), score: 0.9 }] });
    onApi("GET /products", {
      data: { items: [apiProduct("t1")], total: 1234, page: 1, page_size: 4 },
    });
    renderRoute("/dashboard");
    expect(await screen.findByText("Product r1")).toBeInTheDocument();
    expect(await screen.findByText("Product t1")).toBeInTheDocument();
    // The real catalogue total from the API, not an invented figure.
    expect(screen.getByText(/From 1,234 products/)).toBeInTheDocument();
  });

  it("shows per-section errors with retry", async () => {
    onApi("GET /recommend", "network-error");
    onApi("GET /products", { status: 500, data: {} });
    renderRoute("/dashboard");
    expect(await screen.findByText(/Could not reach the server/)).toBeInTheDocument();
    expect(await screen.findByText("Products could not be loaded.")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /retry/i }).length).toBeGreaterThanOrEqual(2);
  });
});

describe("landing and navigation", () => {
  it("renders the landing page with entry points", async () => {
    onApi("GET /products", { data: [] });
    onApi("GET /recommend", { data: [] });
    renderRoute("/");
    expect((await screen.findAllByRole("link", { name: /log in/i })).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("link", { name: /create account/i }).length).toBeGreaterThan(0);
  });

  it("reaches the AI tools through AI Studio in the main navigation", async () => {
    onApi("GET /recommend", { data: [] });
    onApi("GET /products", { data: [] });
    onApi("GET /seasonal", { data: { season: "Winter", items: [] } });
    const { router } = renderRoute("/dashboard");
    const nav = await screen.findByRole("navigation", { name: "Main" });
    await userEvent.click(within(nav).getByRole("link", { name: /ai studio/i }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/ai"));
    const main = await screen.findByRole("main");
    await userEvent.click(within(main).getByRole("link", { name: /ai stylist/i }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/stylist"));
  });

  it("renders the 404 page for unknown routes", async () => {
    renderRoute("/does-not-exist");
    expect(await screen.findByText("Page not found")).toBeInTheDocument();
  });
});

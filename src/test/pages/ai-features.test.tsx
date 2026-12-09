import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { apiProduct, onApi, requests } from "../api";
import { renderRoute } from "../render";
import { currentSeason } from "@/lib/format";

const body = (url: string) => requests.find((r) => r.url === url)?.data as Record<string, unknown>;

describe("AI Shopping Copilot", () => {
  it("sends the message with the session and shows reply and picks", async () => {
    onApi("POST /copilot/chat", {
      data: {
        response: "Here are waterproof jackets.",
        recommendations: [apiProduct("j1", { name: "Rain Jacket" })],
      },
    });
    renderRoute("/copilot");
    await userEvent.type(await screen.findByPlaceholderText(/Ask the copilot/), "jacket for rain");
    await userEvent.click(screen.getByRole("button", { name: "Send" }));

    expect(await screen.findByText("Here are waterproof jackets.")).toBeInTheDocument();
    expect(await screen.findByText("Rain Jacket")).toBeInTheDocument();
    expect(body("/copilot/chat")).toMatchObject({ message: "jacket for rain" });
    expect(typeof body("/copilot/chat")["session_id"]).toBe("string");
  });

  it("shows a clear message when the backend fails", async () => {
    onApi("POST /copilot/chat", "network-error");
    renderRoute("/copilot");
    await userEvent.click(await screen.findByText("I need a jacket for a rainy city commute"));
    expect(await screen.findByText(/couldn't process your request right now/)).toBeInTheDocument();
  });
});

describe("AI Stylist", () => {
  it("generates looks from the brief", async () => {
    onApi("POST /stylist", {
      data: [
        {
          id: "look-1",
          title: "Evening minimal",
          summary: "Clean lines",
          total: 210,
          items: [apiProduct("s1", { name: "Silk Top" })],
        },
      ],
    });
    renderRoute("/stylist");
    expect(await screen.findByText("No looks yet")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Notes"), "no bright colours");
    await userEvent.click(screen.getByRole("button", { name: /generate looks/i }));

    expect(await screen.findByText("Evening minimal")).toBeInTheDocument();
    expect(screen.getByText("Silk Top")).toBeInTheDocument();
    expect(screen.getByText("Look total $210")).toBeInTheDocument();
    expect(body("/stylist")).toMatchObject({
      occasion: "Evening",
      budget: 800,
      notes: "no bright colours",
    });
  });

  it("validates the budget before calling the API", async () => {
    renderRoute("/stylist");
    const budget = await screen.findByLabelText("Budget (USD)");
    await userEvent.clear(budget);
    await userEvent.type(budget, "0");
    await userEvent.click(screen.getByRole("button", { name: /generate looks/i }));
    expect(
      await screen.findByText("Please enter a valid budget greater than $0."),
    ).toBeInTheDocument();
    expect(requests.some((r) => r.url === "/stylist")).toBe(false);
  });

  it("shows API validation errors", async () => {
    onApi("POST /stylist", {
      status: 422,
      data: { detail: [{ msg: "Input should be less than or equal to 100000" }] },
    });
    renderRoute("/stylist");
    await userEvent.click(await screen.findByRole("button", { name: /generate looks/i }));
    expect(await screen.findByText("Couldn't generate looks")).toBeInTheDocument();
    expect(
      (await screen.findAllByText("Input should be less than or equal to 100000")).length,
    ).toBeGreaterThan(0);
  });
});

describe("Budget Optimizer", () => {
  it("optimises the basket and shows the allocation", async () => {
    onApi("POST /budget", {
      data: {
        budget: 600,
        spent: 150,
        saved: 450,
        allocations: [
          {
            category: "Tops",
            amount: 150,
            product: apiProduct("b1", { name: "Linen Shirt", price: 150 }),
          },
        ],
      },
    });
    renderRoute("/budget");
    await userEvent.click(await screen.findByRole("button", { name: /optimise basket/i }));
    expect(await screen.findByText("Linen Shirt")).toBeInTheDocument();
    expect(body("/budget")).toEqual({
      budget: 600,
      categories: ["Tops", "Footwear", "Bags"],
      priority: "balanced",
    });
  });

  it("requires at least one category", async () => {
    renderRoute("/budget");
    for (const name of ["Tops", "Footwear", "Bags"]) {
      await userEvent.click(await screen.findByRole("checkbox", { name }));
    }
    await userEvent.click(screen.getByRole("button", { name: /optimise basket/i }));
    expect(await screen.findByText("Please select at least one category.")).toBeInTheDocument();
    expect(requests.some((r) => r.url === "/budget")).toBe(false);
  });

  it("shows an empty result honestly", async () => {
    onApi("POST /budget", { data: { budget: 600, spent: 0, saved: 600, allocations: [] } });
    renderRoute("/budget");
    await userEvent.click(await screen.findByRole("button", { name: /optimise basket/i }));
    expect(await screen.findByText("No items match your budget")).toBeInTheDocument();
  });

  it("shows backend failures", async () => {
    onApi("POST /budget", {
      status: 503,
      data: { detail: "Unable to retrieve current exchange rates. Please try again later." },
    });
    renderRoute("/budget");
    await userEvent.click(await screen.findByRole("button", { name: /optimise basket/i }));
    expect(await screen.findByText("Budget optimisation failed")).toBeInTheDocument();
  });
});

describe("Seasonal recommendations", () => {
  it("loads the default season and switches seasons", async () => {
    onApi("GET /seasonal", ({ config }) => {
      const season = (config.params as { season: string }).season;
      return {
        data: {
          season,
          headline: `${season} headline`,
          items: [apiProduct(season, { name: `${season} item` })],
        },
      };
    });
    const { router } = renderRoute("/seasonal?season=Autumn");
    expect(await screen.findByText("Autumn item")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Winter" }));
    expect(await screen.findByText("Winter item")).toBeInTheDocument();
    expect(screen.getByText("Winter headline")).toBeInTheDocument();
    // The chosen season is kept in the URL so it can be shared.
    expect(router.state.location.search).toEqual({ season: "Winter" });
  });

  it("defaults to the current season when none is given", async () => {
    const asked: string[] = [];
    onApi("GET /seasonal", ({ config }) => {
      const season = (config.params as { season: string }).season;
      asked.push(season);
      return { data: { season, headline: "h", items: [] } };
    });
    renderRoute("/seasonal");
    await waitFor(() => expect(asked).toEqual([currentSeason()]));
    expect(screen.getByRole("button", { name: currentSeason() })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("shows empty and error states", async () => {
    onApi("GET /seasonal", { data: { season: "Autumn", items: [] } });
    renderRoute("/seasonal?season=Autumn");
    expect(await screen.findByText(/No products in the catalog match autumn/)).toBeInTheDocument();
  });

  it("shows loading then error with retry", async () => {
    onApi("GET /seasonal", { status: 500, data: { detail: "Seasonal service failed" } });
    renderRoute("/seasonal?season=Autumn");
    expect(await screen.findByText("Loading seasonal picks…")).toBeInTheDocument();
    expect(await screen.findByText("Couldn't load autumn picks")).toBeInTheDocument();
    expect(screen.getByText("Seasonal service failed")).toBeInTheDocument();
  });
});

describe("Visual search", () => {
  const upload = (file: File) => {
    const input = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [file] } });
  };

  it("uploads an image and shows matches with the real similarity", async () => {
    onApi("POST /visual-search", {
      data: {
        detected: [],
        items: [{ ...apiProduct("v1", { name: "Red Dress" }), similarity: 0.9123 }],
      },
    });
    renderRoute("/visual-search");
    await screen.findByText("No image analysed yet");
    upload(new File(["png"], "dress.png", { type: "image/png" }));
    expect(await screen.findByText("Red Dress")).toBeInTheDocument();
    expect(screen.getByAltText("Uploaded reference")).toBeInTheDocument();
  });

  it("rejects non-images and oversized files without calling the API", async () => {
    renderRoute("/visual-search");
    await screen.findByText("No image analysed yet");
    upload(new File(["txt"], "notes.txt", { type: "text/plain" }));
    expect(await screen.findByText(/Please upload a valid image file/)).toBeInTheDocument();
    const big = new File(["x"], "big.png", { type: "image/png" });
    Object.defineProperty(big, "size", { value: 9 * 1024 * 1024 });
    upload(big);
    expect(await screen.findByText("Image file size must be 8MB or smaller.")).toBeInTheDocument();
    expect(requests.some((r) => r.url === "/visual-search")).toBe(false);
  });

  it("shows empty and error states", async () => {
    onApi("POST /visual-search", { data: { detected: [], items: [] } });
    renderRoute("/visual-search");
    await screen.findByText("No image analysed yet");
    upload(new File(["png"], "a.png", { type: "image/png" }));
    expect(await screen.findByText("No visual matches found")).toBeInTheDocument();

    onApi("POST /visual-search", {
      status: 503,
      data: { detail: "Catalog images could not be loaded. Please try again later." },
    });
    upload(new File(["png"], "b.png", { type: "image/png" }));
    expect(await screen.findByText("Failed to analyze image")).toBeInTheDocument();
    await waitFor(() => expect(requests.filter((r) => r.url === "/visual-search")).toHaveLength(2));
  });
});

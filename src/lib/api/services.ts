import { apiClient, isNetworkError, requestWithFallback, USE_MOCKS } from "./client";
import { InvalidResponseError, isHttpStatus, NotFoundError } from "./errors";
import { PRODUCTS } from "./mock";
import type {
  BudgetPayload,
  BudgetResult,
  CopilotPayload,
  CopilotReply,
  FacetValue,
  Paginated,
  Product,
  ProductFacets,
  ProductQuery,
  Recommendation,
  SearchPayload,
  SearchResult,
  SearchSuggestions,
  SeasonalResult,
  StylistLook,
  StylistPayload,
  VisualSearchItem,
  VisualSearchResult,
} from "./types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getString(record: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }
  return undefined;
}

function getNumber(record: Record<string, unknown>, keys: string[]): number | undefined {
  for (const key of keys) {
    const value = record[key];

    if (typeof value === "number" && Number.isFinite(value)) {
      return value;
    }

    if (typeof value === "string" && value.trim()) {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) return parsed;
    }
  }

  return undefined;
}

function getStringArray(record: Record<string, unknown>, keys: string[]): string[] {
  for (const key of keys) {
    const value = record[key];

    if (Array.isArray(value)) {
      return value.filter(
        (item): item is string => typeof item === "string" && item.trim().length > 0,
      );
    }
  }

  return [];
}

/**
 * Convert a backend or recommendation product into the frontend Product shape.
 * Robustly unwraps nested `{ product: { ... } }` and supports catalog & H&M fields.
 */
export function mapApiProduct(entry: unknown): Product | null {
  if (!isRecord(entry)) return null;

  const raw = isRecord(entry["product"])
    ? { ...(entry["product"] as Record<string, unknown>), ...entry }
    : entry;

  const id = getString(raw, ["product_id", "article_id", "_id", "id"]);
  const name = getString(raw, ["name", "title", "product_name", "prod_name"]);

  if (!id || !name) {
    return null;
  }

  const price = getNumber(raw, ["price", "selling_price", "current_price"]) ?? 0;

  const category =
    getString(raw, ["category", "product_type", "product_group_name", "department"]) ??
    "Uncategorized";

  const image =
    getString(raw, ["image", "image_url", "imageUrl", "thumbnail", "thumbnail_url"]) ??
    getString(isRecord(raw["images"]) ? (raw["images"] as Record<string, unknown>) : {}, [
      "primary",
      "url",
      "src",
    ]) ??
    "";

  const originalPrice = getNumber(raw, ["original_price", "originalPrice", "list_price", "mrp"]);

  const rating = getNumber(raw, ["rating", "average_rating"]) ?? 0;
  const reviews = getNumber(raw, ["reviews", "review_count", "num_reviews"]) ?? 0;

  const currency = getString(raw, ["currency", "price_currency"])?.toUpperCase() ?? "USD";

  const colors = getStringArray(raw, ["colors", "color_options", "colour"]);
  const sizes = getStringArray(raw, ["sizes", "size_options"]);
  const tags = getStringArray(raw, ["tags", "keywords"]);

  return {
    id,
    name,
    brand: getString(raw, ["brand", "brand_name", "manufacturer", "department"]) ?? "CatalogIQ",
    category,
    description: getString(raw, ["description", "details", "summary", "detail_desc"]) ?? "",
    image,
    price,
    currency,
    ...(originalPrice !== undefined ? { originalPrice } : {}),
    rating,
    reviews,
    colors,
    sizes,
    tags,
    inStock:
      typeof raw["in_stock"] === "boolean"
        ? raw["in_stock"]
        : typeof raw["inStock"] === "boolean"
          ? raw["inStock"]
          : true,
    ...(raw["purchasable"] === false ? { purchasable: false } : {}),
    ...optionalV2Fields(raw, image),
  };
}

/** Catalogue v2 fields; only present when the backend sent them. */
function optionalV2Fields(raw: Record<string, unknown>, image: string): Partial<Product> {
  const out: Partial<Product> = {};
  const images = Array.isArray(raw["images"])
    ? (raw["images"] as unknown[]).filter((v): v is string => typeof v === "string" && v !== "")
    : [];
  if (images.length) out.images = images[0] === image || !image ? images : [image, ...images];
  const gender = raw["gender"];
  if (gender === "men" || gender === "women" || gender === "unisex") out.gender = gender;
  const productType = getString(raw, ["product_type", "productType"]);
  if (productType) out.productType = productType;
  const sku = getString(raw, ["sku"]);
  if (sku) out.sku = sku;
  if (isRecord(raw["specs"])) {
    const specs: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw["specs"])) if (typeof v === "string") specs[k] = v;
    if (Object.keys(specs).length) out.specs = specs;
  }
  if (raw["demo"] === true) out.demo = true;
  return out;
}

/** GET /products/facets: filter values with counts. */
export async function getProductFacets(): Promise<ProductFacets> {
  const { data } = await apiClient.get("/products/facets");
  if (!isRecord(data)) throw new InvalidResponseError("Unexpected facets response.");
  const list = (key: string): FacetValue[] =>
    Array.isArray(data[key])
      ? (data[key] as unknown[])
          .filter(isRecord)
          .flatMap((v) =>
            typeof v["value"] === "string" && typeof v["count"] === "number"
              ? [{ value: v["value"], count: v["count"] }]
              : [],
          )
      : [];
  const pr = isRecord(data["price_range"]) ? data["price_range"] : null;
  return {
    brands: list("brands"),
    categories: list("categories"),
    sizes: list("sizes"),
    colors: list("colors"),
    genders: list("genders"),
    priceRange:
      pr && typeof pr["min"] === "number" && typeof pr["max"] === "number"
        ? { min: pr["min"], max: pr["max"] }
        : null,
    total: getNumber(data, ["total"]) ?? 0,
  };
}

/** GET /products/suggest: autocomplete. */
export async function getSearchSuggestions(
  q: string,
  signal?: AbortSignal,
): Promise<SearchSuggestions> {
  const { data } = await apiClient.get("/products/suggest", {
    params: { q },
    ...(signal ? { signal } : {}),
  });
  if (!isRecord(data)) return { products: [], brands: [], categories: [] };
  const strings = (v: unknown) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  return {
    products: Array.isArray(data["products"])
      ? (data["products"] as unknown[]).filter(isRecord).flatMap((p) =>
          typeof p["id"] === "string" && typeof p["name"] === "string"
            ? [
                {
                  id: p["id"],
                  name: p["name"],
                  ...(typeof p["brand"] === "string" ? { brand: p["brand"] } : {}),
                  ...(typeof p["category"] === "string" ? { category: p["category"] } : {}),
                  ...(typeof p["image"] === "string" ? { image: p["image"] } : {}),
                  ...(typeof p["price"] === "number" ? { price: p["price"] } : {}),
                  ...(typeof p["currency"] === "string" ? { currency: p["currency"] } : {}),
                },
              ]
            : [],
        )
      : [],
    brands: strings(data["brands"]),
    categories: strings(data["categories"]),
  };
}

export const normalizeProduct = mapApiProduct;

function filterSort(query: ProductQuery, source: Product[] = PRODUCTS) {
  let items = [...source];

  if (query.category && query.category !== "All") {
    items = items.filter((product) => product.category === query.category);
  }

  if (query.minPrice != null) {
    items = items.filter((product) => product.price >= query.minPrice!);
  }

  if (query.maxPrice != null) {
    items = items.filter((product) => product.price <= query.maxPrice!);
  }

  if (query.minRating != null) {
    items = items.filter((product) => product.rating >= query.minRating!);
  }

  if (query.sort === "price-asc") {
    items.sort((a, b) => a.price - b.price);
  }

  if (query.sort === "price-desc") {
    items.sort((a, b) => b.price - a.price);
  }

  if (query.sort === "rating") {
    items.sort((a, b) => b.rating - a.rating);
  }

  return items;
}

function paginate<T>(items: T[], page = 1, pageSize = 8): Paginated<T> {
  const start = (page - 1) * pageSize;

  return {
    items: items.slice(start, start + pageSize),
    page,
    pageSize,
    total: items.length,
  };
}

/** GET /products */
export function getProducts(query: ProductQuery = {}) {
  return requestWithFallback<Paginated<Product>>(
    async () => {
      const response = await apiClient.get("/products", { params: query });
      const rawData = response.data;
      if (Array.isArray(rawData)) {
        const items = rawData.map(normalizeProduct).filter(Boolean) as Product[];
        return { data: paginate(items, query.page ?? 1, query.pageSize ?? 8) };
      }
      if (isRecord(rawData) && Array.isArray(rawData["items"])) {
        const items = rawData["items"].map(normalizeProduct).filter(Boolean) as Product[];
        return {
          data: {
            items,
            page: getNumber(rawData, ["page"]) ?? 1,
            pageSize: getNumber(rawData, ["pageSize", "page_size"]) ?? query.pageSize ?? 8,
            total: getNumber(rawData, ["total"]) ?? items.length,
          },
        };
      }
      throw new InvalidResponseError("The product list response was not in the expected format.");
    },
    () => paginate(filterSort(query), query.page ?? 1, query.pageSize ?? 8),
  );
}

/**
 * GET /products/:id
 *
 * Throws NotFoundError for an unknown ID (HTTP 404, or an ID missing from the
 * mock data in mock mode) and InvalidResponseError for an empty or malformed
 * response. Never substitutes a different product.
 */
export async function getProduct(id: string): Promise<Product> {
  try {
    const response = await apiClient.get(`/products/${encodeURIComponent(id)}`);
    const product = normalizeProduct(response.data);
    if (!product) {
      throw new InvalidResponseError("The product response was empty or malformed.");
    }
    return product;
  } catch (error) {
    if (isHttpStatus(error, 404)) {
      throw new NotFoundError(`Product "${id}" was not found.`);
    }
    if (USE_MOCKS && isNetworkError(error)) {
      const product = PRODUCTS.find((candidate) => candidate.id === id);
      if (!product) throw new NotFoundError(`Product "${id}" was not found in the demo data.`);
      return product;
    }
    throw error;
  }
}

/** POST /semantic-search — map the backend semantic-search response. */
export async function postSearch(payload: SearchPayload): Promise<SearchResult> {
  const response = await apiClient.post("/semantic-search", payload);
  const data: unknown = response.data;

  if (!isRecord(data)) {
    throw new Error("Semantic search returned an invalid response.");
  }

  const rawProducts = Array.isArray(data["products"]) ? data["products"] : [];

  const mapped = rawProducts.flatMap((entry: unknown) => {
    if (!isRecord(entry)) return [];

    const nested = entry["product"];
    const raw = isRecord(nested) ? nested : entry;

    const id = getString(raw, ["article_id", "_id", "product_id", "id"]);
    const name = getString(raw, ["name", "title", "product_name"]);

    if (!id || !name) return [];

    const colour = getString(raw, ["colour", "color"]);
    const price = getNumber(raw, ["price", "selling_price", "current_price"]);
    const originalPrice = getNumber(raw, ["original_price", "originalPrice", "list_price", "mrp"]);

    const product: Product = {
      id,
      name,
      brand: getString(raw, ["brand", "brand_name", "department"]) ?? "Unknown brand",
      category: getString(raw, ["category", "product_type"]) ?? "Other",
      description: getString(raw, ["description", "details"]) ?? "",
      image: getString(raw, ["image_url", "image", "imageUrl", "thumbnail_url"]) ?? "",
      price: price ?? 0,
      currency: getString(raw, ["currency"]) ?? "USD",
      ...(originalPrice !== undefined ? { originalPrice } : {}),
      rating: getNumber(raw, ["rating", "average_rating"]) ?? 0,
      reviews: getNumber(raw, ["reviews", "review_count"]) ?? 0,
      colors: colour ? [colour] : [],
      sizes: getStringArray(raw, ["sizes", "size_options"]),
      tags: [
        getString(raw, ["product_type"]),
        getString(raw, ["category"]),
        getString(raw, ["section"]),
        colour,
      ].filter((tag): tag is string => Boolean(tag)),
      inStock:
        typeof raw["in_stock"] === "boolean"
          ? raw["in_stock"]
          : typeof raw["inStock"] === "boolean"
            ? raw["inStock"]
            : true,
    };

    // The backend reranker's score. Results without one (for example the
    // recommendation branch) stay unscored instead of being shown as 0.
    const rawScore = entry["score"];
    const score = typeof rawScore === "number" && Number.isFinite(rawScore) ? rawScore : undefined;

    return [{ product, score }];
  });

  // Unscored results keep their backend order when sorted by relevance.
  const scoreOf = (item: { score: number | undefined }) => item.score ?? 0;

  // Apply filters to the products returned by semantic search.
  const filtered = mapped.filter(({ product }) => {
    if (payload.category && payload.category !== "All" && product.category !== payload.category) {
      return false;
    }

    // Unknown prices cannot be verified against a price limit.
    if (payload.minPrice != null || payload.maxPrice != null) {
      if (!Number.isFinite(product.price) || product.price <= 0) {
        return false;
      }

      if (payload.minPrice != null && product.price < payload.minPrice) {
        return false;
      }

      if (payload.maxPrice != null && product.price > payload.maxPrice) {
        return false;
      }
    }

    if (payload.minRating != null && product.rating < payload.minRating) {
      return false;
    }

    return true;
  });

  // Preserve semantic relevance order unless another sort is selected.

  switch (payload.sort ?? "relevance") {
    case "price-asc":
      filtered.sort((a, b) => {
        const aPrice = a.product.price;
        const bPrice = b.product.price;
        const aValid = Number.isFinite(aPrice) && aPrice > 0;
        const bValid = Number.isFinite(bPrice) && bPrice > 0;

        if (!aValid && !bValid) return scoreOf(b) - scoreOf(a);
        if (!aValid) return 1;
        if (!bValid) return -1;
        return aPrice - bPrice;
      });
      break;

    case "price-desc":
      filtered.sort((a, b) => {
        const aPrice = a.product.price;
        const bPrice = b.product.price;
        const aValid = Number.isFinite(aPrice) && aPrice > 0;
        const bValid = Number.isFinite(bPrice) && bPrice > 0;

        if (!aValid && !bValid) return scoreOf(b) - scoreOf(a);
        if (!aValid) return 1;
        if (!bValid) return -1;
        return bPrice - aPrice;
      });
      break;

    case "rating":
      filtered.sort((a, b) => {
        const aRating = a.product.rating;
        const bRating = b.product.rating;
        const aValid = Number.isFinite(aRating) && aRating > 0;
        const bValid = Number.isFinite(bRating) && bRating > 0;

        if (!aValid && !bValid) return scoreOf(b) - scoreOf(a);
        if (!aValid) return 1;
        if (!bValid) return -1;
        return bRating - aRating;
      });
      break;

    case "relevance":
    default:
      filtered.sort((a, b) => scoreOf(b) - scoreOf(a));
      break;
  }

  const total = filtered.length;
  const page = Math.max(1, Math.floor(payload.page ?? 1));
  const pageSize = Math.max(1, Math.min(100, Math.floor(payload.pageSize ?? 8)));
  const start = (page - 1) * pageSize;
  const pageItems = filtered.slice(start, start + pageSize);

  return {
    items: pageItems.map(({ product }) => product),
    page,
    pageSize,
    total,
    interpretation: "Semantic search results ranked by relevance to your query.",
    lowConfidence: data["low_confidence"] === true,
    outOfCatalog: data["out_of_catalog"] === true,
    matches: pageItems.flatMap(({ product, score }) =>
      score === undefined ? [] : [{ productId: product.id, score }],
    ),
  };
}

/** GET /recommend */
export function getRecommendations(limit = 6) {
  return requestWithFallback<Recommendation[]>(
    async () => {
      const response = await apiClient.get("/recommend", { params: { limit } });
      const rawData = response.data;
      const rawList = Array.isArray(rawData)
        ? rawData
        : isRecord(rawData) && Array.isArray(rawData["recommendations"])
          ? rawData["recommendations"]
          : [];

      const mapped = rawList
        .map((entry: unknown, index: number) => {
          if (!isRecord(entry)) return null;
          const rawProduct = isRecord(entry["product"]) ? entry["product"] : entry;
          const product = normalizeProduct(rawProduct);
          if (!product) return null;

          const rankingScore = getNumber(entry, ["ranking_score", "score"]);

          const recommendation: Recommendation = {
            id: getString(entry, ["id"]) ?? `r-${index}`,
            title: getString(entry, ["title"]) ?? "Recommended for you",
            reason: getString(entry, ["reason"]) ?? "",
            ...(rankingScore !== undefined ? { ranking_score: rankingScore } : {}),
            product,
          };
          return recommendation;
        })
        .filter((item): item is Recommendation => item !== null);

      return { data: mapped };
    },
    // Mock mode only: sample products, clearly labelled, with no invented
    // reasons or scores.
    () =>
      PRODUCTS.slice(0, limit).map((product, index) => ({
        id: `r-${index}`,
        title: "Sample product (demo data)",
        reason: "Shown from built-in demo data because the backend is unavailable.",
        product,
      })),
  );
}

/** POST /stylist */
function parseStylistLooks(data: unknown): StylistLook[] {
  if (!Array.isArray(data)) {
    throw new InvalidResponseError("The stylist response was not in the expected format.");
  }

  return data.flatMap((entry: unknown, index: number) => {
    if (!isRecord(entry)) return [];
    const items = Array.isArray(entry["items"])
      ? entry["items"].map(mapApiProduct).filter((p): p is Product => p !== null)
      : [];
    return [
      {
        id: getString(entry, ["id"]) ?? `look-${index + 1}`,
        title: getString(entry, ["title"]) ?? `Look ${index + 1}`,
        summary: getString(entry, ["summary"]) ?? "",
        items,
        total: getNumber(entry, ["total"]) ?? items.reduce((sum, p) => sum + p.price, 0),
      },
    ];
  });
}

export function postStylist(payload: StylistPayload) {
  return requestWithFallback<StylistLook[]>(
    async () => {
      const response = await apiClient.post("/stylist", payload);
      return { data: parseStylistLooks(response.data) };
    },
    // Mock mode only: a client-side approximation over the demo data.
    () => {
      const budget =
        typeof payload.budget === "number" && payload.budget > 0 ? payload.budget : Infinity;

      const occasion = (payload.occasion || "").toLowerCase();
      const style = (payload.style || "").toLowerCase();
      const notes = (payload.notes || "").toLowerCase();

      const available = PRODUCTS.filter((product) => product.inStock && product.price <= budget);

      const scoreProduct = (product: Product, lookIndex: number) => {
        const text = [
          product.name,
          product.category,
          product.description,
          ...product.tags,
          ...product.colors,
        ]
          .join(" ")
          .toLowerCase();

        let score = product.rating;

        if (/formal|work|office|business|meeting|interview/.test(occasion)) {
          if (/formal|smart-casual|work|leather|knit|outerwear/.test(text)) {
            score += 5;
          }
          if (/sport|running|swim|fitness/.test(text)) score -= 4;
        }

        if (/casual|everyday|weekend/.test(occasion)) {
          if (/everyday|casual|basics|cotton|sneakers/.test(text)) {
            score += 4;
          }
        }

        if (/evening|party|date|dinner/.test(occasion)) {
          if (/formal|premium|watch|leather|black/.test(text)) {
            score += 4;
          }
        }

        if (/minimal|classic|refined/.test(style)) {
          if (/minimal|classic|neutral|formal|leather|knit/.test(text)) {
            score += 3;
          }
          if (/crimson|bright red|neon/.test(text)) score -= 3;
        }

        if (/sport|athletic|active/.test(style)) {
          if (/sport|running|fitness|performance/.test(text)) score += 4;
        }

        if (/avoid bright|no bright|neutral colours|neutral colors/.test(notes)) {
          if (/crimson|red|neon|bright/.test(text)) score -= 8;
        }

        if (lookIndex === 0 && /formal|work|office|business/.test(occasion)) {
          if (/tops|outerwear|accessories|footwear/.test(product.category.toLowerCase())) {
            score += 2;
          }
        }

        return score;
      };

      const makeLook = (lookIndex: number): StylistLook => {
        const ranked = [...available].sort(
          (a, b) => scoreProduct(b, lookIndex) - scoreProduct(a, lookIndex) || a.price - b.price,
        );

        const items: Product[] = [];
        let total = 0;
        const usedCategories = new Set<string>();

        for (const product of ranked) {
          if (items.length >= 3) break;
          if (usedCategories.has(product.category)) continue;
          if (total + product.price > budget) continue;

          items.push(product);
          total += product.price;
          usedCategories.add(product.category);
        }

        return {
          id: `look-${lookIndex + 1}`,
          title:
            lookIndex === 0
              ? `Refined ${payload.occasion || "everyday"} look`
              : `Alternative ${payload.style || "classic"} look`,
          summary:
            items.length > 0
              ? `Selected from available products to match your preferences and stay within your budget where possible.`
              : "No available products match this budget. Try increasing it to see more outfit options.",
          items,
          total,
        };
      };

      return [makeLook(0), makeLook(1)];
    },
  );
}

/** POST /budget */
export async function postBudget(payload: BudgetPayload): Promise<BudgetResult> {
  try {
    const response = await apiClient.post<BudgetResult>("/budget", payload);
    const data = response.data;
    if (isRecord(data) && Array.isArray(data["allocations"])) {
      const allocations = (data["allocations"] as Record<string, unknown>[])
        .map((a) => {
          if (!isRecord(a)) return null;
          const product = mapApiProduct(a["product"]);
          if (!product) return null;
          return {
            category: getString(a, ["category"]) ?? product.category,
            amount: getNumber(a, ["amount"]) ?? product.price,
            product,
          };
        })
        .filter((a): a is { category: string; amount: number; product: Product } => a !== null);

      return {
        budget: getNumber(data, ["budget"]) ?? payload.budget,
        spent: getNumber(data, ["spent"]) ?? allocations.reduce((sum, a) => sum + a.amount, 0),
        saved:
          getNumber(data, ["saved"]) ??
          Math.max(0, payload.budget - (getNumber(data, ["spent"]) ?? 0)),
        allocations,
      };
    }
    throw new InvalidResponseError("The budget response was not in the expected format.");
  } catch (error) {
    // Mock mode only, and only when the backend could not be reached:
    // a client-side approximation over the demo data.
    if (!(USE_MOCKS && isNetworkError(error))) {
      throw error;
    }

    const requestedCategories =
      payload.categories.length > 0 ? payload.categories : ["Tops", "Footwear", "Bags"];

    const available = PRODUCTS.filter(
      (p) =>
        requestedCategories.some((c) => c.toLowerCase() === p.category.toLowerCase()) &&
        p.inStock &&
        p.price <= payload.budget,
    );

    const rankKey = (p: Product) => {
      if (payload.priority === "value") return p.price;
      if (payload.priority === "quality") return -p.rating;
      return -(p.rating / Math.max(p.price, 1));
    };

    const sorted = [...available].sort((a, b) => rankKey(a) - rankKey(b));
    const allocations: { category: string; amount: number; product: Product }[] = [];
    let spent = 0;
    const selectedIds = new Set<string>();

    for (const cat of requestedCategories) {
      const match = sorted.find(
        (p) =>
          p.category.toLowerCase() === cat.toLowerCase() &&
          !selectedIds.has(p.id) &&
          spent + p.price <= payload.budget,
      );
      if (match) {
        allocations.push({ category: match.category, amount: match.price, product: match });
        selectedIds.add(match.id);
        spent += match.price;
      }
    }

    return {
      budget: payload.budget,
      spent: Math.round(spent * 100) / 100,
      saved: Math.round(Math.max(0, payload.budget - spent) * 100) / 100,
      allocations,
    };
  }
}

/** POST /copilot/chat */
export async function postCopilot(payload: CopilotPayload): Promise<CopilotReply> {
  const latestMessage = payload.messages[payload.messages.length - 1]?.content ?? "";

  const response = await apiClient.post("/copilot/chat", {
    message: latestMessage,
    session_id: payload.session_id,
  });

  const data: unknown = response.data;

  if (!isRecord(data)) {
    throw new Error("Copilot returned an invalid response.");
  }

  const message =
    getString(data, ["response", "message", "reply"]) ??
    "I couldn't generate a response. Please try again.";

  const rawRecommendations = Array.isArray(data["recommendations"])
    ? data["recommendations"]
    : Array.isArray(data["suggestions"])
      ? data["suggestions"]
      : [];

  const suggestions = rawRecommendations
    .map(mapApiProduct)
    .filter((product): product is Product => product !== null);

  return {
    message: {
      role: "assistant",
      content: message,
    },
    suggestions,
  };
}

/** POST /visual-search */
export async function postVisualSearch(file: File): Promise<VisualSearchResult> {
  const form = new FormData();
  form.append("image", file, file.name);

  try {
    const response = await apiClient.post("/visual-search", form, {
      transformRequest: [(data) => data],
    });

    const data: unknown = response.data;
    if (!isRecord(data) || !Array.isArray(data["items"])) {
      throw new InvalidResponseError("The visual search response was not in the expected format.");
    }

    const items = data["items"].flatMap((entry: unknown): VisualSearchItem[] => {
      const product = mapApiProduct(entry);
      if (!product) return [];
      // Keep the backend's CLIP cosine similarity; never invent one.
      const similarity = isRecord(entry) ? getNumber(entry, ["similarity"]) : undefined;
      return [similarity !== undefined ? { ...product, similarity } : product];
    });

    const detected = Array.isArray(data["detected"])
      ? data["detected"].filter((d): d is string => typeof d === "string" && d.trim().length > 0)
      : [];

    return { detected, items };
  } catch (error) {
    // Mock mode only: demo products without similarity scores, because
    // nothing was compared.
    if (USE_MOCKS && isNetworkError(error)) {
      return { detected: [], items: PRODUCTS.slice(0, 6) };
    }
    throw error;
  }
}

/** GET /seasonal */
export function getSeasonal(season: string) {
  return requestWithFallback<SeasonalResult>(
    async () => {
      const response = await apiClient.get("/seasonal", { params: { season } });
      const rawData: unknown = response.data;
      if (isRecord(rawData) && Array.isArray(rawData["items"])) {
        const items = rawData["items"].map(mapApiProduct).filter(Boolean) as Product[];
        return {
          data: {
            season: getString(rawData, ["season"]) ?? season,
            headline: getString(rawData, ["headline"]) ?? `Seasonal recommendations for ${season}.`,
            items,
          },
        };
      }
      throw new InvalidResponseError("The seasonal response was not in the expected format.");
    },
    // Mock mode only: keyword matching over the demo data.
    () => {
      const norm = season.toLowerCase();
      const filtered = PRODUCTS.filter((p) => {
        const tags = (p.tags || []).join(" ").toLowerCase();
        const desc = (p.description || "").toLowerCase();
        const name = p.name.toLowerCase();
        const text = `${tags} ${desc} ${name}`;
        if (norm === "summer")
          return /summer|swim|tee|shirt|linen/.test(text) || p.category === "Tops";
        if (norm === "winter")
          return /winter|wool|overcoat|jacket|puffer/.test(text) || p.category === "Outerwear";
        if (norm === "autumn")
          return (
            /autumn|layering|knit|boot|jacket/.test(text) ||
            p.category === "Outerwear" ||
            p.category === "Tops"
          );
        return (
          /spring|casual|cotton|sneaker/.test(text) ||
          p.category === "Tops" ||
          p.category === "Footwear"
        );
      });
      return {
        season,
        headline: `${season} picks from the built-in demo data.`,
        items: filtered,
      };
    },
  );
}

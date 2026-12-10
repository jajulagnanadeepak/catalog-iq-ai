export interface Product {
  id: string;
  name: string;
  brand: string;
  category: string;
  price: number;
  currency: string;
  originalPrice?: number;
  rating: number;
  reviews: number;
  image: string;
  colors: string[];
  sizes: string[];
  tags: string[];
  description: string;
  inStock: boolean;
  /** false for reference-catalogue articles (no price/stock data; WS-C). */
  purchasable?: boolean;
  /** Gallery images; always includes `image` first when present. */
  images?: string[];
  gender?: "men" | "women" | "unisex";
  productType?: string;
  sku?: string;
  specs?: Record<string, string>;
  /** Seeded demo-store product (not a real merchant's inventory). */
  demo?: boolean;
}

export type ProductSort =
  "relevance" | "price-asc" | "price-desc" | "rating" | "newest" | "popular" | "discount";

export interface FacetValue {
  value: string;
  count: number;
}

export interface ProductFacets {
  brands: FacetValue[];
  categories: FacetValue[];
  sizes: FacetValue[];
  colors: FacetValue[];
  genders: FacetValue[];
  priceRange: { min: number; max: number } | null;
  total: number;
}

export interface SearchSuggestions {
  products: {
    id: string;
    name: string;
    brand?: string;
    category?: string;
    image?: string;
    price?: number;
    currency?: string;
  }[];
  brands: string[];
  categories: string[];
}

export interface Paginated<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export interface ProductQuery {
  page?: number;
  pageSize?: number;
  category?: string;
  minPrice?: number;
  maxPrice?: number;
  minRating?: number;
  sort?: ProductSort;
  q?: string;
  gender?: "men" | "women" | "unisex";
  /** Comma-separated brand names. */
  brand?: string;
  size?: string;
  color?: string;
  inStock?: boolean;
  onSale?: boolean;
  department?: "clothing";
}

export interface SearchPayload extends ProductQuery {
  query: string;
}

export interface SearchResult extends Paginated<Product> {
  interpretation: string;
  /** The best match scored low: results are shown but labelled as weak. */
  lowConfidence?: boolean;
  /** The query asks for something this store doesn't sell. */
  outOfCatalog?: boolean;
  /** Backend relevance scores, only for results the backend scored. */
  matches: { productId: string; score: number }[];
}

export interface Recommendation {
  id: string;
  title: string;
  reason: string;
  /** Backend ranking score (0–0.95); absent when the backend sent none. */
  ranking_score?: number;
  product: Product;
}

/** A visual-search result. `similarity` is the backend's CLIP cosine similarity. */
export type VisualSearchItem = Product & { similarity?: number };

export interface StylistPayload {
  occasion: string;
  style: string;
  bodyType?: string;
  budget?: number;
  notes?: string;
}

export interface StylistLook {
  id: string;
  title: string;
  summary: string;
  items: Product[];
  total: number;
}

export interface BudgetPayload {
  budget: number;
  categories: string[];
  priority: "value" | "quality" | "balanced";
}

export interface BudgetResult {
  budget: number;
  spent: number;
  saved: number;
  allocations: { category: string; amount: number; product: Product }[];
}

export interface CopilotMessage {
  role: "user" | "assistant";
  content: string;
}

export interface CopilotPayload {
  messages: CopilotMessage[];
  session_id?: string;
}

export interface CopilotReply {
  message: CopilotMessage;
  suggestions: Product[];
}

export interface VisualSearchResult {
  /** Attributes the backend detected in the image (it currently returns none). */
  detected: string[];
  items: VisualSearchItem[];
}

export interface SeasonalResult {
  season: string;
  headline: string;
  items: Product[];
}

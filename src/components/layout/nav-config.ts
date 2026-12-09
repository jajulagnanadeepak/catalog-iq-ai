import { Camera, MessageCircle, Shirt, Sun, Wallet } from "lucide-react";

/** Store categories (the store catalogue's real category values). */
export const SHOP_CATEGORIES = [
  "Outerwear",
  "Tops",
  "Dresses",
  "Trousers",
  "Footwear",
  "Bags",
  "Accessories",
] as const;

/** Search params understood by /shop (validated there). */
export type ShopNavSearch = {
  category?: string;
  gender?: "men" | "women";
  department?: "clothing";
  onSale?: boolean;
};

/** The storefront category bar, in order. */
export const MAIN_NAV: { label: string; to: "/shop" | "/ai"; search?: ShopNavSearch }[] = [
  { label: "Shop all", to: "/shop" },
  { label: "Men", to: "/shop", search: { gender: "men" } },
  { label: "Women", to: "/shop", search: { gender: "women" } },
  { label: "Clothing", to: "/shop", search: { department: "clothing" } },
  { label: "Outerwear", to: "/shop", search: { category: "Outerwear" } },
  { label: "Tops", to: "/shop", search: { category: "Tops" } },
  { label: "Trousers", to: "/shop", search: { category: "Trousers" } },
  { label: "Footwear", to: "/shop", search: { category: "Footwear" } },
  { label: "Accessories", to: "/shop", search: { category: "Accessories" } },
  { label: "Bags", to: "/shop", search: { category: "Bags" } },
  { label: "AI Studio", to: "/ai" },
  { label: "Deals", to: "/shop", search: { onSale: true } },
];

export const AI_TOOLS = [
  {
    to: "/copilot",
    label: "Shopping Copilot",
    short: "Copilot",
    description: "Chat about what you need and get catalogue picks.",
    icon: MessageCircle,
  },
  {
    to: "/stylist",
    label: "AI Stylist",
    short: "Stylist",
    description: "Complete outfits for an occasion, style and budget.",
    icon: Shirt,
  },
  {
    to: "/visual-search",
    label: "Visual Search",
    short: "Visual search",
    description: "Upload a photo and find similar pieces.",
    icon: Camera,
  },
  {
    to: "/budget",
    label: "Budget Planner",
    short: "Budget",
    description: "Build the best basket within a fixed budget.",
    icon: Wallet,
  },
  {
    to: "/seasonal",
    label: "Seasonal Edit",
    short: "Seasonal",
    description: "Pieces chosen for spring, summer, autumn or winter.",
    icon: Sun,
  },
] as const;

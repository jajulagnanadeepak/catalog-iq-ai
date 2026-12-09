import { Camera, MessageCircle, Shirt, Sun, Wallet } from "lucide-react";

/** Store categories (the store catalogue's real category values). */
export const SHOP_CATEGORIES = [
  "Outerwear",
  "Tops",
  "Trousers",
  "Footwear",
  "Bags",
  "Swimwear",
] as const;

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

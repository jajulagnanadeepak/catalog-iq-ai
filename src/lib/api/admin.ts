/** Admin management API (WS-P5). Every call is re-authorised by the backend. */
import { apiClient } from "./client";

export const ADMIN_CATEGORIES = [
  "Outerwear",
  "Tops",
  "Dresses",
  "Trousers",
  "Footwear",
  "Bags",
  "Accessories",
  "Knitwear",
  "Swimwear",
] as const;

export interface AdminProduct {
  id: string;
  name: string;
  brand: string;
  category: string;
  price: number;
  original_price?: number | null;
  currency: string;
  description: string;
  gender?: "men" | "women" | "unisex";
  product_type?: string | null;
  colors?: string[];
  sizes?: string[];
  tags?: string[];
  specs?: Record<string, string>;
  in_stock?: boolean;
  archived?: boolean;
  image?: string;
  images?: string[];
  sku?: string;
  demo?: boolean;
  stock?: number | null;
}

export type ProductInput = Pick<
  AdminProduct,
  "name" | "brand" | "category" | "price" | "description" | "currency"
> & {
  original_price: number | null;
  gender: "men" | "women" | "unisex";
  product_type: string | null;
  colors: string[];
  sizes: string[];
  tags: string[];
  in_stock: boolean;
};

export interface AdminUser {
  id: string;
  email: string;
  full_name: string | null;
  role: "customer" | "admin";
  is_active: boolean;
  created_at: string | null;
  orders: number;
}

export interface AuditEntry {
  id: string;
  at: string;
  actor: string;
  actor_email?: string | null;
  action: string;
  target: string;
  detail?: Record<string, unknown> | null;
}

export interface AdminMetrics {
  products: { total: number; active: number; out_of_stock: number };
  users: { total: number; admins: number; suspended: number };
  orders: {
    total: number;
    by_status: Record<string, number>;
    demo: number;
    pending_fulfilment: number;
    returns_requested: number;
  };
  revenue: { currency: string; amount: number; orders: number }[];
  daily: { date: string; orders: number; revenue: number }[];
  days: number;
  categories: { category: string; units: number; revenue: number }[];
  top_products: { product_id: string; name: string; units: number }[];
  low_stock: { product_id: string; name: string | null; quantity: number }[];
}

export async function getAdminProducts(q?: string, status = "all"): Promise<AdminProduct[]> {
  return (
    await apiClient.get<AdminProduct[]>("/admin/products", {
      params: { status, ...(q ? { q } : {}) },
    })
  ).data;
}

export async function createProduct(body: ProductInput): Promise<AdminProduct> {
  return (await apiClient.post<AdminProduct>("/admin/products", body)).data;
}

export async function updateProduct(id: string, body: ProductInput): Promise<AdminProduct> {
  return (await apiClient.put<AdminProduct>(`/admin/products/${encodeURIComponent(id)}`, body))
    .data;
}

export async function archiveProduct(id: string, archived: boolean): Promise<AdminProduct> {
  return (
    await apiClient.post<AdminProduct>(`/admin/products/${encodeURIComponent(id)}/archive`, {
      archived,
    })
  ).data;
}

export async function uploadProductImage(id: string, file: File): Promise<AdminProduct> {
  const form = new FormData();
  form.append("image", file);
  return (
    await apiClient.post<AdminProduct>(`/admin/products/${encodeURIComponent(id)}/images`, form)
  ).data;
}

export async function setProductImages(id: string, images: string[]): Promise<AdminProduct> {
  return (
    await apiClient.put<AdminProduct>(`/admin/products/${encodeURIComponent(id)}/images`, {
      images,
    })
  ).data;
}

export async function getAdminUsers(params: {
  q?: string;
  role?: string;
  status?: string;
  page?: number;
}): Promise<{ items: AdminUser[]; total: number; page: number; page_size: number }> {
  return (await apiClient.get("/admin/users", { params })).data;
}

export async function updateAdminUser(
  id: string,
  body: { role?: "customer" | "admin"; is_active?: boolean },
): Promise<AdminUser> {
  return (await apiClient.patch<AdminUser>(`/admin/users/${encodeURIComponent(id)}`, body)).data;
}

export async function getAuditLog(action?: string): Promise<AuditEntry[]> {
  return (
    await apiClient.get<AuditEntry[]>("/admin/audit-log", {
      params: action ? { action } : {},
    })
  ).data;
}

export async function getAdminMetrics(days = 30): Promise<AdminMetrics> {
  return (await apiClient.get<AdminMetrics>("/admin/metrics", { params: { days } })).data;
}

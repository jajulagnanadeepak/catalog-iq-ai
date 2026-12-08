/**
 * Fake backend for tests: replaces the axios adapter of the real apiClient,
 * so requests go through the real services, interceptors and error mapping.
 */
import type { AxiosAdapter, AxiosRequestConfig, AxiosResponse } from "axios";
import { AxiosError } from "axios";
import { apiClient } from "@/lib/api/client";

type Reply = { status?: number; data?: unknown } | "network-error" | "pending";
type Handler = (req: {
  url: string;
  method: string;
  data: unknown;
  config: AxiosRequestConfig;
}) => Reply;

const routes = new Map<string, Handler>();
export const requests: { method: string; url: string; data: unknown; auth: string | undefined }[] =
  [];

export function resetApi() {
  routes.clear();
  requests.length = 0;
}

/** Register a reply for "METHOD /path" (path without the /api prefix). */
export function onApi(key: string, reply: Reply | Handler) {
  routes.set(key, typeof reply === "function" ? reply : () => reply);
}

function parse(data: unknown) {
  if (typeof data !== "string") return data;
  try {
    return JSON.parse(data);
  } catch {
    return data;
  }
}

const adapter: AxiosAdapter = async (config) => {
  const method = (config.method ?? "get").toUpperCase();
  const url = (config.url ?? "").split("?")[0]!;
  const data = parse(config.data);
  const headers = config.headers as Record<string, unknown> | undefined;
  requests.push({ method, url, data, auth: headers?.["Authorization"] as string | undefined });

  const handler = routes.get(`${method} ${url}`);
  const reply = handler
    ? handler({ url, method, data, config })
    : { status: 404, data: { detail: "Not Found" } };

  if (reply === "pending") return new Promise<AxiosResponse>(() => {});
  if (reply === "network-error") {
    throw new AxiosError("Network Error", "ERR_NETWORK", config as never);
  }
  const response: AxiosResponse = {
    data: reply.data ?? {},
    status: reply.status ?? 200,
    statusText: "",
    headers: {},
    config: config as never,
  };
  if (response.status >= 400) {
    throw new AxiosError(
      `Request failed with status code ${response.status}`,
      "ERR_BAD_RESPONSE",
      config as never,
      null,
      response,
    );
  }
  return response;
};

apiClient.defaults.adapter = adapter;

export function apiProduct(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    name: `Product ${id}`,
    brand: "Brand",
    category: "Dresses",
    description: "A real catalogue description",
    image: `https://img.test/${id}.jpg`,
    price: 49.99,
    currency: "USD",
    rating: 4.5,
    reviews: 12,
    in_stock: true,
    ...overrides,
  };
}

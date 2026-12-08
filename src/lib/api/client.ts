import axios from "axios";

/**
 * Central Axios instance for the CatalogIQ AI backend.
 * Base URL can be overridden with VITE_API_BASE_URL.
 */
export const apiClient = axios.create({
  baseURL: import.meta.env["VITE_API_BASE_URL"] ?? "/api",
  timeout: 15000,
  headers: { "Content-Type": "application/json" },
});

apiClient.interceptors.request.use((config) => {
  if (typeof window !== "undefined") {
    const token = window.localStorage.getItem("catalogiq.token");
    if (token) config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

const TOKEN_STORAGE_KEY = "catalogiq.token";

/** Dispatched on `window` when the backend rejects the stored token. */
export const SESSION_EXPIRED_EVENT = "catalogiq:session-expired";

/**
 * A 401 on a request that carried a token means the token is expired or
 * invalid: drop it and tell the auth context, so the UI does not stay
 * "logged in" while every call fails. Requests sent without a token (for
 * example a failed login) are left alone.
 */
apiClient.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    if (
      typeof window !== "undefined" &&
      axios.isAxiosError(error) &&
      error.response?.status === 401 &&
      error.config?.headers?.Authorization
    ) {
      window.localStorage.removeItem(TOKEN_STORAGE_KEY);
      window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
    }
    return Promise.reject(error);
  },
);

/**
 * Mock mode (VITE_USE_MOCKS=true) lets the UI be explored without a backend.
 * It is off unless that exact value is set, and a banner is shown on every
 * page while it is on (see DemoModeBanner).
 */
export const USE_MOCKS = import.meta.env["VITE_USE_MOCKS"] === "true";

/** True when the request never got an HTTP response (backend unreachable, timeout). */
export function isNetworkError(error: unknown): boolean {
  return axios.isAxiosError(error) && error.response === undefined;
}

/**
 * Run `request`. Only in mock mode, and only when the backend could not be
 * reached, return `fallback()` instead. Every other failure, including HTTP
 * errors such as 404 or 422, is rethrown so the page can show it.
 */
export async function requestWithFallback<T>(
  request: () => Promise<{ data: T }>,
  fallback: () => T | Promise<T>,
): Promise<T> {
  try {
    const { data } = await request();
    return data;
  } catch (error) {
    if (USE_MOCKS && isNetworkError(error)) {
      return fallback();
    }
    throw error;
  }
}

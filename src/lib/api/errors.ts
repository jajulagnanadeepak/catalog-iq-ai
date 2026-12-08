import axios from "axios";

/** The requested resource does not exist (HTTP 404, or not found in mock data). */
export class NotFoundError extends Error {
  constructor(message = "Not found.") {
    super(message);
    this.name = "NotFoundError";
  }
}

/** The backend answered, but not with the shape this client expects. */
export class InvalidResponseError extends Error {
  constructor(message = "The server returned an unexpected response.") {
    super(message);
    this.name = "InvalidResponseError";
  }
}

export function isHttpStatus(error: unknown, status: number): boolean {
  return axios.isAxiosError(error) && error.response?.status === status;
}

/**
 * A short, user-facing message for a failed API call.
 *
 * - Backend `detail` strings are shown as they are.
 * - FastAPI validation errors (a `detail` list) show the first message.
 * - No response at all means the backend could not be reached.
 * - Anything else uses `fallback`.
 */
export function getApiErrorMessage(error: unknown, fallback: string): string {
  if (axios.isAxiosError(error)) {
    if (error.response === undefined) {
      return "Could not reach the server. Check your connection and that the backend is running.";
    }

    const detail: unknown = (error.response.data as { detail?: unknown } | undefined)?.detail;

    if (typeof detail === "string" && detail.trim()) {
      return detail;
    }

    if (Array.isArray(detail)) {
      const first: unknown = detail[0];
      if (first && typeof first === "object" && "msg" in first) {
        const msg = (first as { msg?: unknown }).msg;
        if (typeof msg === "string" && msg.trim()) return msg;
      }
    }
  }

  return fallback;
}

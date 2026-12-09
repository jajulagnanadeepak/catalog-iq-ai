/** Maps an auth API error to a readable message. */
export function authErrorMessage(err: unknown, fallback: string): string {
  const e = err as {
    response?: { status?: number; data?: { detail?: string | Array<{ msg?: string }> } };
  };
  const detail = e.response?.data?.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail) && detail[0]?.msg) return detail[0].msg;
  if (!e.response) return "Could not reach the server. Please verify your connection.";
  return fallback;
}

import { describe, expect, it } from "vitest";
import { SECURITY_HEADERS, withSecurityHeaders } from "./server";

describe("SSR security headers (WS-J J-4)", () => {
  it("adds the baseline headers and keeps status, body and existing headers", async () => {
    const original = new Response("<html></html>", {
      status: 404,
      headers: { "content-type": "text/html", "Referrer-Policy": "no-referrer" },
    });
    const response = withSecurityHeaders(original);
    expect(response.status).toBe(404);
    expect(await response.text()).toBe("<html></html>");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("Permissions-Policy")).toBe(SECURITY_HEADERS["Permissions-Policy"]);
    expect(response.headers.get("Referrer-Policy")).toBe("no-referrer");
    expect(response.headers.get("X-Frame-Options")).toBeNull(); // Lovable preview iframe
  });
});

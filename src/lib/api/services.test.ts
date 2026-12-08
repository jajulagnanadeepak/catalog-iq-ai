import { describe, expect, it } from "vitest";
import { apiProduct, onApi, requests } from "@/test/api";
import { NotFoundError, getApiErrorMessage } from "./errors";
import { logoutUser, loginUser, getToken } from "./auth";
import { getProduct, getProducts, mapApiProduct, postSearch, getSeasonal } from "./services";
import { SESSION_EXPIRED_EVENT } from "./client";

describe("mapApiProduct", () => {
  it("maps backend fields without inventing data", () => {
    const p = mapApiProduct({
      _id: "a1",
      title: "Coat",
      price: 120,
      in_stock: false,
      colour: "navy",
    });
    expect(p).toMatchObject({
      id: "a1",
      name: "Coat",
      price: 120,
      inStock: false,
      category: "Uncategorized",
    });
    expect(p?.rating).toBe(0);
    expect(p?.reviews).toBe(0);
  });

  it("unwraps nested search results", () => {
    expect(
      mapApiProduct({ rank: 1, product: { article_id: "9", prod_name: "Tee" } }),
    ).toMatchObject({
      id: "9",
      name: "Tee",
    });
  });

  it("rejects entries without id or name", () => {
    expect(mapApiProduct({ name: "No id" })).toBeNull();
    expect(mapApiProduct({ id: "1" })).toBeNull();
    expect(mapApiProduct("nope")).toBeNull();
  });
});

describe("API calls", () => {
  it("getProduct throws NotFoundError on 404 (never substitutes)", async () => {
    onApi("GET /products/missing", { status: 404, data: { detail: "Product not found" } });
    await expect(getProduct("missing")).rejects.toBeInstanceOf(NotFoundError);
  });

  it("getProducts rethrows network errors outside mock mode", async () => {
    onApi("GET /products", "network-error");
    await expect(getProducts()).rejects.toThrow();
  });

  it("postSearch maps products and skips invalid ones", async () => {
    onApi("POST /semantic-search", {
      data: {
        intent: { intent: "semantic_search" },
        products: [{ product: apiProduct("1") }, { product: { name: "no id" } }],
        count: 2,
      },
    });
    const result = await postSearch({ query: "dress" });
    expect(result.items.map((p) => p.id)).toEqual(["1"]);
  });

  it("getSeasonal rejects malformed responses", async () => {
    onApi("GET /seasonal", { data: { nope: true } });
    await expect(getSeasonal("winter")).rejects.toThrow(/expected format/);
  });

  it("error messages: backend detail, validation list, network", () => {
    const make = (response?: unknown) =>
      Object.assign(new Error("x"), { isAxiosError: true, response });
    expect(getApiErrorMessage(make({ status: 400, data: { detail: "Bad thing" } }), "f")).toBe(
      "Bad thing",
    );
    expect(
      getApiErrorMessage(make({ status: 422, data: { detail: [{ msg: "Field required" }] } }), "f"),
    ).toBe("Field required");
    expect(getApiErrorMessage(make(undefined), "f")).toMatch(/Could not reach the server/);
    expect(getApiErrorMessage(new Error("other"), "fallback")).toBe("fallback");
  });
});

describe("auth", () => {
  it("stores the token on login and sends it afterwards", async () => {
    onApi("POST /auth/login", { data: { access_token: "tok" } });
    onApi("GET /products", { data: [] });
    await loginUser({ email: "a@b.co", password: "x" });
    expect(getToken()).toBe("tok");
    await getProducts();
    expect(requests.at(-1)?.auth).toBe("Bearer tok");
  });

  it("logout revokes server-side and always clears the local token", async () => {
    window.localStorage.setItem("catalogiq.token", "tok");
    onApi("POST /auth/logout", "network-error");
    await logoutUser();
    expect(requests.map((r) => r.url)).toContain("/auth/logout");
    expect(getToken()).toBeNull();
  });

  it("a 401 on an authenticated request clears the token and signals expiry", async () => {
    window.localStorage.setItem("catalogiq.token", "old");
    onApi("GET /products", { status: 401, data: { detail: "Not authenticated" } });
    let fired = false;
    window.addEventListener(SESSION_EXPIRED_EVENT, () => (fired = true), { once: true });
    await expect(getProducts()).rejects.toThrow();
    expect(getToken()).toBeNull();
    expect(fired).toBe(true);
  });
});

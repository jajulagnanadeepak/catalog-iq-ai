import { expect, test } from "@playwright/test";

import { gotoReady, pickProduct } from "./helpers";

test.describe("storefront (real API, desktop + mobile)", () => {
  test("home renders with no console errors and no horizontal overflow", async ({ page }) => {
    const errors: string[] = [];
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push(e.message));
    await gotoReady(page, "/");
    await expect(page.locator("h1").first()).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
    expect(errors).toEqual([]);
  });

  test("shop lists real products and opens a product page", async ({ page, request }) => {
    const p = await pickProduct(request);
    await gotoReady(page, "/shop");
    await expect(page.getByRole("link", { name: new RegExp(p.name) }).first()).toBeVisible();
    await gotoReady(page, `/product/${p.id}`);
    await expect(page.getByRole("heading", { level: 2, name: p.name })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add to cart" })).toBeVisible();
  });

  test("semantic search returns results and declines out-of-catalogue queries", async ({
    page,
  }) => {
    await gotoReady(page, "/search?q=warm%20winter%20coat");
    await expect(page.getByText(/result/i).first()).toBeVisible();
    await gotoReady(page, "/search?q=laptop%20charger");
    await expect(page.getByText(/don.t sell/i).first()).toBeVisible();
  });

  test("unknown routes show the 404 page", async ({ page }) => {
    const res = await gotoReady(page, "/definitely-not-a-page");
    expect(res?.status()).toBe(404);
  });
});

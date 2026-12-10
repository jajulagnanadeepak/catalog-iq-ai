import { expect, type APIRequestContext, type Page } from "@playwright/test";

export const API = process.env.E2E_API_URL ?? "http://localhost:8000/api";
export const PASSWORD = "StrongPassword123!";

export function testEmail() {
  return `pw-e2e-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}@example.com`;
}

/** Sign up through the real UI; returns the stored access token. */
export async function signUp(page: Page, email: string) {
  await gotoReady(page, "/signup");
  await page.getByLabel("Full name").fill("Playwright Shopper");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page
    .locator("form")
    .getByRole("button", { name: /create|sign up/i })
    .click();
  await expect(page).not.toHaveURL(/\/signup/);
  const token = await page.evaluate(() => window.localStorage.getItem("catalogiq.token"));
  expect(token, "signup should store a session token").toBeTruthy();
  return token as string;
}

/** A purchasable store product with its first colour/size, from the live API. */
export async function pickProduct(request: APIRequestContext) {
  const res = await request.get(`${API}/products`, { params: { pageSize: 24, inStock: "true" } });
  expect(res.ok()).toBeTruthy();
  const items = (await res.json()).items as {
    id: string;
    name: string;
    in_stock?: boolean;
    colors?: string[];
    sizes?: string[];
  }[];
  const p = items.find((x) => x.in_stock !== false);
  expect(p, "the catalogue needs at least one in-stock product").toBeTruthy();
  return p!;
}

/**
 * Navigate and wait until React has hydrated the server-rendered page:
 * typing into SSR markup before hydration is lost (the dev server is slow).
 */
export async function gotoReady(page: Page, url: string) {
  const res = await page.goto(url);
  await page.waitForLoadState("networkidle");
  await page.waitForFunction(() => document.readyState === "complete");
  return res;
}

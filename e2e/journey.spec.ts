import { expect, test } from "@playwright/test";

import { gotoReady, API, pickProduct, signUp, testEmail } from "./helpers";

test("signup → add to cart → demo checkout → order, invoice, cancel; admin is forbidden", async ({
  page,
  request,
}) => {
  const p = await pickProduct(request);
  const token = await signUp(page, testEmail());

  // Product page: variant validation, then add to cart.
  await gotoReady(page, `/product/${p.id}`);
  if ((p.sizes?.length ?? 0) > 1) {
    await page.getByRole("button", { name: "Add to cart" }).click();
    await expect(page.getByText("Choose a size.")).toBeVisible();
  }
  if (p.colors?.length)
    await page.getByRole("radiogroup", { name: "Colour" }).getByRole("radio").first().click();
  if (p.sizes?.length)
    await page.getByRole("radiogroup", { name: "Size" }).getByRole("radio").first().click();
  await page.getByRole("button", { name: "Add to cart" }).click();

  await gotoReady(page, "/cart");
  await expect(page.getByText(p.name).first()).toBeVisible();

  // Shipping address via the API (the address form has its own unit tests).
  const addr = await request.post(`${API}/account/addresses`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      full_name: "Playwright Shopper",
      phone: "+919876543210",
      line1: "12 Test Street",
      city: "Pune",
      state: "MH",
      postal_code: "411001",
    },
  });
  expect(addr.status()).toBe(201);

  await gotoReady(page, "/checkout");
  await expect(page.getByText("12 Test Street").first()).toBeVisible();
  // No Razorpay keys locally: the page must say so rather than fake a payment.
  await page.getByRole("radio", { name: /Demo order/ }).check();
  await page.getByRole("button", { name: "Place demo order" }).click();

  await expect(page).toHaveURL(/\/order\//);
  await expect(page.getByText(/No payment was taken/i).first()).toBeVisible();
  await expect(page.getByText(p.name).first()).toBeVisible();

  // Invoice
  await page.getByRole("link", { name: /Order summary/i }).click();
  await expect(page).toHaveURL(/\/invoice$/);
  await expect(page.getByText(p.name).first()).toBeVisible();
  await page.goBack();

  // Cancel with confirmation
  await page.getByRole("button", { name: "Cancel order" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Cancel order" }).click();
  await expect(dialog.getByText("Please tell us briefly why.")).toBeVisible(); // reason is required
  await dialog.getByLabel("Reason").fill("Ordered by mistake");
  await dialog.getByRole("button", { name: "Cancel order" }).click();
  await expect(page.getByText(/cancelled/i).first()).toBeVisible();

  // Order history
  await gotoReady(page, "/orders");
  await expect(page.getByText(/cancelled/i).first()).toBeVisible();

  // A customer must not get into the admin area (and the API refuses too).
  await gotoReady(page, "/admin");
  await expect(page.getByText("Admin access required")).toBeVisible();
  const forbidden = await request.get(`${API}/admin/metrics`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(forbidden.status()).toBe(403);
});

test("copilot answers small talk honestly and finds products for a real request", async ({
  page,
}) => {
  await gotoReady(page, "/copilot");
  const input = page.getByLabel("Message the copilot");
  await input.fill("hello");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText(/shopping assistant for this store/i)).toBeVisible();
  await input.fill("warm winter coat under $400");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("log").getByRole("link").first()).toBeVisible({ timeout: 60_000 });
});

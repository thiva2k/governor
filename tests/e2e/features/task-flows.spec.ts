import { expect, test } from "@playwright/test";

test("authenticated financial controls expose real mobile paths", async ({ page }) => {
  await page.goto("/dashboard");

  await expect(page.getByRole("heading", { name: "Safe to spend" })).toBeVisible();
  await page.getByRole("link", { name: "Add transaction" }).click();
  await expect(page.getByRole("heading", { name: "Add record" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Impulse Purchase" })).toHaveAttribute("href", "/impulse");
});

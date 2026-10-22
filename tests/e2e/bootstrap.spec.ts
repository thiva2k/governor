import { expect, test } from "@playwright/test";

test("smoke: homepage renders", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Your money. Under command." })).toBeVisible();
});

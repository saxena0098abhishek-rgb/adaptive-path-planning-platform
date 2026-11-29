import { test, expect } from "@playwright/test";

test("landing to dashboard navigation", async ({ page }) => {
  await page.goto("http://localhost:3000/");
  await page.getByRole("link", { name: "Open Dashboard" }).click();
  await expect(page.getByRole("heading", { name: "Main Dashboard" })).toBeVisible();
});

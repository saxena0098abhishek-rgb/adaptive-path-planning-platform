import { test, expect } from "@playwright/test";

test("landing links into the dashboard", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Open Dashboard" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("heading", { name: /Navigation Operations|Dashboard/i }).first()).toBeVisible();
});

test("road image inspection page explains model status honestly", async ({ page }) => {
  await page.goto("/ai-detection");
  await expect(page.getByRole("heading", { name: "Road Image Inspection" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Live camera detection" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start Camera" })).toBeVisible();
});

test("laboratory exposes deterministic scenario controls", async ({ page }) => {
  await page.goto("/lab");
  await expect(page.getByRole("heading", { name: "Autonomous Driving Laboratory" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Generate simulation run" })).toBeVisible();
  await expect(page.getByText(/synthetic scenario/i).first()).toBeVisible();
});

test("mobile menu exposes all primary routes", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Open menu" }).click();
  await expect(page.getByRole("link", { name: "AI Detection" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Autonomous Lab" })).toBeVisible();
});

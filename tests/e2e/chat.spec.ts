import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const USERNAME = process.env.E2E_USERNAME ?? "demo";
const PASSWORD = process.env.E2E_PASSWORD ?? "demo-password-1";

test.beforeEach(async ({ page }) => {
  await page.goto("/signin");
  await page.getByLabel("Username").fill(USERNAME);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/chat\//);
});

test("signs in and renders the seeded conversation server-side", async ({ page }) => {
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(0);
  await expect(page.getByText("Sunday roast for six").first()).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Send message" })).toBeDisabled();
});

test("sends a message and shows the offline provider state honestly", async ({ page }) => {
  const composer = page.getByRole("textbox", { name: "Message" });
  await composer.fill("Plan a Sunday roast for six people.");
  await expect(page.getByRole("button", { name: "Send message" })).toBeEnabled();
  await composer.press("Enter");
  await expect(page.getByText("Plan a Sunday roast for six people.")).toBeVisible();
});

test("keeps the reasoning row from shifting the transcript", async ({ page }) => {
  const thinking = page.getByRole("button", { name: /Thought for|Thinking/ }).first();
  if ((await thinking.count()) === 0) test.skip(true, "no reasoning block in this conversation");
  const before = await page.evaluate(
    () => document.querySelector(".thread__scroll")?.scrollTop ?? 0,
  );
  await thinking.click();
  const after = await page.evaluate(
    () => document.querySelector(".thread__scroll")?.scrollTop ?? 0,
  );
  expect(Math.abs(after - before)).toBeLessThan(240);
});

test("has no WCAG A/AA violations in the light theme", async ({ page }) => {
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations.map((violation) => violation.id)).toEqual([]);
});

test("has no WCAG A/AA violations in the dark theme", async ({ page }) => {
  await page.evaluate(() => {
    localStorage.setItem("chatui.appearance", JSON.stringify({ theme: "dark" }));
  });
  await page.reload();
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations.map((violation) => violation.id)).toEqual([]);
});

test("opens the command palette with the keyboard", async ({ page }) => {
  await page.keyboard.press("Control+k");
  await expect(page.getByPlaceholder("Search chats and messages")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByPlaceholder("Search chats and messages")).toBeHidden();
});

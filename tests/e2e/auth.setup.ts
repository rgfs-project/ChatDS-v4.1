import { expect, test as setup } from "@playwright/test";

const USERNAME = process.env.E2E_USERNAME ?? "demo";
const PASSWORD = process.env.E2E_PASSWORD ?? "demo-password-1";
export const STATE_PATH = "tests/e2e/.auth/state.json";

setup("signs in through the form once and keeps the session", async ({ page }) => {
  await page.goto("/signin");
  await page.getByLabel("Username").fill(USERNAME);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/chat\//);
  await page.waitForSelector("html[data-hydrated='true']");
  await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
  await page.context().storageState({ path: STATE_PATH });
});

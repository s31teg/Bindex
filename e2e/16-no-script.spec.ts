import { e2eEnv, OWNER_USERNAME } from "./support/env";
import { expect, test } from "./support/test";

/**
 * Sign-in works with JavaScript switched off: the form is on the page and a
 * plain form post signs in and reaches the app.
 */
test("sign-in works with JavaScript off", async ({ app, browser, baseURL }) => {
  // The account exists (an earlier spec made it, or this one does).
  await app.signIn("/inventory");

  const context = await browser.newContext({
    baseURL,
    javaScriptEnabled: false,
  });
  try {
    const page = await context.newPage();
    await page.goto("/login?next=%2Finventory");
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await expect(page.getByLabel("Username")).toBeVisible();
    await page.getByLabel("Username").fill(OWNER_USERNAME);
    await page.getByLabel("Password").fill(e2eEnv("E2E_OWNER_PASSWORD"));
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL((url) => url.pathname.startsWith("/inventory"));
    await expect(
      page.getByRole("heading", { name: "Inventory", level: 1 }).first(),
    ).toBeVisible();
  } finally {
    await context.close();
  }
});

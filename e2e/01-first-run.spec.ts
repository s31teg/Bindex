import { entriesOf } from "./support/back";
import { e2eEnv, OWNER_USERNAME } from "./support/env";
import { expect, test } from "./support/test";

/**
 * Flow 1. The first run is real: the setup code comes from the server's
 * output (global setup read it), and the account is created through /setup.
 */
test("first run: setup, sign out, sign in, return to the address", async ({
  app,
  page,
}) => {
  const password = e2eEnv("E2E_OWNER_PASSWORD");

  // A signed-out visitor to an address is sent to set up while no account exists.
  await app.visit("/inventory");
  await expect(page).toHaveURL(/\/setup$/);
  await expect(
    page.getByRole("heading", { name: "Set up Bindex" }),
  ).toBeVisible();

  // A wrong code is refused and creates nothing.
  await page.getByLabel("Setup code").fill("AAAA-AAAA");
  await page.getByLabel("Username").fill(OWNER_USERNAME);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Confirm password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Wrong or expired setup code")).toBeVisible();
  await expect(page).toHaveURL(/\/setup$/);

  // The right code creates the owner account and lands in the app.
  await page.getByLabel("Setup code").fill(e2eEnv("E2E_SETUP_CODE"));
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Confirm password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/inventory$/);
  await expect(
    page.getByRole("heading", { name: "Inventory", level: 1 }),
  ).toBeVisible();
  await app.check();
  // The setup page was replaced by the app: it is not left behind in the history.
  expect(
    (await entriesOf(page)).urls.filter((url) => url.startsWith("/setup")),
  ).toEqual([]);

  // Sign out (More, then Sign out on a phone).
  await page.getByRole("link", { name: "More" }).click();
  await expect(page).toHaveURL(/\/more$/);
  await app.hydrated();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();

  // An address opened while signed out comes back after sign-in.
  await app.visit("/inventory?filter=tools");
  await expect(page).toHaveURL(/\/login\?next=%2Finventory%3Ffilter%3Dtools$/);

  // A wrong password shows the neutral message and nothing else about the account.
  await page.getByLabel("Username").fill(OWNER_USERNAME);
  await page.getByLabel("Password").fill("not-the-password-1");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Wrong username or password.")).toBeVisible();
  await expect(page).toHaveURL(/\/login/);

  // The right password signs in and returns to the address that was asked for.
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/inventory\?filter=tools$/);
  await expect(
    page.getByRole("heading", { name: "Inventory", level: 1 }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Tools" })).toHaveAttribute(
    "aria-current",
    /.*/,
  );
  // The sign-in page that was asked for with an address was replaced by that address.
  expect(
    (await entriesOf(page)).urls.filter((url) =>
      url.startsWith("/login?next="),
    ),
  ).toEqual([]);
});

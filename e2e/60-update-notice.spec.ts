import type { Page } from "@playwright/test";
import {
  cell,
  createBox,
  createItem,
  createPlace,
  ensurePrinter,
  tag,
} from "./support/data";
import { e2eEnv } from "./support/env";
import { fakePrinter } from "./support/printer-control";
import { expect, test } from "./support/test";

/**
 * Flow 60: the notice that says the page is out of date or signed out.
 *
 * - Normal case: nothing shows, and the page holds the build id /api/health
 *   reports.
 * - A server action answered "not found" (what the server says to a page from
 *   before an update): "Bindex was updated", Not now closes it, Reload reloads.
 * - /api/health reporting another build, when the page comes back to the front:
 *   the same notice.
 * - /api/health answering with a redirect to another origin (a sign-in proxy):
 *   "Sign in again"; it clears when health answers normally again.
 * - Both forms at 320 px: buttons at least 44 px tall, nothing cut.
 * - A button whose screen does not catch the failure (the "−1" quick amount on
 *   an item page): the error page's update screen says "Bindex was updated"
 *   once, with one Reload, and the dialog does not open over it.
 *
 * The answers are made up with page.route; a check is started by dispatching
 * the event the browser sends when a page becomes visible. The 15 seconds
 * between checks are passed with the page's fake clock.
 */

const UPDATED = "Bindex was updated";
const SIGNED_OUT = "Sign in again";

type App = Parameters<Parameters<typeof test>[2]>[0]["app"];

const mount = (page: Page) => page.locator("[data-freshness]");

/** What the server answers to a server action it does not know (action-handler.js, handleUnrecognizedAction). */
async function answerActionNotFound(page: Page, prefix = "/places/") {
  await page.route(
    (url) => url.pathname.startsWith(prefix),
    async (route) => {
      if (
        route.request().method() === "POST" &&
        route.request().headers()["next-action"] !== undefined
      ) {
        await route.fulfill({
          status: 409,
          headers: {
            "x-nextjs-action-not-found": "1",
            "content-type": "text/plain",
          },
          body: "Server Action unavailable.",
        });
        return;
      }
      await route.fallback();
    },
  );
}

async function healthSays(
  page: Page,
  answer: "another-build" | "sign-in-redirect" | "normal",
) {
  await page.unroute("**/api/health");
  if (answer === "normal") return;
  await page.route("**/api/health", async (route) => {
    if (answer === "another-build") {
      await route.fulfill({
        json: {
          status: "ok",
          version: "0.0.0",
          db: "up",
          build: "a-build-from-another-deployment",
        },
        headers: { "cache-control": "no-store" },
      });
    } else {
      await route.fulfill({
        status: 302,
        headers: { location: "https://sign-in.example.com/login" },
      });
    }
  });
}

/** The page comes back to the front, as the browser says it. */
async function becomeVisible(page: Page) {
  await page.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

async function arrange(app: App) {
  await app.signIn("/inventory");
  await ensurePrinter(app.api, Number(e2eEnv("E2E_PRINTER_PORT")));
  await fakePrinter.setMode("online");
  const room = await createPlace(app.api, {
    kind: "room",
    name: `Room ${tag()}`,
  });
  const box = await createBox(app.api, {
    name: "Box 60",
    rows: 2,
    cols: 2,
    parentId: room.id,
  });
  await createItem(app.api, {
    name: "Notice insert",
    spec: "M3 x 5",
    placement: { locationId: cell(box, "A1").id, quantity: 12 },
  });
  return box;
}

/** The measures of the open notice: its buttons and whether anything is cut. */
async function measure(page: Page) {
  return page.evaluate(() => {
    const dialog = document.querySelector<HTMLElement>("dialog[open]");
    if (!dialog) return null;
    const box = dialog.getBoundingClientRect();
    return {
      left: Math.round(box.left),
      right: Math.round(box.right),
      viewport: document.documentElement.clientWidth,
      dialogCutSideways: dialog.scrollWidth > dialog.clientWidth,
      dialogCutDown: dialog.scrollHeight > dialog.clientHeight,
      buttons: [...dialog.querySelectorAll<HTMLElement>("button")].map(
        (button) => ({
          name: (button.textContent ?? "").trim(),
          width: Math.round(button.getBoundingClientRect().width),
          height: Math.round(button.getBoundingClientRect().height),
          cut: button.scrollWidth > button.clientWidth,
        }),
      ),
    };
  });
}

test("normal case: no notice, and the page holds the build id the server reports", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const held = await mount(page).getAttribute("data-build-id");
  const health = await app.api.get<{ build: string | null }>("/api/health");
  expect(held).toBeTruthy();
  expect(health.build).toBe(held);
  await expect(mount(page)).toHaveAttribute("data-notice", "none");
  // The mount point takes no room of its own.
  expect(await mount(page).evaluate((el) => getComputedStyle(el).display)).toBe(
    "contents",
  );
  // A check that finds nothing wrong shows nothing.
  await becomeVisible(page);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("a server action the server does not know: the notice appears, Not now closes it, Reload reloads", async ({
  app,
  page,
}) => {
  // The page logs the refused call, which is what this test causes on purpose.
  app.allowConsoleError(/409|Server Action|unavailable|not found/i);
  await page.clock.install();
  const box = await arrange(app);
  await answerActionNotFound(page);
  await page.goto(`/places/${box.box.code}?cell=A1`);
  await app.hydrated();
  await page.evaluate(() => {
    (window as unknown as { __before: boolean }).__before = true;
  });
  await page
    .getByRole("button", { name: /^Print label for Notice insert/ })
    .click();

  const notice = page.getByRole("dialog", { name: UPDATED });
  await expect(notice).toBeVisible();
  await expect(notice).toContainText("This page is from before the update");
  await expect(mount(page)).toHaveAttribute("data-notice", "updated");

  await notice.getByRole("button", { name: "Not now" }).click();
  await expect(page.getByRole("dialog", { name: UPDATED })).toHaveCount(0);

  // Not now keeps it away until another action is refused, and not within 30
  // seconds of the last time it was shown.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.clock.fastForward(31_000);
  await page
    .getByRole("button", { name: /^Print label for Notice insert/ })
    .click();
  const again = page.getByRole("dialog", { name: UPDATED });
  await expect(again).toBeVisible();
  await Promise.all([
    page.waitForEvent("load"),
    again.getByRole("button", { name: "Reload" }).click(),
  ]);
  await app.hydrated();
  expect(
    await page.evaluate(
      () => (window as unknown as { __before?: boolean }).__before,
    ),
  ).toBeUndefined();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(mount(page)).toHaveAttribute("data-notice", "none");
});

test("a health check that reports another build, when the page is shown again: the updated notice", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  await healthSays(page, "another-build");
  await becomeVisible(page);
  const notice = page.getByRole("dialog", { name: UPDATED });
  await expect(notice).toBeVisible();
  await expect(notice.getByRole("button", { name: "Reload" })).toBeVisible();
  await notice.getByRole("button", { name: "Not now" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("a health check that is redirected to another origin: Sign in again, cleared once health answers normally", async ({
  app,
  page,
}) => {
  await page.clock.install();
  await app.signIn("/inventory");
  await healthSays(page, "sign-in-redirect");
  await becomeVisible(page);
  const notice = page.getByRole("dialog", { name: SIGNED_OUT });
  await expect(notice).toBeVisible();
  await expect(notice).toContainText("has signed you out");
  await expect(mount(page)).toHaveAttribute("data-notice", "signed-out");

  // The person signed in again in another tab: health answers normally, and
  // the page, shown again after the pause between checks, takes the notice away.
  await healthSays(page, "normal");
  await page.clock.fastForward(16_000);
  await becomeVisible(page);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(mount(page)).toHaveAttribute("data-notice", "none");
});

test("320 px: both notices keep their buttons at 44 px or more and cut nothing", async ({
  app,
  page,
}) => {
  await page.clock.install();
  await page.setViewportSize({ width: 320, height: 640 });
  await app.signIn("/inventory");

  await healthSays(page, "another-build");
  await becomeVisible(page);
  await expect(page.getByRole("dialog", { name: UPDATED })).toBeVisible();
  const updated = await measure(page);
  await page.getByRole("button", { name: "Not now" }).click();

  await healthSays(page, "sign-in-redirect");
  await page.clock.fastForward(16_000);
  await becomeVisible(page);
  await expect(page.getByRole("dialog", { name: SIGNED_OUT })).toBeVisible();
  const signedOut = await measure(page);

  for (const shown of [updated, signedOut]) {
    expect(shown).not.toBeNull();
    if (!shown) continue;
    expect(shown.left).toBeGreaterThanOrEqual(0);
    expect(shown.right).toBeLessThanOrEqual(shown.viewport);
    expect(shown.dialogCutSideways).toBe(false);
    expect(shown.dialogCutDown).toBe(false);
    expect(shown.buttons.map((b) => b.name).sort()).toEqual([
      "Not now",
      "Reload",
    ]);
    for (const button of shown.buttons) {
      expect(button.height, `${button.name} height`).toBeGreaterThanOrEqual(44);
      expect(button.width, `${button.name} width`).toBeGreaterThanOrEqual(44);
      expect(button.cut, `${button.name} is cut`).toBe(false);
    }
  }
});

test("the item page's -1 answered as an unknown action: the update screen says it once, with one Reload, and Reload works", async ({
  app,
  page,
}) => {
  app.allowConsoleError(
    /409|Server Action|unavailable|not found|unrecognized/i,
  );
  await app.signIn("/inventory");
  const room = await createPlace(app.api, {
    kind: "room",
    name: `Room ${tag()}`,
  });
  const box = await createBox(app.api, {
    name: "Box 60b",
    rows: 2,
    cols: 2,
    parentId: room.id,
  });
  const item = await createItem(app.api, {
    name: "Update screen insert",
    spec: "M3 x 6",
    placement: { locationId: cell(box, "A1").id, quantity: 12 },
  });
  await answerActionNotFound(page, "/i/");
  await page.goto(`/i/${item.code}`);
  await app.hydrated();
  await page.evaluate(() => {
    (window as unknown as { __before: boolean }).__before = true;
  });

  await page.getByRole("button", { name: "−1", exact: true }).click();

  // The error page replaced the item page and says it, once.
  const reload = page.getByRole("button", { name: "Reload" });
  await expect(reload).toBeVisible();
  await expect(page.getByText(UPDATED, { exact: true })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Reload" })).toHaveCount(1);
  // The dialog stays shut, now and a moment later.
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(mount(page)).toHaveAttribute("data-notice", "none");
  await page.waitForTimeout(500);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText(UPDATED, { exact: true })).toHaveCount(1);

  await Promise.all([page.waitForEvent("load"), reload.click()]);
  await app.hydrated();
  expect(
    await page.evaluate(
      () => (window as unknown as { __before?: boolean }).__before,
    ),
  ).toBeUndefined();
  await expect(page.getByText(UPDATED)).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "−1", exact: true }),
  ).toBeVisible();
});

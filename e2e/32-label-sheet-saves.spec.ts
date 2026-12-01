import type { Page, Request, Response } from "@playwright/test";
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
import { changeCookiesWhileQuiet, trackRequests } from "./support/quiet-page";
import { setAfterPrint } from "./support/settings";
import { expect, test } from "./support/test";

/**
 * Flow 32: the label sheet of a compartment's item, and what its server
 * actions cost.
 *
 * - A bag quantity is never lost: a value typed while a save runs is saved
 *   when it ends, a value typed just before the sheet closes is saved, and
 *   Print label prints the latest typed value (A1).
 * - The sheet says why a load failed, links to sign in when the session is
 *   gone, and keeps focus inside after Try again (A2).
 * - A read-only action does not make Next render the page again; a write
 *   still does; the session cookie still slides on a page load (A3).
 */

const NAME = "Heat-set insert";
const SPEC = "M3 x 5 x 4";
const SHOWN = "M3×5×4";
const BAG = "In a bag: print quantity on label";

type Arranged = Awaited<ReturnType<typeof arrange>>;

async function arrange(app: Parameters<Parameters<typeof test>[2]>[0]["app"]) {
  await app.signIn("/inventory");
  // The sheet stays open after a print, so the steps below can look at what it
  // says; the last tests of this file try the default (close).
  await setAfterPrint(app.page, "stay");
  await ensurePrinter(app.api, Number(e2eEnv("E2E_PRINTER_PORT")));
  await fakePrinter.setMode("online");
  const room = await createPlace(app.api, {
    kind: "room",
    name: `Room ${tag()}`,
  });
  const box = await createBox(app.api, {
    name: "Box 02",
    rows: 4,
    cols: 6,
    parentId: room.id,
  });
  const insert = await createItem(app.api, {
    name: NAME,
    spec: SPEC,
    placement: { locationId: cell(box, "B2").id, quantity: 132 },
  });
  return { box, insert };
}

const openButton = (page: Page) =>
  page.getByRole("button", { name: `Print label for ${NAME} ${SHOWN}` });

async function openSheet(page: Page, arranged: Arranged) {
  await page.goto(`/places/${arranged.box.box.code}?cell=B2`);
  await openButton(page).click();
  const sheet = page.getByRole("dialog", { name: "Part label" });
  await expect(sheet.getByRole("switch", { name: BAG })).toBeVisible();
  return sheet;
}

const preview = (sheet: ReturnType<Page["getByRole"]>) =>
  sheet.getByRole("img", { name: /^Label:/ });

/** The server action calls: Next marks each with a Next-Action header. */
const isAction = (request: Request) =>
  request.method() === "POST" && request.headers()["next-action"] !== undefined;

/** The bag quantity a save request carries, or null when it is not a save. */
const savedQty = (request: Request): number | null | undefined => {
  const match = /"labelQty":(\d+|null)\}/.exec(request.postData() ?? "");
  return match ? (match[1] === "null" ? null : Number(match[1])) : undefined;
};

async function labelQtyOf(
  app: Parameters<Parameters<typeof test>[2]>[0]["app"],
  id: string,
) {
  return (await app.api.get<{ labelQty: number | null }>(`/api/v1/items/${id}`))
    .labelQty;
}

/**
 * Holds the first save of `qty` until `release()`, so the test can type while
 * a save is running. `held()` says the request has arrived.
 */
async function holdSave(page: Page, qty: number) {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let held = false;
  await page.route("**/places/**", async (route) => {
    const request = route.request();
    if (!held && isAction(request) && savedQty(request) === qty) {
      held = true;
      await gate;
    }
    await route.continue();
  });
  return { release, held: () => held };
}

test("a quantity typed while a save runs is saved when it ends", async ({
  app,
  page,
}) => {
  const arranged = await arrange(app);
  const sheet = await openSheet(page, arranged);
  await sheet.getByRole("switch", { name: BAG }).click();
  const field = sheet.getByRole("textbox", { name: "Pieces in the bag" });
  const hold = await holdSave(page, 2);

  await field.fill("2");
  await expect.poll(hold.held).toBe(true); // the save of 2 is running
  await field.fill("20"); // 0 typed to make 20, while it runs
  hold.release();

  await expect(
    sheet
      .getByRole("status")
      .filter({ hasText: "Saved. The label shows 20 pcs." }),
  ).toBeVisible();
  await expect(field).toHaveValue("20");
  await expect(preview(sheet)).toHaveAttribute("alt", /20 PCS/);
  expect(await labelQtyOf(app, arranged.insert.id)).toBe(20);
});

test("Print label prints the latest typed quantity, and the notes say what was saved", async ({
  app,
  page,
}) => {
  const arranged = await arrange(app);
  const sheet = await openSheet(page, arranged);
  await sheet.getByRole("switch", { name: BAG }).click();
  const field = sheet.getByRole("textbox", { name: "Pieces in the bag" });
  const hold = await holdSave(page, 2);

  await field.fill("2");
  await expect.poll(hold.held).toBe(true);
  await field.fill("20");
  await fakePrinter.clearJobs();
  await sheet.getByRole("button", { name: "Print label", exact: true }).click();
  hold.release();

  await expect(
    sheet
      .getByRole("status")
      .filter({ hasText: /Label sent to Workshop Zebra/ }),
  ).toBeVisible();
  await expect
    .poll(async () => (await fakePrinter.snapshot()).labels.length)
    .toBe(1);
  const label = (await fakePrinter.snapshot()).labels[0] as string;
  expect(label).toContain("20 PCS");
  expect(label).not.toMatch(/(^|[^0-9])2 PCS/);
  // The note under the switch says what the print saved, not the earlier value.
  await expect(
    sheet
      .getByRole("status")
      .filter({ hasText: "Saved. The label shows 20 pcs." }),
  ).toBeVisible();
  await expect(
    sheet.getByRole("status").filter({ hasText: "shows 2 pcs" }),
  ).toHaveCount(0);

  // A print that went before the bag was switched off no longer says "Label sent".
  await sheet.getByRole("switch", { name: BAG }).click();
  await expect(
    sheet.getByRole("status").filter({ hasText: /Label sent/ }),
  ).toHaveCount(0);
  await expect(
    sheet
      .getByRole("status")
      .filter({ hasText: "Saved. The label shows no quantity." }),
  ).toBeVisible();
});

test("a quantity typed just before the sheet closes is saved, and shows when it is opened again", async ({
  app,
  page,
}) => {
  const arranged = await arrange(app);
  const sheet = await openSheet(page, arranged);
  await sheet.getByRole("switch", { name: BAG }).click();
  await sheet.getByRole("textbox", { name: "Pieces in the bag" }).fill("20");
  // Well inside the 700 ms the save waits: the sheet goes at once.
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toBeHidden();

  await expect.poll(() => labelQtyOf(app, arranged.insert.id)).toBe(20);

  await openButton(page).click();
  const reopened = page.getByRole("dialog", { name: "Part label" });
  await expect(reopened.getByRole("switch", { name: BAG })).toBeChecked();
  await expect(preview(reopened)).toHaveAttribute("alt", /20 PCS/);
});

test("a quantity typed just before leaving the page is saved", async ({
  app,
  page,
}) => {
  const arranged = await arrange(app);
  const sheet = await openSheet(page, arranged);
  await sheet.getByRole("switch", { name: BAG }).click();
  await sheet.getByRole("textbox", { name: "Pieces in the bag" }).fill("30");
  // Close the sheet and move on in the app (a client-side navigation).
  await sheet.getByRole("button", { name: "Close" }).click();
  await page.getByRole("link", { name: "Inventory" }).first().click();
  await expect.poll(() => labelQtyOf(app, arranged.insert.id)).toBe(30);
});

/**
 * Fails the saves of `qty` (the request does not get through) while `down` is
 * true. `attempts()` counts them.
 */
async function failSaves(page: Page, qty: number) {
  const state = { down: true, attempts: 0 };
  await page.route("**/places/**", async (route) => {
    const request = route.request();
    if (state.down && isAction(request) && savedQty(request) === qty) {
      state.attempts += 1;
      await route.abort("failed");
      return;
    }
    await route.continue();
  });
  return state;
}

async function bagOnWith(
  sheet: ReturnType<Page["getByRole"]>,
  qty: number,
): Promise<ReturnType<Page["getByRole"]>> {
  await sheet.getByRole("switch", { name: BAG }).click();
  const field = sheet.getByRole("textbox", { name: "Pieces in the bag" });
  await field.fill(String(qty));
  await expect(
    sheet
      .getByRole("status")
      .filter({ hasText: `Saved. The label shows ${qty} pcs.` }),
  ).toBeVisible();
  return field;
}

test("a quantity whose save failed is saved again by Print label, and the label shows what the field shows", async ({
  app,
  page,
}) => {
  const arranged = await arrange(app);
  const sheet = await openSheet(page, arranged);
  const field = await bagOnWith(sheet, 10);
  app.allowConsoleError(/Failed to load resource|ERR_FAILED|Failed to fetch/);
  const down = await failSaves(page, 33);

  await field.fill("33");
  await expect(sheet.getByRole("alert")).toContainText(
    "The quantity was not saved.",
  );
  expect(down.attempts).toBe(1);
  expect(await labelQtyOf(app, arranged.insert.id)).toBe(10);

  // The database is back: Print label saves 33 first, then prints it.
  down.down = false;
  await fakePrinter.clearJobs();
  await sheet.getByRole("button", { name: "Print label", exact: true }).click();
  await expect(
    sheet
      .getByRole("status")
      .filter({ hasText: /Label sent to Workshop Zebra/ }),
  ).toBeVisible();
  await expect
    .poll(async () => (await fakePrinter.snapshot()).labels.length)
    .toBe(1);
  const label = (await fakePrinter.snapshot()).labels[0] as string;
  expect(label).toContain("33 PCS");
  expect(label).not.toContain("10 PCS");
  expect(await labelQtyOf(app, arranged.insert.id)).toBe(33);
  await expect(field).toHaveValue("33");
});

test("Print label does not print while the quantity cannot be saved, and says nothing was printed", async ({
  app,
  page,
}) => {
  const arranged = await arrange(app);
  const sheet = await openSheet(page, arranged);
  const field = await bagOnWith(sheet, 10);
  app.allowConsoleError(/Failed to load resource|ERR_FAILED|Failed to fetch/);
  const down = await failSaves(page, 33);

  await field.fill("33");
  await expect(sheet.getByRole("alert")).toContainText(
    "The quantity was not saved.",
  );
  await fakePrinter.clearJobs();
  await sheet.getByRole("button", { name: "Print label", exact: true }).click();
  await expect(
    sheet.getByRole("alert").filter({ hasText: "nothing was printed" }),
  ).toBeVisible();
  expect(down.attempts).toBe(2); // the print tried the save again
  expect((await fakePrinter.snapshot()).labels).toHaveLength(0);
  expect(await labelQtyOf(app, arranged.insert.id)).toBe(10);
});

test("a quantity typed just before the page is hidden is saved at once, not after the quiet moment", async ({
  app,
  page,
}) => {
  const arranged = await arrange(app);
  const sheet = await openSheet(page, arranged);
  await sheet.getByRole("switch", { name: BAG }).click();
  const field = sheet.getByRole("textbox", { name: "Pieces in the bag" });
  const sentAt: number[] = [];
  page.on("request", (request) => {
    if (isAction(request) && savedQty(request) === 30) {
      sentAt.push(Date.now());
    }
  });

  const typedAt = Date.now();
  await field.fill("30");
  // The phone locks: the page becomes hidden well inside the 700 ms.
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "hidden",
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(() => labelQtyOf(app, arranged.insert.id)).toBe(30);
  expect(sentAt).toHaveLength(1);
  expect((sentAt[0] as number) - typedAt).toBeLessThan(600);
});

test("the sheet is not loaded until it is opened", async ({ app, page }) => {
  const arranged = await arrange(app);
  const loads: Request[] = [];
  page.on("request", (request) => {
    if (isAction(request)) loads.push(request);
  });
  await page.goto(`/places/${arranged.box.box.code}?cell=B2`);
  await expect(openButton(page)).toBeVisible();
  await app.hydrated();
  expect(loads).toHaveLength(0);
  await openButton(page).click();
  await expect(
    preview(page.getByRole("dialog", { name: "Part label" })),
  ).toBeVisible();
  expect(loads).toHaveLength(1);
});

test("a failed load says why, links to sign in when the session is gone, and Try again keeps focus in the sheet", async ({
  app,
  page,
  baseURL,
}) => {
  // Before the first visit: every request the page makes is known (support/quiet-page.ts).
  const requests = trackRequests(page);
  const arranged = await arrange(app);

  // A call that does not get through: the sheet says so and offers Try again.
  app.allowConsoleError(/Failed to load resource|ERR_FAILED|Failed to fetch/);
  let refuse = true;
  await page.route("**/places/**", async (route) => {
    if (refuse && isAction(route.request())) {
      await route.abort("failed");
      return;
    }
    await route.continue();
  });
  await page.goto(`/places/${arranged.box.box.code}?cell=B2`);
  await openButton(page).click();
  const sheet = page.getByRole("dialog", { name: "Part label" });
  await expect(sheet.getByRole("alert")).toContainText(
    "The label could not be loaded.",
  );
  await expect(sheet.getByRole("alert")).toContainText(
    "Could not reach Bindex",
  );
  const again = sheet.getByRole("button", { name: "Try again" });
  await again.focus();
  refuse = false;
  await page.keyboard.press("Enter");
  await expect(preview(sheet)).toBeVisible();
  // The button went with the failure: focus is still inside the sheet.
  expect(
    await sheet.evaluate((el) => el.contains(document.activeElement)),
  ).toBe(true);
  await sheet.getByRole("button", { name: "Close" }).click();
  await page.unroute("**/places/**");

  // A session that is gone: the action's own message and a way back in.
  // The page stays open (it is what the next click acts on), so the cookie is changed while
  // nothing of it is under way and nothing can start: an answer to a prefetch that left with
  // the old cookie would put it back (src/proxy.ts re-issues the cookie on every request).
  const gone = "A".repeat(43);
  await changeCookiesWhileQuiet(page, requests, () =>
    page
      .context()
      .addCookies([
        { name: "bindex_session", value: gone, url: baseURL as string },
      ]),
  );
  expect(
    (await page.context().cookies()).find((c) => c.name === "bindex_session")
      ?.value,
    "the browser holds the session cookie the spec set",
  ).toBe(gone);
  await openButton(page).click();
  const expired = page.getByRole("dialog", { name: "Part label" });
  await expect(expired.getByRole("alert")).toContainText("Sign in to continue");
  await expect(expired.getByRole("button", { name: "Try again" })).toHaveCount(
    0,
  );
  const link = expired.getByRole("link", { name: "Sign in" });
  await expect(link).toBeVisible();
  const href = (await link.getAttribute("href")) as string;
  const next = new URL(href, baseURL).searchParams.get("next");
  expect(new URL(href, baseURL).pathname).toBe("/login");
  expect(next).toBe(`/places/${arranged.box.box.code}?cell=B2`);
});

test("while the label loads, a status says so in words", async ({
  app,
  page,
}) => {
  const arranged = await arrange(app);
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/places/**", async (route) => {
    if (isAction(route.request())) await gate;
    await route.continue();
  });
  await page.goto(`/places/${arranged.box.box.code}?cell=B2`);
  await openButton(page).click();
  const sheet = page.getByRole("dialog", { name: "Part label" });
  await expect(
    sheet.getByRole("status").filter({ hasText: "Loading the label…" }),
  ).toBeAttached();
  release();
  await expect(preview(sheet)).toBeVisible();
});

/** Responses to server action calls, as they arrive. */
function actionResponses(page: Page) {
  const seen: Response[] = [];
  page.on("response", (response) => {
    if (isAction(response.request())) seen.push(response);
  });
  return seen;
}

test("opening the label sheet is a read: the action's answer is small and carries no re-rendered page", async ({
  app,
  page,
}) => {
  const arranged = await arrange(app);
  await page.goto(`/places/${arranged.box.box.code}?cell=B2`);
  await expect(openButton(page)).toBeVisible();
  await app.hydrated();
  const seen = actionResponses(page);
  await openButton(page).click();
  await expect(
    preview(page.getByRole("dialog", { name: "Part label" })),
  ).toBeVisible();

  expect(seen).toHaveLength(1);
  const [response] = seen as [Response];
  expect(response.status()).toBe(200);
  // x-action-revalidated is Next's own header: it is sent when an action made
  // Next render the page again (an action that sets a cookie, or calls
  // refresh() or revalidatePath()). A read must not send it.
  expect(response.headers()["x-action-revalidated"]).toBeUndefined();
  // And the body says the same: the page is not in it. The label block is a
  // few kilobytes; the re-rendered box page was about 50 KB.
  const body = await response.text();
  expect(body.length).toBeLessThan(15_000);
  expect(body).not.toContain("Print box label");
  expect(body).not.toContain("Start stock check");
  // The proxy does not re-issue the session cookie on an action: that is what
  // made Next treat the action as one that set a cookie.
  expect((await response.allHeaders())["set-cookie"]).toBeUndefined();
});

test("a write action still refreshes the page behind it", async ({
  app,
  page,
}) => {
  const arranged = await arrange(app);
  await page.goto(`/places/${arranged.box.box.code}?cell=B2`);
  await expect(openButton(page)).toBeVisible();
  await app.hydrated();
  const seen = actionResponses(page);
  await page.getByRole("button", { name: "Take out 1" }).click();
  // The map of compartments is rendered on the server: it shows the new
  // quantity only if the page was rendered again.
  await expect(
    page.getByRole("button", { name: /^B2, Heat-set insert .*131 left/ }),
  ).toBeVisible();
  const write = seen.find((r) => r.request().postData()?.includes("amount"));
  expect(write, "the take-out call").toBeDefined();
  expect(write?.headers()["x-action-revalidated"]).toBeDefined();
});

test("a page load still slides the session cookie", async ({ app, page }) => {
  await app.signIn("/inventory");
  const response = await app.visit("/inventory");
  const header = (await response?.headerValue("set-cookie")) ?? "";
  expect(header).toMatch(/bindex_session=[A-Za-z0-9_-]{43}/);
  expect(header).toContain(`Max-Age=${90 * 24 * 60 * 60}`);
  // A client-side navigation (an RSC request) slides it too.
  const rsc = page.waitForResponse(
    (r) =>
      r.request().headers().rsc === "1" &&
      new URL(r.url()).pathname === "/places",
  );
  await page.getByRole("link", { name: "Places" }).first().click();
  expect((await (await rsc).allHeaders())["set-cookie"] ?? "").toContain(
    "bindex_session=",
  );
});

test("with no API key, Put something here and /add say photos are not read", async ({
  app,
  page,
}) => {
  // The end-to-end server has no ANTHROPIC_API_KEY (global-setup removes it).
  const arranged = await arrange(app);
  await page.goto(`/places/${arranged.box.box.code}?cell=B2`);
  await page.getByRole("button", { name: "Put something here" }).click();
  const sheet = page.getByRole("dialog", { name: /^Put something in / });
  await expect(
    sheet.getByText("Photos are not read on this server."),
  ).toBeVisible();
  await expect(
    sheet.getByText("The photo is kept with the new item"),
  ).toBeVisible();
  await expect(sheet.getByText("is read for you to check")).toHaveCount(0);

  await app.visit("/add");
  await expect(
    page.getByText("Photos are not read on this server: the photo is kept"),
  ).toBeVisible();
  await expect(page.getByText("Bindex reads the packaging")).toHaveCount(0);
});

test("a click or a key press in the sheet cancels the close; a touch scroll does not, and a failure never closes", async ({
  app,
  page,
}) => {
  const arranged = await arrange(app);
  await setAfterPrint(page, "close");

  // A click in the sheet (here on More copies) cancels the close.
  let sheet = await openSheet(page, arranged);
  await sheet.getByRole("button", { name: "Print label", exact: true }).click();
  let notice = sheet
    .getByRole("status")
    .filter({ hasText: "Label sent to Workshop Zebra." });
  await expect(notice.getByRole("button", { name: "Keep open" })).toBeVisible();
  await sheet.getByRole("button", { name: "More copies" }).click();
  await expect(notice.getByRole("button", { name: "Keep open" })).toHaveCount(
    0,
  );
  await page.waitForTimeout(4500);
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toBeHidden();

  // A key press does too.
  await openButton(page).click();
  sheet = page.getByRole("dialog", { name: "Part label" });
  await expect(sheet.getByRole("switch", { name: BAG })).toBeVisible();
  await sheet.getByRole("button", { name: "Print label", exact: true }).click();
  notice = sheet
    .getByRole("status")
    .filter({ hasText: "Label sent to Workshop Zebra." });
  await expect(notice.getByRole("button", { name: "Keep open" })).toBeVisible();
  await page.keyboard.press("Shift");
  await expect(notice.getByRole("button", { name: "Keep open" })).toHaveCount(
    0,
  );
  await page.waitForTimeout(4500);
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toBeHidden();

  // A scroll is not a click: the sheet still closes by itself.
  await openButton(page).click();
  sheet = page.getByRole("dialog", { name: "Part label" });
  await expect(sheet.getByRole("switch", { name: BAG })).toBeVisible();
  await sheet.getByRole("button", { name: "Print label", exact: true }).click();
  await expect(
    sheet
      .getByRole("status")
      .filter({ hasText: "Label sent to Workshop Zebra." }),
  ).toBeVisible();
  await sheet.evaluate((el) => el.scrollBy(0, 40));
  await expect(sheet).toBeHidden({ timeout: 6000 });

  // A label that was not sent is never green and never closes.
  app.allowConsoleError(/Failed to load resource|ERR_|Failed to fetch/);
  await fakePrinter.setMode("refuse");
  try {
    await openButton(page).click();
    sheet = page.getByRole("dialog", { name: "Part label" });
    await expect(sheet.getByRole("switch", { name: BAG })).toBeVisible();
    await sheet
      .getByRole("button", { name: "Print label", exact: true })
      .click();
    const failed = sheet
      .getByRole("alert")
      .filter({ hasText: "Label not sent" });
    await expect(failed).toBeVisible();
    await page.waitForTimeout(4500);
    await expect(sheet).toBeVisible();
    await expect(failed).toBeVisible();
    expect(
      await failed.evaluate((el) => getComputedStyle(el).backgroundColor),
    ).not.toBe("rgb(61, 190, 110)");
  } finally {
    await fakePrinter.setMode("online");
    // Leave no waiting label behind for the specs that count them.
    const waiting = await app.api.get<{ items: { id: number }[] }>(
      "/api/v1/print-jobs?status=failed,pending",
    );
    for (const job of waiting.items) {
      await app.api.post(`/api/v1/print-jobs/${job.id}/cancel`);
    }
  }
});

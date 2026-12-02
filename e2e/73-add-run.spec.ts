import type { Page } from "@playwright/test";
import {
  type BoxMade,
  cell,
  createBox,
  createItem,
  createPlace,
  ensurePrinter,
  tag,
} from "./support/data";
import { e2eEnv } from "./support/env";
import { fakePrinter } from "./support/printer-control";
import type { App } from "./support/test";
import { expect, test } from "./support/test";
import { addHere } from "./support/ui";

/**
 * Flow 73: adding a run of sizes on a phone (design-spec amendment "Adding a
 * run"): choose the kind, tick the sizes, tap the compartments in order,
 * check and add.
 *
 * The specs share one database, so a run spec uses sizes no other spec makes:
 * machine screws, thread M5, finish Black (material "Black oxide"). Each test
 * that adds something uses lengths of its own. Items made by a run carry no
 * tag, so they are found by the box they went in (GET /api/v1/items?locationId=).
 */

type Listed = {
  id: string;
  code: string;
  name: string;
  spec: string | null;
  material: string | null;
  quantity: number;
  locationPath: string | null;
};

async function makeBox(
  app: App,
  id: string,
  inUse: string[] = [],
): Promise<BoxMade> {
  const room = await createPlace(app.api, {
    kind: "room",
    name: `Shop ${id}`,
  });
  const box = await createBox(app.api, {
    name: `Box ${id}`,
    rows: 4,
    cols: 6,
    parentId: room.id,
  });
  for (const where of inUse) {
    await createItem(app.api, {
      name: "Wing Nut",
      spec: "M5",
      tags: [id],
      placement: { locationId: cell(box, where).id, quantity: 20 },
    });
  }
  return box;
}

const itemsIn = async (app: App, box: BoxMade) =>
  (
    await app.api.get<{ items: Listed[] }>(
      `/api/v1/items?locationId=${box.box.id}&limit=200`,
    )
  ).items;

/** From the box page to step 2 on M5 Black. */
async function toWhich(page: Page, box: BoxMade): Promise<void> {
  await addHere(page, "Run of sizes");
  await page.getByRole("heading", { name: "What are you adding?" }).click();
  await page.getByRole("button", { name: /^Machine screws/ }).click();
  await page
    .getByRole("group", { name: "Thread" })
    .getByRole("button", { name: "M5", exact: true })
    .click();
  await page
    .getByRole("group", { name: "Finish" })
    .getByRole("button", { name: "Black" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Machine screws" }),
  ).toBeVisible();
  void box;
}

const tick = (page: Page, length: number) =>
  page.getByRole("button", { name: `SHCS M5×${length}, not ticked` });

/** Adds a length that is not offered, so the test has a size of its own. */
async function addLength(page: Page, length: number): Promise<void> {
  await page
    .getByRole("textbox", { name: "Add a length" })
    .fill(String(length));
  await page.getByRole("button", { name: "Add", exact: true }).click();
}

const stepParam = (page: Page) => new URL(page.url()).searchParams.get("step");

test("adds four lengths to a box with compartments in use", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/inventory");
  const box = await makeBox(app, id, ["A1", "C1"]);

  await app.visit(`/places/${box.box.code}`);
  await toWhich(page, box);
  for (const length of [8, 10, 12, 16]) {
    const button = tick(page, length);
    await expect(button).toBeVisible();
    await expect(button).toHaveAttribute("aria-pressed", "false");
    await button.click();
  }
  const names = page.getByRole("region", { name: "Names" });
  const name = (
    await names.locator("span.type-body").first().innerText()
  ).trim();
  // The name follows the owner's own SHCS items, whatever other specs called theirs.
  expect(name.length).toBeGreaterThan(0);

  await page.getByRole("button", { name: "Next: 4 ticked" }).click();
  await page
    .getByRole("button", { name: "Fill the empty ones in order" })
    .click();
  // The used compartments A1 and C1 are passed over: B1, D1, E1, F1.
  await expect(
    page.getByRole("button", { name: /^B1, 1 in this run/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /^D1, 2 in this run/ }),
  ).toBeVisible();
  await expect(page.getByText("All 4 have a place.")).toBeVisible();
  await page.getByRole("button", { name: "Check", exact: true }).click();
  await page.getByRole("button", { name: "Add 4 items" }).click();

  await expect(page).toHaveURL(/\/inventory\/run\/done\?/);
  await expect(
    page.getByRole("heading", { name: "Added 4 items" }),
  ).toBeVisible();
  await expect(
    page.getByText("4 items now live in", { exact: false }),
  ).toBeVisible();
  const rows = page.getByRole("list", { name: "Added" }).getByRole("listitem");
  await expect(rows).toHaveCount(4);
  await expect(rows.filter({ hasText: name })).toHaveCount(4);

  const made = (await itemsIn(app, box)).filter((i) => i.name === name);
  expect(made.map((i) => i.spec).sort()).toEqual(
    ["M5×10", "M5×12", "M5×16", "M5×8"].sort(),
  );
  for (const item of made) {
    expect(item.material).toBe("Black oxide");
    expect(item.quantity).toBe(0);
    const full = await app.api.get<{
      stock: { quantity: number; path: string }[];
    }>(`/api/v1/items/${item.code}`);
    expect(full.stock).toHaveLength(1);
    expect(full.stock[0]?.quantity).toBe(0);
  }
});

test("a lost answer and a second press add nothing twice", async ({
  app,
  page,
}) => {
  const id = tag();
  app.allowConsoleError(/Failed to load resource|net::ERR|Failed to fetch/);
  await app.signIn("/inventory");
  const box = await makeBox(app, id);

  await app.visit(`/places/${box.box.code}`);
  await toWhich(page, box);
  for (const length of [20, 25, 30, 35]) await tick(page, length).click();
  await page.getByRole("button", { name: "Next: 4 ticked" }).click();
  await page
    .getByRole("button", { name: "Fill the empty ones in order" })
    .click();
  await page.getByRole("button", { name: "Check", exact: true }).click();
  const add = page.getByRole("button", { name: "Add 4 items" });
  await expect(add).toBeVisible();

  // The first press reaches the server, but its answer is lost.
  let lost = false;
  await page.route(
    (url) => url.pathname.startsWith("/inventory/run"),
    async (route) => {
      const request = route.request();
      if (
        !lost &&
        request.method() === "POST" &&
        (request.postData() ?? "").includes("placement")
      ) {
        lost = true;
        await route.fetch();
        await route.abort();
        return;
      }
      await route.continue();
    },
  );
  await add.click();
  await expect(
    page.getByRole("alert").filter({
      hasText:
        "Could not reach Bindex. Press Add again: nothing is added twice.",
    }),
  ).toBeVisible();
  expect(await itemsIn(app, box)).toHaveLength(4);

  // Back on step 2 nothing can be changed until an answer comes: a new name
  // would make the sizes a second time.
  await page.getByRole("button", { name: "Back", exact: true }).first().click();
  await page.getByRole("button", { name: "Back", exact: true }).first().click();
  await expect(
    page.getByText(
      "Your last press of Add may have got through. The sizes, names and material stay as they were, so nothing is added twice. Go on to Check and add and press Add again.",
    ),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /, ticked$/ })).toHaveCount(0);
  await expect(
    page.getByRole("textbox", { name: "Material (optional)" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Check and add" }).click();

  await page.getByRole("button", { name: "Add 4 items" }).click();
  await expect(page).toHaveURL(/retry=1/);
  await expect(
    page.getByRole("heading", { name: "Added 4 items" }),
  ).toBeVisible();
  await expect(
    page.getByText("Your first press got through. Nothing was added twice."),
  ).toBeVisible();
  expect(await itemsIn(app, box)).toHaveLength(4);
});

test("a used compartment asks before sharing, and Choose another is the primary", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/inventory");
  const box = await makeBox(app, id, ["A1"]);

  await app.visit(`/places/${box.box.code}`);
  await toWhich(page, box);
  await addLength(page, 14);
  await tick(page, 14).click();
  await page.getByRole("button", { name: "Next: 1 ticked" }).click();

  const used = page.getByRole("button", { name: /^A1, Wing Nut M5/ });
  await used.click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  await expect(
    sheet.getByRole("heading", { name: "A1 holds Wing Nut M5." }),
  ).toBeVisible();
  await expect(sheet.getByText(/there as well\?$/)).toBeVisible();
  const primary = sheet.getByRole("button", { name: "Choose another" });
  await expect(primary).toHaveClass(/bg-accent/);
  await expect(
    sheet.getByRole("button", { name: "Put it there too" }),
  ).not.toHaveClass(/bg-accent/);

  await primary.click();
  await expect(sheet).toBeHidden();
  await expect(
    page.getByRole("button", { name: /^A1, Wing Nut M5.*in this run/ }),
  ).toHaveCount(0);

  await used.click();
  await sheet.getByRole("button", { name: "Put it there too" }).click();
  await expect(
    page.getByRole("button", { name: /^A1, Wing Nut M5.*1 in this run/ }),
  ).toBeVisible();
});

test("Back from the done page starts a new run with nothing ticked", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/inventory");
  const box = await makeBox(app, id);

  await app.visit(`/places/${box.box.code}`);
  await toWhich(page, box);
  await tick(page, 40).click();
  await page.getByRole("button", { name: "Next: 1 ticked" }).click();
  await page
    .getByRole("button", { name: "Fill the empty ones in order" })
    .click();
  await page.getByRole("button", { name: "Check", exact: true }).click();
  await page.getByRole("button", { name: "Add 1 item" }).click();
  await expect(
    page.getByRole("heading", { name: "Added 1 item" }),
  ).toBeVisible();

  await page.goBack();
  await expect(
    page.getByRole("heading", { name: "Machine screws" }),
  ).toBeVisible();
  await expect(page.getByText("Tick at least one size.")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /^SHCS M5×\d+, ticked$/ }),
  ).toHaveCount(0);
  await expect.poll(() => stepParam(page)).toBe("which");
  // The split starts again too (Plain); on Black the size that was added is there, as a number.
  await page
    .getByRole("group", { name: "Finish" })
    .getByRole("button", { name: "Black" })
    .click();
  await expect(
    page.getByRole("img", { name: "SHCS M5×40, you have 0" }),
  ).toBeVisible();
  expect((await itemsIn(app, box)).length).toBe(1);

  // "Add another run" on the done page starts clean at step 1.
  await page.goForward();
  await page.getByRole("link", { name: "Add another run" }).click();
  await expect(
    page.getByRole("heading", { name: "What are you adding?" }),
  ).toBeVisible();
});

test("a reload on step 3 opens step 2 with nothing ticked", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/inventory");
  const box = await makeBox(app, id);

  await app.visit(`/places/${box.box.code}`);
  await toWhich(page, box);
  await tick(page, 50).click();
  await page.getByRole("button", { name: "Next: 1 ticked" }).click();
  await expect(
    page.getByRole("button", { name: "Fill the empty ones in order" }),
  ).toBeVisible();
  expect(stepParam(page)).toBe("where");

  await app.visit(page.url().replace(/^https?:\/\/[^/]+/, ""));
  await expect(
    page.getByRole("heading", { name: "Machine screws" }),
  ).toBeVisible();
  await expect(page.getByText("Tick at least one size.")).toBeVisible();
  await expect.poll(() => stepParam(page)).toBe("which");
  expect(new URL(page.url()).searchParams.get("kind")).toBe("machine-screw");

  // An address that names step 4 with no kind opens step 1.
  await app.visit(`/inventory/run?step=check`);
  await expect(
    page.getByRole("heading", { name: "What are you adding?" }),
  ).toBeVisible();
  await expect.poll(() => stepParam(page)).toBeNull();
});

test("nothing prints", async ({ app, page }) => {
  const id = tag();
  await app.signIn("/inventory");
  // A printer is set up (as in the suite's other specs), so a run that
  // printed or queued a label could be seen, alone or with the others.
  await ensurePrinter(app.api, Number(e2eEnv("E2E_PRINTER_PORT")));
  await fakePrinter.setMode("online");
  const box = await makeBox(app, id);
  const newestJob = async () =>
    (
      await app.api.get<{ items: { id: string }[] }>(
        "/api/v1/print-jobs?limit=1",
      )
    ).items[0]?.id ?? null;
  const jobBefore = await newestJob();
  const before = await fakePrinter.snapshot();

  await app.visit(`/places/${box.box.code}`);
  await toWhich(page, box);
  await tick(page, 45).click();
  await page.getByRole("button", { name: "Next: 1 ticked" }).click();
  await page
    .getByRole("button", { name: "Fill the empty ones in order" })
    .click();
  await page.getByRole("button", { name: "Check", exact: true }).click();
  await expect(
    page.getByText(
      "Labels are not printed here. Open an item afterwards to print its label.",
    ),
  ).toBeVisible();
  await page.getByRole("button", { name: "Add 1 item" }).click();
  await expect(
    page.getByRole("heading", { name: "Added 1 item" }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Labels are not printed here. Open an item to print its label.",
    ),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Added 1 item" }),
  ).toBeVisible();

  const after = await fakePrinter.snapshot();
  expect(after.labels).toEqual(before.labels);
  expect(after.connections).toBe(before.connections);
  expect(await newestJob()).toBe(jobBefore);
  expect((await itemsIn(app, box)).length).toBe(1);
});

test("the run hides the tab bar, every target is 44 px and the page does not scroll sideways at 320", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/inventory");
  const box = await makeBox(app, id, ["A1"]);
  await page.setViewportSize({ width: 320, height: 700 });

  const targets = async (label: string) => {
    const small = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("a, button, input, select")]
        .filter(
          (el) => el.offsetParent !== null && !el.closest("dialog:not([open])"),
        )
        .map((el) => ({
          name: (el.getAttribute("aria-label") ?? el.textContent ?? "")
            .trim()
            .slice(0, 40),
          type: (el as HTMLInputElement).type,
          w: el.getBoundingClientRect().width,
          h: el.getBoundingClientRect().height,
        }))
        .filter(
          (t) =>
            t.type !== "hidden" &&
            t.name !== "Skip to content" &&
            (t.w < 43.5 || t.h < 43.5),
        ),
    );
    expect(small, `${label}: targets under 44 px`).toEqual([]);
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <=
          document.documentElement.clientWidth,
      ),
      `${label}: sideways scroll`,
    ).toBe(true);
    await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
  };

  await app.visit(`/inventory/run?place=${box.box.code}`);
  await targets("step 1");
  await page.getByRole("button", { name: /^Machine screws/ }).click();
  await expect(
    page.getByRole("heading", { name: "Machine screws" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Tick all Socket head (SHCS)" })
    .click();
  await targets("step 2");
  await page.getByRole("button", { name: /^Next: / }).click();
  await expect(
    page.getByRole("button", { name: "Fill the empty ones in order" }),
  ).toBeVisible();
  await targets("step 3");
  await page
    .getByRole("button", { name: "Fill the empty ones in order" })
    .click();
  await page.getByRole("button", { name: "Check", exact: true }).click();
  await expect(
    page.getByRole("button", { name: /^Add \d+ items?$/ }),
  ).toBeVisible();
  await targets("step 4");
});

test("the phone's back gesture goes back one step", async ({ app, page }) => {
  const id = tag();
  await app.signIn("/inventory");
  const box = await makeBox(app, id);

  await app.visit(`/places/${box.box.code}`);
  await toWhich(page, box);
  await tick(page, 50).click();
  await page.getByRole("button", { name: "Next: 1 ticked" }).click();
  await expect(
    page.getByRole("button", { name: "Fill the empty ones in order" }),
  ).toBeVisible();
  expect(stepParam(page)).toBe("where");

  await page.goBack();
  await expect(
    page.getByRole("heading", { name: "Machine screws" }),
  ).toBeVisible();
  expect(stepParam(page)).toBe("which");
  // What was ticked is still ticked: the run is one session.
  await expect(
    page.getByRole("button", { name: "SHCS M5×50, ticked" }),
  ).toHaveAttribute("aria-pressed", "true");

  // Back in the header does the same.
  await page.getByRole("button", { name: "Next: 1 ticked" }).click();
  await page.getByRole("button", { name: "Back", exact: true }).first().click();
  await expect.poll(() => stepParam(page)).toBe("which");
  await page.getByRole("button", { name: "Back", exact: true }).first().click();
  await expect(
    page.getByRole("heading", { name: "What are you adding?" }),
  ).toBeVisible();
  await expect.poll(() => stepParam(page)).toBeNull();
});

test("the + sheet's A run of sizes opens step 1", async ({ app, page }) => {
  await app.signIn("/inventory");
  await page.getByRole("button", { name: "Add item" }).click();
  const sheet = page.getByRole("dialog");
  await expect(
    sheet.getByText("Start from a photo of the packaging, or type it in."),
  ).toBeVisible();
  const link = sheet.getByRole("link", { name: "A run of sizes" });
  await expect(link).toHaveAttribute("href", "/inventory/run");
  await link.click();
  await expect(
    page.getByRole("heading", { name: "What are you adding?" }),
  ).toBeVisible();
  await expect(page.getByText(/^They go in /)).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
});

test("the browser's Forward cannot carry the owner past a name or material that step 2 refuses", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/inventory");
  const box = await makeBox(app, id);

  await app.visit(`/places/${box.box.code}`);
  await toWhich(page, box);
  await addLength(page, 22);
  await tick(page, 22).click();
  const next = page.getByRole("button", { name: "Next: 1 ticked" });
  await next.click();
  await expect(
    page.getByRole("button", { name: "Fill the empty ones in order" }),
  ).toBeVisible();
  await page.goBack();
  await expect(
    page.getByRole("heading", { name: "Machine screws" }),
  ).toBeVisible();

  // A name that would read as another variant: Next is disabled.
  await page.getByRole("button", { name: "Change the name for SHCS" }).click();
  await page
    .getByRole("textbox", { name: "Name for SHCS" })
    .fill("BHCS Machine Screw");
  await expect(
    page.getByText("would not be read as SHCS M5×22", { exact: false }),
  ).toBeVisible();
  await expect(next).toBeDisabled();

  // Forward does not take the owner past it.
  await page.goForward();
  await expect(
    page.getByRole("heading", { name: "Machine screws" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Fill the empty ones in order" }),
  ).toHaveCount(0);
  await expect.poll(() => stepParam(page)).toBe("which");
  await expect(next).toBeDisabled();

  // The same for a typed material that would make the line read as another finish.
  await page
    .getByRole("textbox", { name: "Name for SHCS" })
    .fill("SHCS Machine Screw");
  await expect(next).toBeEnabled();
  await next.click();
  await expect(
    page.getByRole("button", { name: "Fill the empty ones in order" }),
  ).toBeVisible();
  await page.goBack();
  await page
    .getByRole("textbox", { name: "Material (optional)" })
    .fill("Brass");
  await expect(next).toBeDisabled();
  await page.goForward();
  await expect(
    page.getByRole("button", { name: "Fill the empty ones in order" }),
  ).toHaveCount(0);
  await expect.poll(() => stepParam(page)).toBe("which");
  await expect(next).toBeDisabled();

  expect(await itemsIn(app, box)).toHaveLength(0);
});

test("a name of more than 200 characters holds Next, with a sentence under the name", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/inventory");
  const box = await makeBox(app, id);

  await app.visit(`/places/${box.box.code}`);
  await toWhich(page, box);
  await addLength(page, 24);
  await tick(page, 24).click();
  const next = page.getByRole("button", { name: "Next: 1 ticked" });
  await expect(next).toBeEnabled();
  await page.getByRole("button", { name: "Change the name for SHCS" }).click();
  await page
    .getByRole("textbox", { name: "Name for SHCS" })
    .fill(`SHCS ${"Machine Screw ".repeat(16)}`);
  await expect(
    page.getByText("This name is longer than 200 characters. Shorten it."),
  ).toBeVisible();
  await expect(next).toBeDisabled();
  await page
    .getByRole("textbox", { name: "Name for SHCS" })
    .fill("SHCS Machine Screw");
  await expect(next).toBeEnabled();
});

test("leaving the run and coming back by Forward starts it clean", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/inventory");
  const box = await makeBox(app, id);

  await app.visit(`/places/${box.box.code}`);
  await toWhich(page, box);
  // A size the run never makes, so it is still a free tick when we come back.
  await addLength(page, 55);
  await tick(page, 55).click();
  await expect(
    page.getByRole("button", { name: "SHCS M5×55, ticked" }),
  ).toBeVisible();

  await page.goBack();
  await expect(
    page.getByRole("heading", { name: "What are you adding?" }),
  ).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/places/${box.box.code}`));
  await page.goForward();
  await expect(
    page.getByRole("heading", { name: "What are you adding?" }),
  ).toBeVisible();
  await page.goForward();
  await expect(
    page.getByRole("heading", { name: "Machine screws" }),
  ).toBeVisible();

  await expect(page.getByText("Tick at least one size.")).toBeVisible();
  await expect(page.getByRole("button", { name: /, ticked$/ })).toHaveCount(0);
  // The split starts again too, without tapping Finish.
  await expect(
    page
      .getByRole("group", { name: "Finish" })
      .getByRole("button", { name: "Plain" }),
  ).toHaveAttribute("aria-pressed", "true");
  expect(await itemsIn(app, box)).toHaveLength(0);
});

test("one press of Add sends one request, even when it is pressed twice at once", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/inventory");
  const box = await makeBox(app, id);

  await app.visit(`/places/${box.box.code}`);
  await toWhich(page, box);
  await addLength(page, 70);
  await tick(page, 70).click();
  await page.getByRole("button", { name: "Next: 1 ticked" }).click();
  await page
    .getByRole("button", { name: "Fill the empty ones in order" })
    .click();
  await page.getByRole("button", { name: "Check", exact: true }).click();
  const add = page.getByRole("button", { name: "Add 1 item" });
  await expect(add).toBeVisible();

  let posts = 0;
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      (request.postData() ?? "").includes("placement")
    ) {
      posts += 1;
    }
  });
  // Two presses in the same moment, before the screen can show the busy button.
  await add.evaluate((element) => {
    (element as HTMLButtonElement).click();
    (element as HTMLButtonElement).click();
  });
  await expect(
    page.getByRole("heading", { name: "Added 1 item" }),
  ).toBeVisible();
  expect(posts).toBe(1);
  expect(await itemsIn(app, box)).toHaveLength(1);
});

/**
 * Holds back every response of the page's own data, the router's reads (they
 * carry the header rsc: 1) and the server actions, for `milliseconds`, until
 * `letGo()`. It stands in for a slow network or a slow machine, which the suite
 * does not otherwise have. The test never waits for a response: it waits for
 * what the screen shows, and the hold is only the latency the page lives with.
 */
async function holdData(page: Page, milliseconds: number) {
  const hold = { milliseconds };
  await page.route("**/*", async (route) => {
    const request = route.request();
    const headers = request.headers();
    const data =
      (request.method() === "GET" && headers.rsc === "1") ||
      (request.method() === "POST" && headers["next-action"] !== undefined);
    if (data && hold.milliseconds > 0) {
      await new Promise((resolve) => setTimeout(resolve, hold.milliseconds));
    }
    await route.continue();
  });
  return {
    letGo: () => {
      hold.milliseconds = 0;
    },
  };
}

/** How the owner leaves step 4 after the server refused the archived box. */
type Leave =
  | "again" // [Choose again] on a marked line
  | "back" // Back in the header
  | "gesture" // the phone's back gesture: the browser's own Back
  | "forward" // the phone's back gesture, then the browser's Forward, then back again
  | "next"; // Back twice to step 2, then Next

/** Step 3 after the archived box was refused: no box offered, no map, nothing placed. */
async function expectStep3WithoutTheBox(page: Page, id: string) {
  await expect(page).toHaveURL(/step=where/);
  const where = page.getByLabel("Where they go");
  await expect(where).toBeVisible();
  // The Select reads "No place yet": the owner chooses again, here or by Check.
  await expect(where.locator("option:checked")).toHaveText("No place yet");
  await expect(where).toHaveValue("");
  await expect(where.locator("option", { hasText: `Box ${id}` })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("button", { name: "Fill the empty ones in order" }),
  ).toHaveCount(0);
  await expect(
    page.locator(`[aria-label="Box ${id} compartments"]:visible`),
  ).toHaveCount(0);
}

/**
 * The box is archived while the owner is on step 4. The run does not read its
 * places again: the server's refusal says the box is archived, and the run
 * holds the box as refused from then on. `leave` is how the owner goes back to
 * step 3 at once after the refusal, with nothing awaited in between. With
 * `held` every response of the page's data takes 3 seconds, until step 3 has
 * been checked; the waits that cover a held response say so with a limit of
 * their own (a third of 20 seconds is longer than the hold).
 */
async function archivedWhileChecking(
  { app, page, baseURL }: { app: App; page: Page; baseURL: string | undefined },
  how: { leave: Leave; held: boolean; lengths: [number, number] },
): Promise<void> {
  const id = tag();
  await app.signIn("/inventory");
  const box = await makeBox(app, id);

  await app.visit(`/places/${box.box.code}`);
  await toWhich(page, box);
  for (const length of how.lengths) {
    await addLength(page, length);
    await tick(page, length).click();
  }
  await page.getByRole("button", { name: "Next: 2 ticked" }).click();
  await page
    .getByRole("button", { name: "Fill the empty ones in order" })
    .click();
  await page.getByRole("button", { name: "Check", exact: true }).click();
  const add = page.getByRole("button", { name: "Add 2 items" });
  await expect(add).toBeVisible();

  // The items of this run, wherever they are (it is the only run with these sizes).
  const made = async () =>
    (
      await Promise.all(
        how.lengths.map(async (length) =>
          (
            await app.api.get<{ items: Listed[] }>(
              `/api/v1/items?q=${encodeURIComponent(`M5×${length}`)}&limit=200`,
            )
          ).items.filter((item) => item.spec === `M5×${length}`),
        ),
      )
    ).flat();

  const archived = await page.request.post(
    `/api/v1/locations/${box.box.code}/archive`,
    { data: {}, headers: { origin: String(baseURL) } },
  );
  expect(archived.ok(), `archive: ${archived.status()}`).toBe(true);

  const hold = how.held ? await holdData(page, 3000) : null;
  await add.click();
  // The sentence names the box (not a compartment) on both lines. With the
  // hold this wait covers the one held response, the refusal itself.
  const sentence = page.getByText(
    `Box ${id} is archived; unarchive it before putting stock in it.`,
    { exact: true },
  );
  await expect(sentence).toHaveCount(2, how.held ? { timeout: 20_000 } : {});
  await expect(
    page.getByText(
      "Something changed while you were choosing. Fix the marked lines.",
    ),
  ).toBeVisible();
  expect(await itemsIn(app, box)).toHaveLength(0);
  expect(await made()).toHaveLength(0);

  // The run keeps the refused place as it was: Add cannot be pressed, the screen
  // does not turn into "no place yet", and the lines are still marked.
  await expect(add).toBeDisabled();
  await expect(page.getByText(/no place yet/i)).toHaveCount(0);
  await expect(
    page.getByText(`2 new items in Box ${id}.`, { exact: false }),
  ).toBeVisible();
  await expect(sentence).toHaveCount(2);
  await add.evaluate((element) => (element as HTMLButtonElement).click());
  expect(await made()).toHaveLength(0);

  // Back to step 3 at once, with nothing awaited in between.
  const headerBack = page.getByRole("button", { name: "Back", exact: true });
  if (how.leave === "again") {
    await page.getByRole("button", { name: "Choose again" }).first().click();
  } else if (how.leave === "back" || how.leave === "next") {
    await headerBack.first().click();
  } else {
    await page.goBack();
  }
  await expectStep3WithoutTheBox(page, id);

  if (how.leave === "forward") {
    // Forward lands on step 4, which says there is no place; the ticks are there.
    await page.goForward();
    await expect(
      page.getByText("2 new items, with no place yet.", { exact: false }),
    ).toBeVisible();
    await expect(sentence).toHaveCount(0);
    await expect(add).toBeEnabled();
    expect(await made()).toHaveLength(0);
    await page.goBack();
    await expectStep3WithoutTheBox(page, id);
  }
  if (how.leave === "next") {
    // Step 2 still has both sizes ticked; Next brings step 3 without the box again.
    await headerBack.first().click();
    for (const length of how.lengths) {
      await expect(
        page.getByRole("button", { name: `SHCS M5×${length}, ticked` }),
      ).toHaveAttribute("aria-pressed", "true");
    }
    await page.getByRole("button", { name: "Next: 2 ticked" }).click();
    await expectStep3WithoutTheBox(page, id);
  }
  expect(await made()).toHaveLength(0);
  hold?.letGo();

  // Check, with "No place yet": the run goes through, both sizes, in no place.
  await page.getByRole("button", { name: "Check", exact: true }).click();
  await expect(
    page.getByText("2 new items, with no place yet.", { exact: false }),
  ).toBeVisible();
  await expect(sentence).toHaveCount(0);
  await expect(add).toBeEnabled();
  await add.click();
  await expect(
    page.getByRole("heading", { name: "Added 2 items" }),
  ).toBeVisible();
  const after = await made();
  expect(after).toHaveLength(2);
  expect(after.every((item) => item.locationPath === null)).toBe(true);
  expect(await itemsIn(app, box)).toHaveLength(0);
}

test("a box archived while the owner checks is not offered again when the kind is chosen again on step 1", async ({
  app,
  page,
  baseURL,
}) => {
  const id = tag();
  const lengths = [241, 242];
  await app.signIn("/inventory");
  const box = await makeBox(app, id);

  await app.visit(`/places/${box.box.code}`);
  await toWhich(page, box);
  for (const length of lengths) {
    await addLength(page, length);
    await tick(page, length).click();
  }
  await page.getByRole("button", { name: "Next: 2 ticked" }).click();
  await page
    .getByRole("button", { name: "Fill the empty ones in order" })
    .click();
  await page.getByRole("button", { name: "Check", exact: true }).click();
  const add = page.getByRole("button", { name: "Add 2 items" });
  await expect(add).toBeVisible();

  const archived = await page.request.post(
    `/api/v1/locations/${box.box.code}/archive`,
    { data: {}, headers: { origin: String(baseURL) } },
  );
  expect(archived.ok(), `archive: ${archived.status()}`).toBe(true);
  await add.click();
  await expect(
    page.getByText(
      `Box ${id} is archived; unarchive it before putting stock in it.`,
      { exact: true },
    ),
  ).toHaveCount(2);

  // Back to step 1, the kind again: a new run, opened from the box's own page.
  const headerBack = page.getByRole("button", { name: "Back", exact: true });
  await headerBack.first().click();
  await expectStep3WithoutTheBox(page, id);
  await headerBack.first().click();
  await expect(page).toHaveURL(/step=which/);
  await headerBack.first().click();
  await expect(
    page.getByRole("heading", { name: "What are you adding?" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /^Machine screws/ }).click();
  await page
    .getByRole("group", { name: "Thread" })
    .getByRole("button", { name: "M5", exact: true })
    .click();
  await page
    .getByRole("group", { name: "Finish" })
    .getByRole("button", { name: "Black" })
    .click();
  await addLength(page, lengths[0] as number);
  await tick(page, lengths[0] as number).click();
  await page.getByRole("button", { name: "Next: 1 ticked" }).click();
  // The box is still archived: step 3 of the new run does not offer it.
  await expectStep3WithoutTheBox(page, id);
  expect(await itemsIn(app, box)).toHaveLength(0);
});

const LEAVES: { leave: Leave; words: string }[] = [
  { leave: "again", words: "Choose again" },
  { leave: "back", words: "Back in the header" },
  { leave: "gesture", words: "the phone's back gesture" },
  { leave: "forward", words: "the phone's back gesture and then Forward" },
  { leave: "next", words: "Back to step 2 and Next" },
];

const VARIANTS = LEAVES.flatMap((entry) => [
  { ...entry, held: false },
  { ...entry, held: true },
]);
for (const [index, { leave, words, held }] of VARIANTS.entries()) {
  test(
    held
      ? `a box archived while the owner checks: ${words} at once, with every response of the page's data 3 seconds late`
      : index === 0
        ? "a box archived while the owner checks is named on every line, Add waits, and Choose again does not offer it"
        : `a box archived while the owner checks: ${words} at once shows step 3 without it`,
    async ({ app, page, baseURL }) => {
      await archivedWhileChecking(
        { app, page, baseURL },
        { leave, held, lengths: [221 + 2 * index, 222 + 2 * index] },
      );
    },
  );
}

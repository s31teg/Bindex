import type { Locator, Page } from "@playwright/test";
import { createPlace, ensurePrinter, tag } from "./support/data";
import { putLooseList } from "./support/drawn";
import { e2eEnv } from "./support/env";
import { fakePrinter } from "./support/printer-control";
import { setAfterPrint, setLargeLabels } from "./support/settings";
import { type App, expect, test } from "./support/test";
import { addHere, alert, choosePlace, toast } from "./support/ui";

/**
 * Flow 96 on a phone (390 x 844): storage boxes and bags (design-spec
 * amendment 44). One story, in order, on data of its own: a room and a shelf
 * made through the API, then everything else the way the owner does it: Add
 * place makes the storage box, Add bags makes its bags (with Undo), "Print
 * labels" opens the sheet "Labels for Box" and prints with the fake printer,
 * a size that waits for its roll sends nothing and records nothing, a printer
 * that is off leaves the label waiting in Labels (and the sheet does not offer
 * it again), a bag opens on its photo and list, is found by a name on its list,
 * moves, and is deleted. Two printers are proved by the unit tests of
 * src/server/printing/place-labels.test.ts; this suite has one fake printer.
 *
 * The tests share their data (the steps of one story). Every name carries a
 * tag, and every setting a test changes goes back in `finally`. The desktop's
 * twin is 96-storage-boxes-desktop.spec.ts.
 */

test.describe.configure({ mode: "serial" });

type Place = { id: string; code: string | null; name: string };
type Made = {
  id: string;
  room: Place;
  shelf: Place;
  box: Place;
  /** A second storage box, with one bag ("Bag 1"), made through the API. */
  second: Place;
};

let made: Made | undefined;

/** A line that is on one bag's list and nowhere else, for the Inventory search. */
const LISTED = (id: string) => `Card reader ${id}`;

const BLOCK = /\^XFE:BXL1[ABC]\.ZPL/;
const BLOCK_LARGE = /\^XFE:BXW1[ABC]\.ZPL/;
/** The date the app writes under "Sent": "30 Nov 2026". */
const DATE = String.raw`\d{1,2} [A-Z][a-z]{2} \d{4}`;

async function begin(app: App): Promise<Made> {
  await app.signIn("/inventory");
  await ensurePrinter(app.api, Number(e2eEnv("E2E_PRINTER_PORT")));
  await fakePrinter.setMode("online");
  if (made) return made;
  // The settings this flow starts from: the popup closes by itself, large labels are off.
  await setAfterPrint(app.page, "close");
  await setLargeLabels(app.page, false);
  const id = tag();
  const room = await createPlace(app.api, {
    kind: "room",
    name: `Garage ${id}`,
  });
  const shelf = await createPlace(app.api, {
    kind: "shelf",
    name: `Wall rack ${id}`,
    parentId: room.id,
  });
  made = {
    id,
    room,
    shelf,
    box: { id: "", code: null, name: `Box ${id}` },
    second: { id: "", code: null, name: `Box 2${id}` },
  };
  return made;
}

/** The names of the row of three, in the order they are drawn: the aria-labels of its buttons, outside any dialog. */
async function rowNames(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [
      ...document.querySelectorAll<HTMLElement>(
        "[data-place-actions] > :is(a, button)",
      ),
    ]
      .filter((el) => !el.closest("dialog") && el.getClientRects().length > 0)
      .map(
        (el) => el.getAttribute("aria-label") ?? (el.textContent ?? "").trim(),
      ),
  );
}

/** The rows of the sheet "Add to <place>", by their nouns: opens it, reads it and closes it again. */
async function sheetRows(page: Page): Promise<string[]> {
  const sheet = await addHere(page);
  const names = await sheet.locator("li > :is(a, button)").evaluateAll((els) =>
    els.map((el) => {
      const id = el.getAttribute("aria-labelledby") ?? "";
      return (document.getElementById(id)?.textContent ?? "").trim();
    }),
  );
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  return names;
}

const sheetOf = (page: Page, name: string | RegExp) =>
  page.getByRole("dialog", { name });

/** The labels sheet of a storage box. */
const labelsSheet = (page: Page, box: Place) =>
  sheetOf(page, `Labels for ${box.name}`);

/** The places directly in a box, as the API lists them (`children` of the place). */
async function childrenOf(app: App, box: Place): Promise<Place[]> {
  const found = await app.api.get<{ children: Place[] }>(
    `/api/v1/locations/${box.id}`,
  );
  return found.children;
}

/** The labels the fake printer was given since `before`. */
async function newBlocks(before: number): Promise<string[]> {
  return (await fakePrinter.snapshot()).labels.slice(before);
}

const labelCount = async () => (await fakePrinter.snapshot()).labels.length;

/** Opens "Print labels" on the box's page and waits for the sheet to show its plan. */
async function openLabels(app: App, box: Place): Promise<Locator> {
  const { page } = app;
  await app.visit(`/places/${box.code}`);
  await page.getByRole("button", { name: "Print labels" }).click();
  const sheet = labelsSheet(page, box);
  await expect(sheet).toBeVisible();
  await expect(
    sheet.locator("section[data-labels-size]").first(),
  ).toBeVisible();
  return sheet;
}

/** The row of a label in the sheet: its checkbox's list item, or the plain item. */
const row = (sheet: Locator, name: string) =>
  sheet.getByRole("listitem").filter({
    has: sheet.page().getByText(name, { exact: true }),
  });

test("1 and 2. Add place makes a storage box and opens it on its empty state", async ({
  app,
  page,
}) => {
  const m = await begin(app);
  await app.visit(`/places/${m.shelf.code}`);
  await app.hydrated();
  await addHere(page, "Place inside");
  const sheet = sheetOf(page, `Add place inside ${m.shelf.name}`);
  await expect(sheet).toBeVisible();
  await sheet.getByLabel("Kind").selectOption({ label: "Storage box" });
  await expect(
    sheet.getByText(
      "A box with no compartments, for bags of mixed things. A box with compartments is an organiser box: use Add organiser box.",
    ),
  ).toBeVisible();
  await sheet.getByLabel("Name").fill(m.box.name);
  await sheet.getByLabel("Description").fill("Cables and cards");
  await sheet.getByRole("button", { name: "Add place", exact: true }).click();

  // The app opens the new box: its heading, and an address that is not the shelf's.
  await expect(
    page.getByRole("heading", { name: m.box.name, level: 1 }),
  ).toBeVisible();
  await expect(page).not.toHaveURL(new RegExp(`/places/${m.shelf.code}$`));
  await expect(page).toHaveURL(/\/places\/[0-9A-Z]{6}$/);
  const code = new URL(page.url()).pathname.split("/").pop() ?? "";
  m.box = { ...m.box, code };
  const found = await app.api.get<{ id: string }>(`/api/v1/locations/${code}`);
  m.box.id = found.id;
  // The subtitle of the page; the place tree (hidden on a phone) says it too.
  await expect(
    page.getByText("Cables and cards").locator("visible=true").first(),
  ).toBeVisible();
  await expect(page.getByText("No bags yet")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Add bags" }).first(),
  ).toBeVisible();
  // After a storage box the toast has no action: the app is already on its page.
  await expect(toast(page, `Added ${m.box.name}.`)).toBeVisible();
  await expect(
    toast(page, `Added ${m.box.name}.`).getByRole("button"),
  ).toHaveCount(0);
});

test("3. Add bags: fields per bag, what was typed is kept, Undo, and the rows in number order", async ({
  app,
  page,
}) => {
  const m = await begin(app);
  await app.visit(`/places/${m.box.code}`);
  await app.hydrated();
  // The empty state's button is the page's primary; the bar's Add here is secondary.
  const emptyState = page.getByRole("button", { name: "Add bags" });
  await expect(emptyState).toHaveCount(1);
  await expect(emptyState).toHaveClass(/bg-accent/);
  await expect(
    page.getByRole("button", { name: "Add here", exact: true }),
  ).not.toHaveClass(/bg-accent/);
  const open = async () => {
    await emptyState.click();
    const sheet = sheetOf(page, `Add bags to ${m.box.name}`);
    await expect(sheet).toBeVisible();
    return sheet;
  };
  const fill = async (sheet: Locator) => {
    const more = sheet.getByRole("button", { name: "One bag more" });
    await more.click();
    await more.click();
    await expect(
      sheet.getByRole("spinbutton", { name: "How many bags" }),
    ).toHaveValue("3");
    await sheet.getByLabel("Bag 1", { exact: true }).fill("USB cables");
    await sheet.getByLabel("Bag 3", { exact: true }).fill("SD cards");
  };

  let sheet = await open();
  await expect(sheet.getByRole("button", { name: "Add 1 bag" })).toBeVisible();
  await fill(sheet);
  // Lowering the count hides the last field; raising it brings back what was typed.
  await sheet.getByRole("button", { name: "One bag fewer" }).click();
  await expect(sheet.getByLabel("Bag 3", { exact: true })).toHaveCount(0);
  await sheet.getByRole("button", { name: "One bag more" }).click();
  await expect(sheet.getByLabel("Bag 3", { exact: true })).toHaveValue(
    "SD cards",
  );
  await sheet.getByRole("button", { name: "Add 3 bags" }).click();
  const added = toast(page, `Added Bags 1 to 3 to ${m.box.name}.`);
  await expect(added).toBeVisible();
  await added.getByRole("button", { name: "Undo" }).click();
  await expect(toast(page, "Undone.")).toBeVisible();
  await expect(page.getByText("No bags yet")).toBeVisible();

  // Again: the numbers come back, because nothing that still exists carries them.
  sheet = await open();
  await fill(sheet);
  await sheet.getByRole("button", { name: "Add 3 bags" }).click();
  await expect(
    toast(page, `Added Bags 1 to 3 to ${m.box.name}.`),
  ).toBeVisible();
  const rows = page.getByRole("list").filter({
    has: page.getByRole("link", { name: /^Bag 1,/ }),
  });
  await expect(rows.getByRole("link")).toHaveCount(3);
  const names = await rows
    .getByRole("link")
    .evaluateAll((links) =>
      links.map(
        (link) =>
          (link.getAttribute("aria-label") ?? link.textContent ?? "")
            .trim()
            .split(/[,:]/)[0],
      ),
    );
  expect(names).toEqual(["Bag 1", "Bag 2", "Bag 3"]);
  await expect(rows.getByRole("link", { name: /^Bag 1,/ })).toContainText(
    "USB cables · Empty",
  );
  await expect(
    page.getByRole("heading", { name: `Bags in ${m.box.name}` }),
  ).toBeVisible();
  // The box's own bar counts them, and there is no Labels card.
  await expect(page.getByText("3 BAGS", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Labels" })).toHaveCount(0);
  expect(await rowNames(page)).toEqual([
    "Print labels",
    "Start stock check",
    "Edit place",
  ]);
  expect(await sheetRows(page)).toEqual(["Part", "Tool", "Bags"]);
  // The row is secondary; the only primary of the page was the empty state's, and it is gone: the bar's Add here has it.
  await expect(
    page.locator("[data-place-actions] .bg-accent:visible"),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Add here", exact: true }),
  ).toHaveClass(/bg-accent/);
});

test("4. Print labels with 50 × 40 mm labels off: one section, four labels, one write", async ({
  app,
  page,
}) => {
  const m = await begin(app);
  const sheet = await openLabels(app, m.box);
  const small = sheet.locator('section[data-labels-size="35x15"]');
  await expect(
    small.getByRole("heading", { name: "35 × 15 mm · 4 labels", level: 3 }),
  ).toBeVisible();
  await expect(sheet.locator("section[data-labels-size]")).toHaveCount(1);
  await expect(
    small.getByText(
      `50 × 40 mm labels are turned off in Settings, Labels, so ${m.box.name}'s label is 35 × 15 mm too.`,
    ),
  ).toBeVisible();
  // Label settings' Back comes back to the box: the link says which page it was followed from.
  await expect(
    small.getByRole("link", { name: "Turn on 50 × 40 mm labels" }),
  ).toHaveAttribute(
    "href",
    `/settings/labels?from=${encodeURIComponent(`/places/${m.box.code}`)}`,
  );
  await expect(
    small.getByText("BAG 1 · USB CABLES", { exact: true }),
  ).toBeVisible();
  await expect(small.getByText("No label yet", { exact: true })).toHaveCount(4);
  await expect(small.getByRole("checkbox", { checked: true })).toHaveCount(4);

  const before = await fakePrinter.snapshot();
  await sheet.getByRole("button", { name: "Print 4 labels" }).click();
  await expect(
    sheet
      .getByRole("status")
      .filter({ hasText: "4 labels sent to Workshop Zebra" }),
  ).toBeVisible();
  await expect.poll(labelCount).toBe(before.labels.length + 4);
  const blocks = await newBlocks(before.labels.length);
  for (const block of blocks) expect(block).toMatch(BLOCK);
  expect(blocks.some((block) => block.includes("USB CABLES"))).toBe(true);
  // One write for the four.
  expect((await fakePrinter.snapshot()).connections).toBe(
    before.connections + 1,
  );
  // Every ticked label was sent, so the sheet closes by itself.
  await expect(sheet).toBeHidden({ timeout: 10_000 });
  // Focus is back on the button that opened it, and the short sentence stays as an ink toast that
  // is outside every live region (it was announced in the sheet already).
  await expect(
    page.getByRole("button", { name: "Print labels" }),
  ).toBeFocused();
  await expect(
    page.getByText("4 labels sent to Workshop Zebra.", { exact: true }),
  ).toBeVisible();
  await expect(
    page
      .locator("[role=status], [role=alert], output")
      .filter({ hasText: "4 labels sent to Workshop Zebra." }),
  ).toHaveCount(0);
});

test("5. with 50 × 40 mm labels on, the large roll waits for the owner and nothing is recorded for it", async ({
  app,
  page,
}) => {
  const m = await begin(app);
  try {
    await setLargeLabels(page, true);
    await app.visit(`/places/${m.box.code}`);
    await app.hydrated();
    await addHere(page, "Bags");
    const add = sheetOf(page, `Add bags to ${m.box.name}`);
    await expect(add).toBeVisible();
    await add.getByLabel("Bag 4", { exact: true }).fill("Chargers");
    await add.getByRole("button", { name: "Add 1 bag" }).click();
    await expect(toast(page, `Added Bag 4 to ${m.box.name}.`)).toBeVisible();

    // The toast of the bag just added sits over the foot of the page: open the page again.
    const sheet = await openLabels(app, m.box);
    const small = sheet.locator('section[data-labels-size="35x15"]');
    const large = sheet.locator('section[data-labels-size="50x40"]');
    await expect(
      sheet.getByText("Workshop Zebra has the 35 × 15 mm roll in.", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(small.getByRole("heading", { level: 3 })).toHaveText(
      "35 × 15 mm · 4 labels",
    );
    await expect(large.getByRole("heading", { level: 3 })).toHaveText(
      "50 × 40 mm · 1 label",
    );
    // The bags of step 4 read "Sent ..." and are not ticked; Bag 4 has no label and is.
    await expect(small.getByText(new RegExp(`^Sent ${DATE}$`))).toHaveCount(3);
    await expect(small.getByText("No label yet", { exact: true })).toHaveCount(
      1,
    );
    await expect(small.getByRole("checkbox", { checked: true })).toHaveCount(1);
    await expect(large.getByText(new RegExp(`^Sent ${DATE}$`))).toHaveCount(1);
    await expect(large.getByRole("checkbox", { checked: true })).toHaveCount(0);

    // Tick the box: its size waits for the roll, in its own section, with the steps once.
    await large
      .getByRole("checkbox", { name: m.box.name, exact: true })
      .check();
    await expect(
      large.getByText(
        "This label waits: Workshop Zebra has the 35 × 15 mm roll in.",
      ),
    ).toBeVisible();
    await expect(large.getByText("To print 50 × 40 mm:")).toBeVisible();
    await expect(
      sheet.getByRole("button", { name: "Calibrate", exact: true }),
    ).toHaveCount(1);
    await expect(
      sheet.getByRole("button", { name: "The 50 × 40 mm roll is in" }),
    ).toHaveCount(1);
    await expect(
      large.getByRole("button", { name: "Print it at 35 × 15 mm instead" }),
    ).toBeVisible();
    // The held note is never green.
    const held = large
      .getByRole("status")
      .filter({ hasText: "This label waits" });
    expect(
      await held.evaluate((el) => getComputedStyle(el).backgroundColor),
    ).not.toBe("rgb(61, 190, 110)");

    // The small label goes, the large one stays: one write, and none for the large roll.
    const before = await fakePrinter.snapshot();
    const print = sheet.getByRole("button", {
      name: "Print 1 label of 35 × 15 mm",
    });
    await expect(print).toHaveClass(/bg-accent/);
    await print.click();
    const green = sheet.getByRole("status").filter({
      hasText:
        /^35 × 15 mm label sent to Workshop Zebra \(127\.0\.0\.1:\d+\)\./,
    });
    await expect(green).toBeVisible();
    await expect(green).toContainText(
      "The printer does not confirm a print: check the label that came out.",
    );
    await expect.poll(labelCount).toBe(before.labels.length + 1);
    const first = await newBlocks(before.labels.length);
    expect(first[0]).toMatch(BLOCK);
    expect(first.some((block) => BLOCK_LARGE.test(block))).toBe(false);
    expect((await fakePrinter.snapshot()).connections).toBe(
      before.connections + 1,
    );
    // The sheet stays: a ticked label is left. Bag 4 now reads "Sent", the box's note is as it was.
    await expect(sheet).toBeVisible();
    await expect(small.getByText(new RegExp(`^Sent ${DATE}$`))).toHaveCount(4);
    await expect(
      large.getByText(
        "This label waits: Workshop Zebra has the 35 × 15 mm roll in.",
      ),
    ).toBeVisible();
    // Nothing that can go now is ticked: the one size left waiting is a secondary button.
    const waiting = sheet.getByRole("button", {
      name: "Print 1 label of 50 × 40 mm",
    });
    await expect(waiting).toBeVisible();
    await expect(waiting).not.toHaveClass(/bg-accent/);

    // A press that is only for a waiting size checks the roll again and sends nothing.
    const counted = await fakePrinter.snapshot();
    await waiting.click();
    await expect(
      sheet.getByText(
        "Nothing was sent. Workshop Zebra has the 35 × 15 mm roll in.",
      ),
    ).toBeVisible();
    // Its steps and buttons are in the section, once.
    await expect(
      sheet.getByRole("button", { name: "Calibrate", exact: true }),
    ).toHaveCount(1);
    expect((await fakePrinter.snapshot()).labels).toEqual(counted.labels);

    // The roll is changed and said to be in: the sheet loads its plan again, nothing is sent.
    await sheet
      .getByRole("button", { name: "The 50 × 40 mm roll is in" })
      .click();
    await expect(
      sheet.getByText("Saved: Workshop Zebra has the 50 × 40 mm roll in.", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      sheet.getByText("Workshop Zebra has the 50 × 40 mm roll in.", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(sheet.getByText("This label waits")).toHaveCount(0);
    expect((await fakePrinter.snapshot()).labels).toEqual(counted.labels);
    const go = sheet.getByRole("button", {
      name: "Print 1 label",
      exact: true,
    });
    await expect(go).toHaveClass(/bg-accent/);
    await go.click();
    await expect.poll(labelCount).toBe(counted.labels.length + 1);
    const last = (await newBlocks(counted.labels.length))[0] ?? "";
    expect(last).toMatch(BLOCK_LARGE);
    expect(last).toContain("^PW400");
    await expect(
      sheet
        .getByRole("status")
        .filter({ hasText: "50 × 40 mm label sent to Workshop Zebra" }),
    ).toBeVisible();
    // Nothing ticked is left: the sheet closes by itself.
    await expect(sheet).toBeHidden({ timeout: 10_000 });
  } finally {
    await setLargeLabels(page, false);
  }
});

test("6. 'Print it at 35 × 15 mm instead' moves the box's label to the small roll", async ({
  app,
  page,
}) => {
  const m = await begin(app);
  try {
    await setLargeLabels(page, true);
    const sheet = await openLabels(app, m.box);
    const large = sheet.locator('section[data-labels-size="50x40"]');
    await large
      .getByRole("checkbox", { name: m.box.name, exact: true })
      .check();
    await large
      .getByRole("button", { name: "Print it at 35 × 15 mm instead" })
      .click();
    // The 50 × 40 mm section and its note go; the box is among the small labels.
    await expect(
      sheet.locator('section[data-labels-size="50x40"]'),
    ).toHaveCount(0);
    const small = sheet.locator('section[data-labels-size="35x15"]');
    await expect(small.getByRole("heading", { level: 3 })).toHaveText(
      "35 × 15 mm · 5 labels",
    );
    await expect(
      small.getByRole("checkbox", { name: m.box.name, exact: true }),
    ).toBeChecked();
    const before = await fakePrinter.snapshot();
    await sheet
      .getByRole("button", { name: "Print 1 label", exact: true })
      .click();
    await expect.poll(labelCount).toBe(before.labels.length + 1);
    const sent = await newBlocks(before.labels.length);
    expect(sent[0]).toMatch(BLOCK);
    expect(BLOCK_LARGE.test(sent[0] ?? "")).toBe(false);
    await expect(sheet).toBeHidden({ timeout: 10_000 });
  } finally {
    await setLargeLabels(page, false);
  }
});

test("7. a printer that is off leaves the label waiting in Labels, and the sheet does not offer it again", async ({
  app,
  page,
}) => {
  const m = await begin(app);
  await app.visit(`/places/${m.box.code}`);
  await app.hydrated();
  await addHere(page, "Bags");
  await sheetOf(page, `Add bags to ${m.box.name}`)
    .getByRole("button", { name: "Add 1 bag" })
    .click();
  await expect(toast(page, `Added Bag 5 to ${m.box.name}.`)).toBeVisible();
  try {
    const sheet = await openLabels(app, m.box);
    await expect(sheet.getByRole("checkbox", { checked: true })).toHaveCount(1);
    await fakePrinter.setMode("refuse");
    await sheet
      .getByRole("button", { name: "Print 1 label", exact: true })
      .click();
    const failed = sheet
      .getByRole("alert")
      .filter({ hasText: "Label not sent." });
    await expect(failed).toBeVisible();
    await expect(failed).toContainText("The unsent labels are waiting.");
    await expect(
      failed.getByRole("link", { name: "Open waiting labels" }),
    ).toHaveAttribute("href", "/labels");
    // Never green, and the sheet stays open.
    expect(
      await failed.evaluate((el) => getComputedStyle(el).backgroundColor),
    ).not.toBe("rgb(61, 190, 110)");
    // The row waits in Labels: no checkbox, its state in words, nothing left to print.
    const bag = row(sheet, "Bag 5");
    await expect(bag.getByText("Not sent: waiting in Labels")).toBeVisible();
    await expect(bag.getByRole("checkbox")).toHaveCount(0);
    await expect(sheet.getByRole("checkbox", { checked: true })).toHaveCount(0);
    await expect(
      sheet.getByRole("button", { name: "Print labels", exact: true }),
    ).toBeDisabled();
    await expect(sheet).toBeVisible();
  } finally {
    await fakePrinter.setMode("online");
  }

  // Back online: the label is sent from Labels, once.
  const before = await fakePrinter.snapshot();
  await app.visit("/labels");
  const waiting = page
    .getByRole("listitem")
    .filter({ hasText: "Bag 5" })
    .filter({ hasText: "Not sent" });
  await expect(waiting).toHaveCount(1);
  await waiting.getByRole("button", { name: /^Retry/ }).click();
  await expect.poll(labelCount).toBe(before.labels.length + 1);
  await expect(waiting).toHaveCount(0);
  await page.waitForTimeout(1200);
  expect(await labelCount()).toBe(before.labels.length + 1);

  // The sheet again: Bag 5 reads "Sent", and nothing waits for this box.
  const sheet = await openLabels(app, m.box);
  await expect(
    row(sheet, "Bag 5").getByText(new RegExp(`^Sent ${DATE}$`)),
  ).toBeVisible();
  await expect(sheet.getByText("waiting in Labels")).toHaveCount(0);
  await expect(sheet.getByRole("checkbox", { checked: true })).toHaveCount(0);
  await sheet
    .locator("[data-modal-footer]")
    .getByRole("button", { name: "Close" })
    .click();
  await expect(sheet).toBeHidden();
  // Opening the sheet, closing it and reloading sent nothing.
  expect(await labelCount()).toBe(before.labels.length + 1);
});

test("8. a bag opens on its loose contents card, with Take photo as the one primary, and says where its label stands", async ({
  app,
  page,
}) => {
  const m = await begin(app);
  await app.visit(`/places/${m.box.code}`);
  await page.getByRole("link", { name: /^Bag 2:/ }).click();
  await expect(
    page.getByRole("heading", { name: "Bag 2", level: 1 }),
  ).toBeVisible();
  await app.hydrated();
  const card = page.locator("#loose:visible");
  const take = card.getByRole("button", { name: "Take photo" });
  await expect(take).toBeVisible();
  await expect(take).toHaveClass(/bg-accent/);
  await expect(page.locator(".bg-accent:visible")).toHaveCount(1);
  // The card comes right after the bar, above the label line.
  const bar = await page
    .getByText(new RegExp(`^Bag 2 · Garage ${m.id}`))
    .first()
    .boundingBox();
  const at = await card.boundingBox();
  const line = page.getByText(new RegExp(`^Label: sent ${DATE}\\.$`));
  await expect(line).toBeVisible();
  const lineBox = await line.boundingBox();
  expect(at?.y ?? 0).toBeGreaterThan(bar?.y ?? 1e9);
  expect(lineBox?.y ?? 0).toBeGreaterThan(at?.y ?? 1e9);
  expect(await rowNames(page)).toEqual([
    "Print bag label",
    "Start stock check",
    "Edit place",
  ]);
  expect(await sheetRows(page)).toEqual(["Part", "Tool"]);
  // A bag never shows the word of an item's bag.
  expect(await page.locator("body").innerText()).not.toMatch(/bagged/i);
  // Its label sheet is the single-label popup, titled "Bag label".
  await page.getByRole("button", { name: "Print bag label" }).click();
  await expect(sheetOf(page, "Bag label")).toBeVisible();
  await sheetOf(page, "Bag label")
    .getByRole("button", { name: "Close" })
    .click();
  await expect(sheetOf(page, "Bag label")).toBeHidden();
});

test("9 and 10. a bag is found by a name on its list, and its typed code opens its page", async ({
  app,
  page,
}) => {
  const m = await begin(app);
  const list = await childrenOf(app, m.box);
  const bag = (name: string) => {
    const found = list.find((place) => place.name === name);
    if (!found) throw new Error(`${name} is not in ${m.box.name}`);
    return found;
  };
  await putLooseList(page, e2eEnv("E2E_APP_URL"), bag("Bag 3").id, [
    LISTED(m.id),
    "SD cards",
  ]);
  await app.visit(`/inventory?q=${encodeURIComponent(LISTED(m.id))}`);
  await expect(
    page.getByRole("heading", { name: "Loose contents" }),
  ).toBeVisible();
  const hit = page.getByRole("link", {
    name: new RegExp(`^${m.box.name} / Bag 3:`),
  });
  await expect(hit).toBeVisible();
  await hit.click();
  await expect(page).toHaveURL(
    new RegExp(`/places/${bag("Bag 3").code}\\?find=`),
  );
  await expect(
    page.getByRole("heading", { name: "Bag 3", level: 1 }),
  ).toBeVisible();
  // The description is not searched: only the list is.
  await app.visit(`/inventory?q=${encodeURIComponent(`Chargers ${m.id}`)}`);
  await expect(page.getByRole("link", { name: /Bag 4:/ })).toHaveCount(0);

  // The scanner's typed code opens the bag's page.
  await app.visit("/scan");
  const field = page.getByLabel(/^(Or t|T)ype the code$/);
  await field.fill(String(bag("Bag 1").code).toLowerCase());
  await field.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/places/${bag("Bag 1").code}`));
  await expect(
    page.getByRole("heading", { name: "Bag 1", level: 1 }),
  ).toBeVisible();
});

test("11. moving a bag: no bag to go inside, a taken name is refused, and a bag that moves goes last", async ({
  app,
  page,
}) => {
  const m = await begin(app);
  // A second storage box with one bag, through the API: its bag is "Bag 1".
  const second = await createPlace(app.api, {
    kind: "storage_box",
    name: m.second.name,
    parentId: m.shelf.id,
  });
  m.second = second;
  await app.api.post(`/api/v1/locations/${second.id}/bags`, {
    bags: [{ description: "Other cables" }],
  });
  const inBox = await childrenOf(app, m.box);
  const bagOf = (name: string) => {
    const found = inBox.find((place) => place.name === name);
    if (!found) throw new Error(`${name} is not in ${m.box.name}`);
    return found;
  };

  await app.visit(`/places/${bagOf("Bag 1").code}`);
  await app.hydrated();
  await page.getByRole("button", { name: "Edit place" }).click();
  const move = page.locator("form").filter({
    has: page.getByRole("button", { name: "Move", exact: true }),
  });
  // The Inside options list no bag.
  await move.getByRole("button", { name: /^Inside:/ }).click();
  await move.getByRole("searchbox", { name: "Search places" }).fill("Bag");
  await expect(
    move
      .getByRole("list", { name: "Matching places" })
      .getByRole("button", { name: /^Bag /i }),
  ).toHaveCount(0);
  await move
    .getByRole("searchbox", { name: "Search places" })
    .fill(second.name);
  await move
    .getByRole("list", { name: "Matching places" })
    .getByRole("button", { name: new RegExp(`^Storage box ${second.name}`) })
    .click();
  await move.getByRole("button", { name: "Move", exact: true }).click();
  // Today's refusal: that name is taken there, and nothing moved.
  await expect(
    alert(page, `There is already a place called "Bag 1" here.`),
  ).toBeVisible();
  const still = await app.api.get<{ parentId: string }>(
    `/api/v1/locations/${bagOf("Bag 1").id}`,
  );
  expect(still.parentId).toBe(m.box.id);

  // Bag 2 has no clash: it goes last in the second box.
  await app.visit(`/places/${bagOf("Bag 2").code}`);
  await app.hydrated();
  await page.getByRole("button", { name: "Edit place" }).click();
  await choosePlace(
    page.locator("form").filter({
      has: page.getByRole("button", { name: "Move", exact: true }),
    }),
    {
      label: "Inside",
      search: second.name,
      result: `Storage box ${second.name}`,
    },
  );
  await page.getByRole("button", { name: "Move", exact: true }).click();
  await expect(toast(page, "Moved Bag 2.")).toBeVisible();
  await app.visit(`/places/${second.code}`);
  await expect(
    page.getByRole("heading", { name: `Bags in ${second.name}` }),
  ).toBeVisible();
  const rows = page.getByRole("link", { name: /^Bag \d/ });
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText("Bag 1");
  await expect(rows.nth(1)).toContainText("Bag 2");
});

test("12. deleting a bag whose label was printed says the label will open nothing", async ({
  app,
  page,
}) => {
  const m = await begin(app);
  const bag3 = (await childrenOf(app, m.box)).find(
    (place) => place.name === "Bag 3",
  );
  if (!bag3) throw new Error("Bag 3 is gone");
  await app.visit(`/places/${bag3.code}`);
  await app.hydrated();
  await page.getByRole("button", { name: "Edit place" }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  const confirm = sheetOf(page, "Delete Bag 3?");
  await expect(confirm).toBeVisible();
  await expect(confirm).toContainText(
    // Bag 3 has a list and no photo: only the list is named.
    "This removes it, with its list. Its printed label will then open nothing. It cannot be undone.",
  );
  await confirm.getByRole("button", { name: "Delete" }).click();
  await expect(toast(page, "Deleted Bag 3.")).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/places/${m.box.code}$`));
  // Its code opens nothing now.
  await page.goto(`/i/${bag3.code}`);
  await expect(
    page.getByText("No item or place has this code", { exact: false }),
  ).toBeVisible();
});

test("13. no place screen says 'bagged', and the actions are never clipped at 320, 360, 390 and 768 px", async ({
  app,
  page,
}) => {
  const m = await begin(app);
  const bag = (await childrenOf(app, m.box))[0];
  if (!bag) throw new Error("the box has no bag left");
  for (const width of [320, 360, 390, 768]) {
    await page.setViewportSize({ width, height: 900 });
    for (const [name, path] of [
      ["the box", `/places/${m.box.code}`],
      ["a bag", `/places/${bag.code}`],
    ] as const) {
      await app.visit(path);
      expect(
        await page.locator("body").innerText(),
        `${name} at ${width}`,
      ).not.toMatch(/bagged/i);
      await expect(page.locator("[data-place-actions]:visible")).toBeVisible();
      const looked = await page.evaluate(() => {
        const buttons = [
          ...document.querySelectorAll<HTMLElement>(
            "[data-place-actions] > :is(a, button)",
          ),
        ].filter(
          (el) => !el.closest("dialog") && el.getClientRects().length > 0,
        );
        return {
          count: buttons.length,
          clipped: buttons
            .filter((el) => {
              // Content that spills into the padding does not grow scrollWidth: look where it stands.
              const box = el.getBoundingClientRect();
              const range = document.createRange();
              range.selectNodeContents(el);
              const inner = range.getBoundingClientRect();
              return (
                el.scrollWidth > el.clientWidth ||
                el.scrollHeight > el.clientHeight ||
                box.height < 44 ||
                inner.left - box.left < 4 ||
                box.right - inner.right < 4
              );
            })
            .map(
              (el) =>
                el.getAttribute("aria-label") ?? (el.textContent ?? "").trim(),
            ),
        };
      });
      expect(looked.count, `${name} at ${width}: its row`).toBe(3);
      // The bar's Add here is there too, whole and 52 px.
      const add = page.getByRole("button", { name: "Add here", exact: true });
      await expect(add, `${name} at ${width}: Add here`).toBeVisible();
      expect(
        Math.abs(((await add.boundingBox())?.height ?? 0) - 52),
        `${name} at ${width}: Add here height`,
      ).toBeLessThan(0.5);
      expect(
        looked.clipped,
        `${name} at ${width} px: clipped or short buttons`,
      ).toEqual([]);
    }
  }
});

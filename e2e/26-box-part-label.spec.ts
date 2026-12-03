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
import { setAfterPrint } from "./support/settings";
import { expect, test } from "./support/test";

/**
 * Flow 26: printing a part's label from its compartment. On an organiser box
 * page the selected compartment's card has "Print label" under each item: it
 * opens that item's label block in a sheet ("Part label", "Tool label"), and
 * printing sends the PART's label (the stored part format with the spec and
 * the name), not the box's. "Print box label" in the actions block still
 * prints the box's label.
 */

const NAME = "Heat-set insert";
const SPEC = "M3 x 5 x 4";
/** How the app shows that spec (it normalises the x to ×). */
const SHOWN = "M3×5×4";

async function arrange(app: Parameters<Parameters<typeof test>[2]>[0]["app"]) {
  await app.signIn("/inventory");
  // The popups stay open after a print, so the steps below can look at what
  // they say; the last tests of this file try the default (close).
  await setAfterPrint(app.page, "stay");
  await ensurePrinter(app.api, Number(e2eEnv("E2E_PRINTER_PORT")));
  await fakePrinter.setMode("online");
  const id = tag();
  // Each test has its own room, so "Box 02" is a free name in it.
  const room = await createPlace(app.api, { kind: "room", name: `Room ${id}` });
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
  return { id, box, insert };
}

const labelsSent = async () => (await fakePrinter.snapshot()).labels;

/** The label that arrives after `press`, which must send exactly one. */
async function sentBy(press: () => Promise<void>): Promise<string> {
  await fakePrinter.clearJobs();
  await press();
  await expect.poll(async () => (await labelsSent()).length).toBe(1);
  return (await labelsSent())[0] as string;
}

const preview = (sheet: ReturnType<Page["getByRole"]>) =>
  sheet.getByRole("img", { name: /^Label:/ });

test("a compartment's Print label prints the part's label, and Print box label the box's", async ({
  app,
  page,
}) => {
  const { box, insert } = await arrange(app);
  const payload = `HTTPS://BINDEX.EXAMPLE.COM/I/${insert.code}`;
  await app.visit(`/places/${box.box.code}?cell=B2`);

  // The card of B2 names the button for its item.
  const print = page.getByRole("button", {
    name: `Print label for ${NAME} ${SHOWN}`,
  });
  await expect(print).toBeVisible();
  await print.click();
  const sheet = page.getByRole("dialog", { name: "Part label" });
  await expect(sheet).toBeVisible();
  // The block the item page shows: preview of the part label, bag switch, copies.
  await expect(preview(sheet)).toHaveAttribute("alt", /HEAT-SET INSERT/);
  await expect(
    sheet.getByRole("switch", { name: "In a bag: print quantity on label" }),
  ).toBeVisible();
  await expect(
    sheet.getByText("Copies", { exact: true }).first(),
  ).toBeVisible();

  const part = await sentBy(async () => {
    await sheet
      .getByRole("button", { name: "Print label", exact: true })
      .click();
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: /Label sent to Workshop Zebra/ }),
    ).toBeVisible();
  });
  expect(part).toMatch(/\^XFE:BXP1[ABC]\.ZPL/); // the part format
  expect(part).toContain(payload);
  expect(part).toContain("M3x5x4");
  expect(part).toContain("HEAT-SET INSERT");
  expect(part).not.toContain("BOX 02");
  expect(part).not.toContain("PCS");

  // Closing and reopening reads the block again: a quantity set meanwhile
  // (here through the API) is what the reopened sheet shows.
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toBeHidden();
  const patched = await page.request.patch(`/api/v1/items/${insert.id}`, {
    data: { labelQty: 12 },
    headers: { origin: new URL(page.url()).origin },
  });
  expect(patched.ok(), `PATCH item: ${patched.status()}`).toBe(true);
  await print.click();
  const reopened = page.getByRole("dialog", { name: "Part label" });
  await expect(preview(reopened)).toHaveAttribute("alt", /12 PCS/);
  await reopened.getByRole("button", { name: "Close" }).click();
  await expect(reopened).toBeHidden();

  // Print box label is still the box's own label.
  await page.getByRole("button", { name: "Print box label" }).click();
  const boxSheet = page.getByRole("dialog", { name: "Box label" });
  await expect(boxSheet).toBeVisible();
  const boxLabel = await sentBy(async () => {
    await boxSheet
      .getByRole("button", { name: "Print label", exact: true })
      .click();
  });
  expect(boxLabel).toMatch(/\^XFE:BXL1[ABC]\.ZPL/); // the place format
  expect(boxLabel).toContain("BOX 02");
  expect(boxLabel).toContain("ORGANISER");
  expect(boxLabel).not.toContain("HEAT-SET INSERT");
  expect(boxLabel).not.toContain(payload);
});

test("a compartment with two items offers a Print label for each, and a tool kept in the box gets a Tool label", async ({
  app,
  page,
}) => {
  const { box, insert } = await arrange(app);
  const nut = await createItem(app.api, {
    name: "Brass nut",
    spec: "M4",
    placement: { locationId: cell(box, "B2").id, quantity: 40 },
  });
  const tool = await createItem(app.api, {
    kind: "tool",
    name: "Flush cutters",
    placement: { locationId: box.box.id, quantity: 1 },
  });
  await app.visit(`/places/${box.box.code}?cell=B2`);

  const buttons = page.getByRole("button", { name: /^Print label for / });
  await expect(buttons).toHaveCount(3); // two in B2, one kept in the box itself
  const first = page.getByRole("button", {
    name: `Print label for ${NAME} ${SHOWN}`,
  });
  const second = page.getByRole("button", {
    name: "Print label for Brass nut M4",
  });
  await expect(first).toBeVisible();
  await expect(second).toBeVisible();

  // The second one prints the second item's label.
  await second.click();
  const sheet = page.getByRole("dialog", { name: "Part label" });
  await expect(preview(sheet)).toHaveAttribute("alt", /BRASS NUT/);
  const nutLabel = await sentBy(async () => {
    await sheet
      .getByRole("button", { name: "Print label", exact: true })
      .click();
  });
  expect(nutLabel).toContain(`/I/${nut.code}`);
  expect(nutLabel).toContain("BRASS NUT");
  expect(nutLabel).not.toContain("HEAT-SET INSERT");
  await sheet.getByRole("button", { name: "Close" }).click();

  // The first one prints the first.
  await first.click();
  const again = page.getByRole("dialog", { name: "Part label" });
  const insertLabel = await sentBy(async () => {
    await again
      .getByRole("button", { name: "Print label", exact: true })
      .click();
  });
  expect(insertLabel).toContain(`/I/${insert.code}`);
  expect(insertLabel).not.toContain("BRASS NUT");
  await again.getByRole("button", { name: "Close" }).click();

  // A tool kept in the box itself: a Tool label, in the tool format.
  await page
    .getByRole("button", { name: "Print label for Flush cutters" })
    .click();
  const toolSheet = page.getByRole("dialog", { name: "Tool label" });
  await expect(toolSheet).toBeVisible();
  await expect(
    toolSheet.getByRole("switch", {
      name: "In a bag: print quantity on label",
    }),
  ).toHaveCount(0);
  const toolLabel = await sentBy(async () => {
    await toolSheet
      .getByRole("button", { name: "Print label", exact: true })
      .click();
  });
  expect(toolLabel).toMatch(/\^XFE:BXT1[ABC]\.ZPL/);
  expect(toolLabel).toContain(`/I/${tool.code}`);
  expect(toolLabel).toContain("FLUSH");
});

test("in the sheet, the bag quantity changes the preview and the print, and switching it off removes it", async ({
  app,
  page,
}) => {
  const { box } = await arrange(app);
  await app.visit(`/places/${box.box.code}?cell=B2`);
  await page
    .getByRole("button", { name: `Print label for ${NAME} ${SHOWN}` })
    .click();
  const sheet = page.getByRole("dialog", { name: "Part label" });
  const bag = sheet.getByRole("switch", {
    name: "In a bag: print quantity on label",
  });
  await expect(preview(sheet)).not.toHaveAttribute("alt", /PCS/);
  await expect(bag).not.toBeChecked();

  // On, with a quantity: saved a moment after typing, then the preview reads it.
  await bag.click();
  await sheet.getByRole("textbox", { name: "Pieces in the bag" }).fill("20");
  await expect(
    sheet
      .getByRole("status")
      .filter({ hasText: "Saved. The label shows 20 pcs." }),
  ).toBeVisible();
  await expect(preview(sheet)).toHaveAttribute("alt", /20 PCS/);
  const bagged = await sentBy(async () => {
    await sheet
      .getByRole("button", { name: "Print label", exact: true })
      .click();
  });
  expect(bagged).toContain("20 PCS");

  // Closing and reopening shows what is saved now.
  await sheet.getByRole("button", { name: "Close" }).click();
  await page
    .getByRole("button", { name: `Print label for ${NAME} ${SHOWN}` })
    .click();
  const reopened = page.getByRole("dialog", { name: "Part label" });
  await expect(
    reopened.getByRole("switch", { name: "In a bag: print quantity on label" }),
  ).toBeChecked();
  await expect(preview(reopened)).toHaveAttribute("alt", /20 PCS/);

  // Off: the preview and the print lose the quantity.
  await reopened
    .getByRole("switch", { name: "In a bag: print quantity on label" })
    .click();
  await expect(
    reopened
      .getByRole("status")
      .filter({ hasText: "Saved. The label shows no quantity." }),
  ).toBeVisible();
  await expect(preview(reopened)).not.toHaveAttribute("alt", /PCS/);
  const loose = await sentBy(async () => {
    await reopened
      .getByRole("button", { name: "Print label", exact: true })
      .click();
  });
  expect(loose).toContain("HEAT-SET INSERT");
  expect(loose).not.toContain("PCS");
});

test("with no printer set up the sheet offers Print in browser for that item", async ({
  app,
  page,
  baseURL,
}) => {
  const { box, insert } = await arrange(app);
  const printers = await app.api.get<{ items: { id: string }[] }>(
    "/api/v1/printers",
  );
  try {
    for (const printer of printers.items) {
      const removed = await page.request.delete(
        `/api/v1/printers/${printer.id}`,
        { headers: { origin: baseURL as string } },
      );
      expect(removed.ok(), `delete printer ${printer.id}`).toBe(true);
    }
    await app.visit(`/places/${box.box.code}?cell=B2`);
    await page
      .getByRole("button", { name: `Print label for ${NAME} ${SHOWN}` })
      .click();
    const sheet = page.getByRole("dialog", { name: "Part label" });
    const browser = sheet.getByRole("link", { name: "Print in browser" });
    await expect(browser).toBeVisible();
    await expect(browser).toHaveAttribute(
      "href",
      // Drawn on the box's page, the print page's Back comes back to the box (design: Back goes where the visitor came from).
      new RegExp(
        `^/labels/print\\?item=${insert.code}&copies=1&from=%2Fplaces%2F${box.box.code}$`,
      ),
    );
    await expect(
      sheet.getByRole("button", { name: "Print label", exact: true }),
    ).toHaveCount(0);
    await expect(sheet.getByText("No printer is set up")).toBeVisible();
  } finally {
    await ensurePrinter(app.api, Number(e2eEnv("E2E_PRINTER_PORT")));
  }
});

type Metrics = {
  name: string;
  height: number;
  clientWidth: number;
  scrollWidth: number;
  clientHeight: number;
  scrollHeight: number;
  top: number;
  left: number;
  width: number;
  /** Where the content stands inside the button's border: a content that spills into the padding shows here, not in scrollWidth. */
  insetLeft: number;
  insetRight: number;
};

test("at 320 px every button of the compartment card and of the row of three is at least 44 px tall, whole and on one line", async ({
  app,
  page,
}) => {
  const { box } = await arrange(app);
  await createItem(app.api, {
    name: "Brass nut",
    spec: "M4",
    placement: { locationId: cell(box, "B2").id, quantity: 40 },
  });
  for (const width of [320, 360]) {
    await page.setViewportSize({ width, height: 900 });
    await app.visit(`/places/${box.box.code}?cell=B2`);
    await expect(
      page.getByRole("button", { name: /^Print label for / }),
    ).toHaveCount(2);

    const measure = (locator: ReturnType<Page["locator"]>) =>
      locator.evaluateAll((els): Metrics[] =>
        els.map((el) => {
          const r = el.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(el);
          const inner = range.getBoundingClientRect();
          return {
            insetLeft: Math.round(inner.left - r.left),
            insetRight: Math.round(r.right - inner.right),
            name: (
              el.getAttribute("aria-label") ??
              el.textContent ??
              ""
            ).trim(),
            height: r.height,
            clientWidth: el.clientWidth,
            scrollWidth: el.scrollWidth,
            clientHeight: el.clientHeight,
            scrollHeight: el.scrollHeight,
            top: r.top,
            left: r.left,
            width: r.width,
          };
        }),
      );

    const card = await measure(
      page.locator(
        "a:has-text('Open'), button:has-text('Take out 1'), button:has-text('Print label'), button:has-text('Put something here')",
      ),
    );
    const cardButtons = card.filter((b) =>
      /^(Open|Take out 1|Print label for|Put something here)/.test(b.name),
    );
    // Open and Take out 1 for two items, a Print label for each, and Put something here.
    expect(
      cardButtons.length,
      `${width} px: card buttons`,
    ).toBeGreaterThanOrEqual(7);
    for (const b of cardButtons) {
      const where = `${width} px: "${b.name}"`;
      expect(b.height, `${where} height`).toBeGreaterThanOrEqual(44);
      expect(b.scrollWidth, `${where} clipped`).toBeLessThanOrEqual(
        b.clientWidth,
      );
      expect(b.scrollHeight, `${where} wrapped`).toBeLessThanOrEqual(
        b.clientHeight,
      );
    }
    // Print label sits under its pair, as wide as the pair together.
    const open = cardButtons.find((b) => b.name.startsWith("Open "));
    const takeOut = cardButtons.find((b) => b.name === "Take out 1");
    const printFirst = cardButtons.find((b) =>
      b.name.startsWith("Print label for"),
    );
    if (!open || !takeOut || !printFirst) throw new Error("buttons missing");
    expect(printFirst.top).toBeGreaterThan(open.top + open.height - 1);
    expect(Math.abs(printFirst.left - open.left)).toBeLessThan(1.5);
    expect(
      Math.abs(printFirst.width - (takeOut.left + takeOut.width - open.left)),
    ).toBeLessThan(1.5);

    const actions = await measure(
      page.locator("[data-place-actions] > :is(a, button)"),
    );
    expect(actions.map((b) => b.name)).toEqual([
      "Print box label",
      "Start stock check",
      "Edit box",
    ]);
    for (const b of actions) {
      const where = `${width} px: "${b.name}"`;
      // The content stands inside the padding, not over it.
      expect(b.insetLeft, `${where} content inset left`).toBeGreaterThanOrEqual(
        4,
      );
      expect(
        b.insetRight,
        `${where} content inset right`,
      ).toBeGreaterThanOrEqual(4);
      expect(b.height, `${where} height`).toBeGreaterThanOrEqual(44);
      expect(b.scrollWidth, `${where} clipped`).toBeLessThanOrEqual(
        b.clientWidth,
      );
      expect(b.scrollHeight, `${where} wrapped`).toBeLessThanOrEqual(
        b.clientHeight,
      );
    }
  }
});

/** Open the part sheet of the compartment B2 and press Print label in it. */
async function printFromSheet(
  page: Page,
  box: { box: { code: string | null } },
  mode: "close" | "stay" = "close",
) {
  await page.goto(`/places/${box.box.code}?cell=B2`);
  const opener = page.getByRole("button", {
    name: `Print label for ${NAME} ${SHOWN}`,
  });
  await opener.click();
  const sheet = page.getByRole("dialog", { name: "Part label" });
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: "Print label", exact: true }).click();
  return { opener, sheet, mode };
}

test("the sheet closes 3 s after Label sent, the notice was in the viewport before it closed, focus is back on Print label, and the toast shows", async ({
  app,
  page,
}) => {
  const { box } = await arrange(app);
  await setAfterPrint(page, "close");
  await fakePrinter.clearJobs();
  const { opener, sheet } = await printFromSheet(page, box);

  // The short sentence, on green, with Keep open; it is in view before anything closes.
  const notice = sheet
    .getByRole("status")
    .filter({ hasText: "Label sent to Workshop Zebra." });
  await expect(notice).toBeVisible();
  await expect(notice).toBeInViewport({ ratio: 1 });
  await expect(notice.getByRole("button", { name: "Keep open" })).toBeVisible();
  await expect(notice).not.toContainText("127.0.0.1");
  const green = await notice.evaluate(
    (el) => getComputedStyle(el).backgroundColor,
  );
  expect(green).toBe("rgb(61, 190, 110)");
  const sentAt = Date.now();
  expect((await labelsSent()).length).toBe(1);

  // It is still there after a second and a half, and gone well before six.
  await page.waitForTimeout(1500);
  await expect(sheet).toBeVisible();
  await expect(sheet).toBeHidden({ timeout: 6000 });
  const closedAfter = Date.now() - sentAt;
  expect(closedAfter).toBeGreaterThan(2000);
  expect(closedAfter).toBeLessThan(5000);

  // Focus is back on the button that opened it.
  await expect(opener).toBeFocused();
  // The same short sentence stays as an ink toast that is outside every live region.
  const toast = page.getByText("Label sent to Workshop Zebra.", {
    exact: true,
  });
  await expect(toast).toBeVisible();
  await expect(
    page.locator("[role=status], [role=alert], output").filter({
      hasText: "Label sent to Workshop Zebra.",
    }),
  ).toHaveCount(0);
});

test("Keep open keeps the sheet, with the short sentence and without the button", async ({
  app,
  page,
}) => {
  const { box } = await arrange(app);
  await setAfterPrint(page, "close");
  const { sheet } = await printFromSheet(page, box);
  const notice = sheet
    .getByRole("status")
    .filter({ hasText: "Label sent to Workshop Zebra." });
  await notice.getByRole("button", { name: "Keep open" }).click();
  await expect(notice.getByRole("button", { name: "Keep open" })).toHaveCount(
    0,
  );
  await page.waitForTimeout(4500);
  await expect(sheet).toBeVisible();
  await expect(notice).toBeVisible();
  await expect(notice).toContainText("Label sent to Workshop Zebra.");
});

test("the box's sheet closes after a sent label too, and the toast follows", async ({
  app,
  page,
}) => {
  const { box } = await arrange(app);
  await setAfterPrint(page, "close");
  await app.visit(`/places/${box.box.code}?cell=B2`);
  const opener = page.getByRole("button", { name: "Print box label" });
  await opener.click();
  const sheet = page.getByRole("dialog", { name: "Box label" });
  await sheet.getByRole("button", { name: "Print label", exact: true }).click();
  await expect(
    sheet
      .getByRole("status")
      .filter({ hasText: "Label sent to Workshop Zebra." }),
  ).toBeVisible();
  await expect(sheet).toBeHidden({ timeout: 6000 });
  await expect(opener).toBeFocused();
  await expect(
    page.getByText("Label sent to Workshop Zebra.", { exact: true }),
  ).toBeVisible();
});

import type { Locator, Page } from "@playwright/test";
import { cell, createBox, createItem, createPlace, tag } from "./support/data";
import { expect, test } from "./support/test";

/**
 * Flow 62 (focus): a sheet returns focus to the button that opened it, after
 * Close and after Escape, in Chrome and in WebKit (Safari does not focus a
 * button that is pressed; the shared press path now does). Pressing with a
 * pointer must not start to draw a focus ring: the ring is for the keyboard.
 *
 * Nothing is printed: the label sheet is only opened and closed.
 */

type Opener = { name: string; open: (page: Page) => Promise<Locator> };

/** Has the keyboard-only ring: the 2 px outline of `:focus-visible`. */
const ring = (locator: Locator) =>
  locator.evaluate((element) => ({
    visible: element.matches(":focus-visible"),
    outline: getComputedStyle(element).outlineStyle,
    active: document.activeElement === element,
  }));

async function arrange(app: Parameters<Parameters<typeof test>[2]>[0]["app"]) {
  await app.signIn("/inventory");
  const id = tag();
  const room = await createPlace(app.api, { kind: "room", name: `Room ${id}` });
  const box = await createBox(app.api, {
    name: "Box 02",
    rows: 2,
    cols: 3,
    parentId: room.id,
  });
  const insert = await createItem(app.api, {
    name: `Heat-set insert ${id}`,
    spec: "M3 x 5 x 4",
    placement: { locationId: cell(box, "A1").id, quantity: 12 },
  });
  const empty = box.compartments.find((c) => c.name !== "A1");
  if (!empty) throw new Error("the box has no second compartment");
  return { box, insert, empty };
}

const openers = (world: Awaited<ReturnType<typeof arrange>>): Opener[] => [
  {
    name: "the item page's More actions",
    open: async (page) => {
      await page.goto(`/i/${world.insert.code}`);
      return page.getByRole("button", { name: "More actions" });
    },
  },
  {
    name: "a compartment's Put something here",
    open: async (page) => {
      await page.goto(`/places/${world.box.box.code}?cell=${world.empty.name}`);
      return page.getByRole("button", { name: "Put something here" });
    },
  },
  {
    name: "a label sheet",
    open: async (page) => {
      await page.goto(`/places/${world.box.box.code}?cell=A1`);
      return page.getByRole("button", { name: /^Print label for / });
    },
  },
  {
    name: "Add store link",
    open: async (page) => {
      await page.goto(`/i/${world.insert.code}`);
      return page.getByRole("button", { name: "Add store link" });
    },
  },
];

const NAMES = [
  "the item page's More actions",
  "a compartment's Put something here",
  "a label sheet",
  "Add store link",
];

for (const [index, name] of NAMES.entries()) {
  test(`${name}: focus is on its opener after Close, and after Escape; a pointer press draws no ring`, async ({
    app,
    page,
  }) => {
    const world = await arrange(app);
    const opener = openers(world)[index] as Opener;

    const button = await opener.open(page);
    await app.hydrated();
    await expect(button).toBeVisible();

    // Opened with a pointer, closed with the sheet's Close.
    await button.click();
    const sheet = page.locator("dialog[open]");
    await expect(sheet).toBeVisible();
    await sheet.getByRole("button", { name: "Close", exact: true }).click();
    await expect(sheet).toHaveCount(0);
    await expect(button).toBeFocused();
    const afterClose = await ring(button);
    expect(afterClose.active).toBe(true);
    // The press and the return of focus were a pointer's: no ring.
    expect(afterClose.visible, "no :focus-visible after a pointer Close").toBe(
      false,
    );
    expect(afterClose.outline).toBe("none");

    // Opened with a pointer again, closed with Escape.
    await button.click();
    await expect(sheet).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await expect(button).toBeFocused();
  });
}

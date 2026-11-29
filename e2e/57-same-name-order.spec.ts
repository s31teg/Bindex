import type { Locator, Page } from "@playwright/test";
import { cell, createBox, createItem, createPlace, tag } from "./support/data";
import { expect, test } from "./support/test";

/**
 * Flow 57: items of one name come in the order of their sizes, and the names of
 * a box's lists line up (design-spec amendment 37).
 *
 * - eleven "D3 Dowel Pin" of whole-number sizes typed in no order, with an
 *   M2.5 and an M10 among others and one with no size, come in the order a
 *   person counts (3×6, 3×8, 3×10 ... 3×50, then the letters, then no size),
 *   on the phone's Inventory list and in the REST list;
 * - on a box's page the list "In the compartments", the card of the selected
 *   compartment and the card of the box's own items start every name at one
 *   place, with a picture or without, at 390 px and at 320 px (where the
 *   list leaves its pictures out).
 *
 * Every spec finds its own items by a tag.
 */

const SPECS = [
  "3×40",
  "3×10",
  "M10×20",
  "3×35",
  "3×50",
  "3×16",
  "M2.5×12",
  "3×20",
  "3×25",
  "BT3×8",
  "3×30",
  "3×8",
  "M2×6",
  "3×6",
  "3×12",
  "",
];
/** As a person counts them, and what the list shows for each ("" is no size). */
const COUNTED = [
  "3×6",
  "3×8",
  "3×10",
  "3×12",
  "3×16",
  "3×20",
  "3×25",
  "3×30",
  "3×35",
  "3×40",
  "3×50",
  "BT3×8",
  "M2×6",
  "M2.5×12",
  "M10×20",
  "",
];

async function seedPins(app: Parameters<typeof createItem>[0], id: string) {
  for (const spec of SPECS) {
    await createItem(app, {
      name: "D3 Dowel Pin",
      tags: [id],
      ...(spec ? { spec } : {}),
    });
  }
}

test.describe("phone 390", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("Inventory and the REST list put one name's items in size order", async ({
    app,
    page,
  }) => {
    await app.signIn("/inventory");
    const id = tag();
    await seedPins(app.api, id);

    await app.visit(`/inventory?q=${id}`);
    const rows = page
      .getByRole("list", { name: "Inventory" })
      .getByRole("listitem");
    await expect(rows).toHaveCount(SPECS.length);
    const shown = await rows.evaluateAll((items) =>
      items.map(
        (row) => row.querySelector(".type-spec")?.textContent?.trim() ?? "",
      ),
    );
    expect(shown).toEqual(COUNTED);

    const listed = await app.api.get<{ items: { spec: string | null }[] }>(
      `/api/v1/items?q=${id}&limit=100`,
    );
    expect(listed.items.map((item) => item.spec ?? "")).toEqual(COUNTED);

    // Three at a time, by the cursor, the order is the same one.
    const paged: string[] = [];
    let cursor: string | null = null;
    do {
      const page3: {
        items: { spec: string | null }[];
        nextCursor: string | null;
      } = await app.api.get(
        `/api/v1/items?q=${id}&limit=3${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
      );
      paged.push(...page3.items.map((item) => item.spec ?? ""));
      cursor = page3.nextCursor;
    } while (cursor);
    expect(paged).toEqual(COUNTED);
    await app.check();
  });
});

/** The x of each name in `scope`, rounded to a pixel. */
async function nameLefts(scope: Locator, names: string[]): Promise<number[]> {
  return scope.evaluateAll(
    (els, wanted) =>
      els
        .filter((el) => wanted.some((n) => el.textContent?.trim() === n))
        .map((el) => Math.round(el.getBoundingClientRect().left)),
    names,
  );
}

const NAMES = [
  "Round Threaded Brass Heat-Insert Nut",
  "Compression Spring",
  "Kapton Tape",
  "Socket Head Cap Screw",
];

async function seedBox(app: Parameters<typeof createItem>[0], id: string) {
  const room = await createPlace(app, { kind: "room", name: `Room ${id}` });
  const box = await createBox(app, {
    name: "Box 01",
    rows: 1,
    cols: 3,
    parentId: room.id,
  });
  const make = (
    name: string,
    where: string | null,
    spec: string,
    material?: string,
  ) =>
    createItem(app, {
      name,
      tags: [id],
      spec,
      ...(material ? { material } : {}),
      placement: {
        locationId: where ? cell(box, where).id : box.box.id,
        quantity: 12,
      },
    });
  // A drawn part, two with no picture, and a drawn one with a long name that wraps.
  await make("Round Threaded Brass Heat-Insert Nut", "A1", "M3×5×4", "Brass");
  await make("Compression Spring", "B1", "8×20");
  await make("Kapton Tape", "C1", "10mm × 33m");
  await make("Socket Head Cap Screw", "C1", "M3×8", "Black Oxide");
  // The box's own items: one drawn (a socket head cap screw), one not.
  await make("Socket Head Cap Screw", null, "M3×4", "Black Oxide");
  await make("Compression Spring", null, "6×15");
  return box;
}

const lists = (page: Page) =>
  page.getByRole("region", { name: "In the compartments" });

for (const width of [390, 320]) {
  test.describe(`phone ${width}`, () => {
    test.use({ viewport: { width, height: 844 } });

    test("a box's lists start every name at one place, with a picture or without", async ({
      app,
      page,
    }) => {
      await app.signIn("/inventory");
      const id = tag();
      const box = await seedBox(app.api, id);
      await app.visit(`/places/${box.box.code}`);

      // "In the compartments": the picture's room is kept for the rows with none.
      const list = lists(page);
      await expect(list.getByRole("listitem")).toHaveCount(4);
      const listLefts = await nameLefts(
        list.locator(".type-body-strong"),
        NAMES,
      );
      expect(listLefts).toHaveLength(4);
      expect(new Set(listLefts).size, `list names at ${listLefts}`).toBe(1);
      // Where the pictures show (not under 360 px) the room is the picture's 40 px and its gap.
      const picture = list
        .getByRole("listitem")
        .filter({ hasText: "Round Threaded Brass Heat-Insert Nut" })
        .locator("img[data-part-picture]");
      const room = list.locator("[data-picture-space]");
      await expect(room).toHaveCount(2);
      if (width >= 360) {
        await expect(picture).toBeVisible();
        for (const box of await room.all()) {
          expect(
            await box.evaluate((e) => e.getBoundingClientRect().width),
          ).toBe(40);
        }
      } else {
        await expect(picture).toBeHidden();
        for (const box of await room.all()) await expect(box).toBeHidden();
      }

      // The card of a compartment with a drawn part and one with none.
      await page.getByRole("button", { name: /^C1,/ }).first().click();
      const card = (heading: string | RegExp) =>
        page.locator("section").filter({
          has: page.getByRole("heading", { name: heading }),
        });
      const c1 = card(/^Compartment C1/);
      const c1Lefts = await nameLefts(c1.locator("p.type-body-strong"), NAMES);
      expect(c1Lefts).toHaveLength(2);
      expect(new Set(c1Lefts).size, `card names at ${c1Lefts}`).toBe(1);
      await expect(c1.locator("[data-picture-space]")).toHaveCount(1);

      // The card of the box's own items: a drawn screw and a spring with none.
      const own = card("Kept in the box itself");
      const ownLefts = await nameLefts(
        own.locator("p.type-body-strong"),
        NAMES,
      );
      expect(ownLefts).toHaveLength(2);
      expect(new Set(ownLefts).size, `own names at ${ownLefts}`).toBe(1);
      // The spring has none, so it keeps the room; the card shows the screw's picture at every width.
      await expect(own.locator("[data-picture-space]")).toHaveCount(1);
      await expect(own.locator("img[data-part-picture]")).toBeVisible();
      await app.check();
    });
  });
}

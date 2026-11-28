import type { Locator, Page } from "@playwright/test";
import { createBox, createPlace, tag } from "./support/data";
import { type App, expect, test } from "./support/test";

/**
 * Flow 51: a place with its description, in the place list and the picker.
 *
 * The first line of a place's notes shows after its name on the name's line:
 * "Box 01 – Screws & Nuts". The name is the anchor and is cut only when it is
 * wider than the row by itself; the description takes the rest of the line when
 * at least 6rem is left and is cut with an ellipsis there, and otherwise drops
 * whole onto a line under the name ("Drawer 2 –" / "Hex & Torx"). A screen
 * reader hears "Organiser box Box 01, Screws & Nuts". The place picker shows the
 * same and its search finds a place by a word of its description.
 */

type Parts = {
  nameLeft: number;
  nameRight: number;
  nameTop: number;
  nameBottom: number;
  nameClientWidth: number;
  nameScrollWidth: number;
  descTop: number;
  descLeft: number;
  descRight: number;
  descClientWidth: number;
  descScrollWidth: number;
  rowRight: number;
  text: string;
  descText: string;
  linkHeight: number;
};

/** The geometry of a tree row's name and description, as the browser laid them out. */
async function parts(link: Locator): Promise<Parts> {
  return link.evaluate((a) => {
    const name = a.querySelector<HTMLElement>(".type-body-strong");
    const desc = name?.nextElementSibling as HTMLElement | null;
    // The part of the name that is cut with an ellipsis; the dash is beside it.
    const cut = name?.querySelector<HTMLElement>(".truncate");
    if (!name || !desc || !cut) {
      throw new Error("the row has no name and description");
    }
    // What is drawn: the screen-reader-only kind and comma are left out.
    const visibleText = (el: HTMLElement) => {
      const clone = el.cloneNode(true) as HTMLElement;
      for (const hidden of clone.querySelectorAll(".sr-only")) hidden.remove();
      return clone.textContent ?? "";
    };
    const n = name.getBoundingClientRect();
    const d = desc.getBoundingClientRect();
    return {
      nameLeft: n.left,
      nameRight: n.right,
      nameTop: n.top,
      nameBottom: n.bottom,
      nameClientWidth: cut.clientWidth,
      nameScrollWidth: cut.scrollWidth,
      descTop: d.top,
      descLeft: d.left,
      descRight: d.right,
      descClientWidth: desc.clientWidth,
      descScrollWidth: desc.scrollWidth,
      rowRight: a.getBoundingClientRect().right,
      text: visibleText(name),
      descText: desc.textContent ?? "",
      linkHeight: a.getBoundingClientRect().height,
    };
  });
}

const row = (page: Page, name: RegExp) =>
  page.getByRole("link", { name }).first();

/**
 * Searches the picker for a place with a long name and a description, and
 * checks the row stays inside the list: the name is cut with an ellipsis and
 * the words that matched are still there.
 */
async function longNameInPicker(app: App, page: Page) {
  const api = app.api;
  const id = tag();
  await app.signIn("/places");
  const room = await createPlace(api, { kind: "room", name: `Room ${id}` });
  await createBox(api, {
    name: `Organiser box for small fasteners and other bits ${id}`,
    rows: 2,
    cols: 2,
    notes: `Socket head cap screws ${id}`,
    parentId: room.id,
  });
  await app.visit("/inventory/new");
  await page.getByRole("button", { name: /^Place:/ }).click();
  await page.getByRole("searchbox", { name: "Search places" }).fill(id);
  const list = page.getByRole("list", { name: "Matching places" });
  const hit = list.getByRole("button", {
    name: /^Organiser box Organiser box/,
  });
  await expect(hit).toHaveCount(1);
  const m = await hit.evaluate((button) => {
    const list = button.closest("ul") as HTMLElement;
    const name = button.querySelector<HTMLElement>(
      ".type-body-strong .truncate",
    );
    const desc = button.querySelector<HTMLElement>(".type-body-strong + span");
    if (!name || !desc) throw new Error("the row has no name and description");
    const l = list.getBoundingClientRect();
    const b = button.getBoundingClientRect();
    const d = desc.getBoundingClientRect();
    return {
      listLeft: l.left,
      listRight: l.right,
      buttonLeft: b.left,
      buttonRight: b.right,
      nameCut: name.scrollWidth > name.clientWidth,
      nameRight: name.getBoundingClientRect().right,
      descRight: d.right,
      descWidth: d.width,
      descText: desc.textContent ?? "",
    };
  });
  // The row is as wide as the list, never wider.
  expect(m.buttonLeft).toBeGreaterThanOrEqual(m.listLeft - 0.5);
  expect(m.buttonRight).toBeLessThanOrEqual(m.listRight + 0.5);
  // The name gives way with an ellipsis, inside the row; the description that
  // matched is still shown, whole or cut, on a line of its own.
  expect(m.nameCut).toBe(true);
  expect(m.nameRight).toBeLessThanOrEqual(m.buttonRight + 0.5);
  expect(m.descRight).toBeLessThanOrEqual(m.buttonRight + 0.5);
  expect(m.descWidth).toBeGreaterThan(40);
  expect(m.descText).toBe(`Socket head cap screws ${id}`);
}

test.describe("phone 375", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test("Box 01 with the notes 'Screws & Nuts' reads 'Box 01 – Screws & Nuts' on one line", async ({
    app,
    page,
  }) => {
    const id = tag();
    await app.signIn("/places");
    const room = await createPlace(app.api, {
      kind: "room",
      name: `Room ${id}`,
    });
    const box = await createBox(app.api, {
      name: "Box 01",
      rows: 5,
      cols: 5,
      notes: "Screws & Nuts\nSorted by size, one size to a compartment",
      parentId: room.id,
    });
    await app.visit("/places");

    // A reader hears the kind, the name and the description; the second line
    // is what the box holds, and the dash is not read. (Chrome puts a space
    // before the hidden comma, "Box 01 , Screws & Nuts"; a reader pauses there.)
    // This box by its address: another spec's Box 01 may read the same.
    // (The page holds the tree twice, one copy hidden at this width.)
    const link = page
      .locator(`a[href="/places/${box.box.code}"]:visible`)
      .first();
    await expect(link).toBeVisible();
    await expect(link).toHaveAccessibleName(
      /^Organiser box Box 01 ?, Screws & Nuts[,.]? ?Empty$/,
    );
    await expect(link).toHaveAttribute("href", `/places/${box.box.code}`);

    const p = await parts(link);
    expect(p.text.replace(/\s+/g, " ")).toBe("Box 01 –");
    expect(p.descText).toBe("Screws & Nuts");
    // One line: the description starts on the name's line, after the name.
    expect(Math.abs(p.descTop - p.nameTop)).toBeLessThan(4);
    expect(p.descLeft).toBeGreaterThanOrEqual(p.nameRight);
    // Nothing is cut: the name whole, the description whole.
    expect(p.nameScrollWidth).toBeLessThanOrEqual(p.nameClientWidth);
    expect(p.descScrollWidth).toBeLessThanOrEqual(p.descClientWidth);
    expect(p.descRight).toBeLessThanOrEqual(p.rowRight);
    // Only the first line of the notes is shown.
    await expect(page.getByText("Sorted by size")).toHaveCount(0);

    // The description is muted regular text, the name the strong anchor.
    const weights = await link.evaluate((a) => {
      const name = a.querySelector(".type-body-strong") as HTMLElement;
      const desc = name.nextElementSibling as HTMLElement;
      return [
        Number.parseInt(getComputedStyle(name).fontWeight, 10),
        Number.parseInt(getComputedStyle(desc).fontWeight, 10),
        getComputedStyle(name).color !== getComputedStyle(desc).color,
      ];
    });
    expect(weights).toEqual([600, 400, true]);
  });

  test("a long-named place in the picker's search results stays inside the list, name cut, description kept", async ({
    app,
    page,
  }) => {
    await longNameInPicker(app, page);
  });

  test("the picker shows the description beside the name, and its search finds a place by it", async ({
    app,
    page,
  }) => {
    const id = tag();
    await app.signIn("/places");
    const room = await createPlace(app.api, {
      kind: "room",
      name: `Room ${id}`,
    });
    const word = `Inserts${id}`;
    const box = await createBox(app.api, {
      name: "Box 01",
      rows: 2,
      cols: 2,
      notes: `${word} & Nuts`,
      parentId: room.id,
    });
    await app.visit("/inventory/new");
    await page.getByRole("button", { name: /^Place:/ }).click();
    const search = page.getByRole("searchbox", { name: "Search places" });
    // A word of the description alone finds the box; its path line stays.
    await search.fill(word.toLowerCase());
    const results = page.getByRole("list", { name: "Matching places" });
    const hit = results.getByRole("button", {
      name: new RegExp(`^Organiser box Box 01 ?, ${word} & Nuts`),
    });
    await expect(hit).toHaveCount(1);
    await expect(hit).toContainText(`Room ${id} / Box 01`);
    await expect(
      hit.getByText(`${word} & Nuts`, { exact: true }),
    ).toBeVisible();

    // A code still finds it, and choosing it opens its map.
    await search.fill(box.box.code ?? "");
    await expect(hit).toHaveCount(1);
    await hit.click();
    await expect(
      page.getByRole("group", { name: /compartments$/ }),
    ).toBeVisible();
  });
});

test.describe("phone 320", () => {
  test.use({ viewport: { width: 320, height: 800 } });

  test("a long-named place in the picker's search results stays inside the list at 320", async ({
    app,
    page,
  }) => {
    await longNameInPicker(app, page);
  });

  test("a name that fits the row by itself is never cut, whether or not the dash fits beside it", async ({
    app,
    page,
  }) => {
    const id = tag();
    await app.signIn("/places");
    const room = await createPlace(app.api, {
      kind: "room",
      name: `Parent ${id}`,
    });
    // Names a letter apart, so one of them is within the width of the dash of
    // the row's width: it fits alone but not with the dash beside it.
    for (let k = 0; k < 16; k++) {
      await createPlace(app.api, {
        kind: "shelf",
        name: `Wd Workshop room${"i".repeat(k)}`,
        parentId: room.id,
        notes: `Note ${id} ${k}`,
      });
    }
    await app.visit("/places");
    const shelves = page
      .locator("nav a:visible")
      .filter({ hasText: `Note ${id}` });
    await expect(shelves).toHaveCount(16);
    const rows = await page
      .locator("nav a:visible")
      .filter({ hasText: `Note ${id}` })
      .evaluateAll((links) =>
        links.map((a) => {
          const name = a.querySelector<HTMLElement>(".type-body-strong");
          const cut = name?.querySelector<HTMLElement>(".truncate");
          const dash = cut?.nextElementSibling as HTMLElement | null;
          if (!name || !cut || !dash) throw new Error("no name and dash");
          const root = name.parentElement as HTMLElement;
          return {
            text: cut.textContent ?? "",
            full: cut.scrollWidth,
            shown: cut.clientWidth,
            row: root.clientWidth,
            dash: dash.scrollWidth,
          };
        }),
      );
    expect(rows).toHaveLength(16);
    let inTheWindow = 0;
    for (const r of rows) {
      // (1 px of margin: the widths are rounded to whole pixels.)
      if (r.full + 1 <= r.row) {
        // It fits the row by itself: not one letter of it is cut.
        expect(r.shown, `${r.text} is whole`).toBeGreaterThanOrEqual(r.full);
        if (r.full + r.dash > r.row) inTheWindow += 1;
      }
    }
    // The check is not empty: at least one name fits alone but not with the dash.
    expect(inTheWindow).toBeGreaterThan(0);
  });

  test("four levels deep: every name whole, the description wraps under it when there is no room, no sideways scroll, targets 44 px", async ({
    app,
    page,
  }) => {
    const id = tag();
    await app.signIn("/places");
    const workshop = await createPlace(app.api, {
      kind: "room",
      name: "Workshop",
      notes: `Garage, back half ${id}`,
    });
    const shelf = await createPlace(app.api, {
      kind: "shelf",
      name: "Shelf A",
      parentId: workshop.id,
      notes: `Left wall, above the bench ${id}`,
    });
    const cabinet = await createPlace(app.api, {
      kind: "cabinet",
      name: "Tool cabinet",
      parentId: shelf.id,
    });
    const drawer = await createPlace(app.api, {
      kind: "drawer",
      name: "Drawer 2",
      parentId: cabinet.id,
      notes: `Hex & Torx ${id}`,
    });
    await createBox(app.api, {
      name: "Box 07",
      rows: 2,
      cols: 2,
      parentId: drawer.id,
      notes: `Screws & Nuts ${id}`,
    });
    const long = await createPlace(app.api, {
      kind: "other",
      name: `Organiser box for small parts and the odd bits ${id}`,
      parentId: cabinet.id,
      notes: `Socket head cap screws ${id}`,
    });
    await app.visit("/places");

    const rows = {
      workshop: row(
        page,
        new RegExp(`^Room Workshop ?, Garage, back half ${id}`),
      ),
      shelf: row(
        page,
        new RegExp(`^Shelf Shelf A ?, Left wall, above the bench ${id}`),
      ),
      drawer: row(page, new RegExp(`^Drawer Drawer 2 ?, Hex & Torx ${id}`)),
      box: row(
        page,
        new RegExp(`^Organiser box Box 07 ?, Screws & Nuts ${id}`),
      ),
      long: row(
        page,
        new RegExp(`^.* ${long.name} ?, Socket head cap screws ${id}`),
      ),
    };
    for (const link of Object.values(rows)) await expect(link).toBeVisible();

    const got = Object.fromEntries(
      await Promise.all(
        Object.entries(rows).map(async ([key, link]) => [
          key,
          await parts(link),
        ]),
      ),
    ) as Record<keyof typeof rows, Parts>;

    for (const [key, p] of Object.entries(got)) {
      // A name that fits the row is shown whole; the description is the part
      // that gives way, and nothing is wider than the row.
      expect(p.nameRight, `${key} name inside the row`).toBeLessThanOrEqual(
        p.rowRight + 0.5,
      );
      expect(
        p.descRight,
        `${key} description inside the row`,
      ).toBeLessThanOrEqual(p.rowRight + 0.5);
      // Each row is at least 44 px tall (a target).
      expect(p.linkHeight, `${key} row height`).toBeGreaterThanOrEqual(44);
    }

    // The names that fit are not cut at all.
    for (const key of ["workshop", "shelf", "drawer", "box"] as const) {
      expect(
        got[key].nameScrollWidth,
        `${key} name is whole`,
      ).toBeLessThanOrEqual(got[key].nameClientWidth);
    }

    // Deep enough that less than 6rem is left: the description drops under the
    // name (the dash stays at the end of the name's line).
    expect(got.drawer.descTop).toBeGreaterThanOrEqual(
      got.drawer.nameBottom - 2,
    );
    expect(got.drawer.text.replace(/\s+/g, " ")).toBe("Drawer 2 –");
    expect(got.drawer.descText).toBe(`Hex & Torx ${id}`);
    // The rule, for every row: the description is on the name's line only
    // with at least 6rem (96 px) for it, and drops under the name otherwise.
    for (const [key, p] of Object.entries(got)) {
      const sameLine = Math.abs(p.descTop - p.nameTop) < 4;
      if (sameLine) {
        expect(
          p.descClientWidth,
          `${key} description beside its name`,
        ).toBeGreaterThanOrEqual(95.5);
      } else {
        expect(
          p.descTop,
          `${key} description under its name`,
        ).toBeGreaterThanOrEqual(p.nameBottom - 2);
      }
    }

    // A name wider than the row by itself is cut with an ellipsis, and its
    // description is on the line under it.
    expect(got.long.nameScrollWidth).toBeGreaterThan(got.long.nameClientWidth);
    expect(got.long.descTop).toBeGreaterThanOrEqual(got.long.nameBottom - 2);

    // Every control in the tree is a 44 px target, and the page does not scroll sideways.
    const targets = await page
      .getByRole("navigation", { name: "Places" })
      .locator("a, button")
      .evaluateAll((els) =>
        els.map((el) => {
          const r = el.getBoundingClientRect();
          return { w: r.width, h: r.height };
        }),
      );
    for (const t of targets) {
      expect(t.h).toBeGreaterThanOrEqual(44);
      expect(t.w).toBeGreaterThanOrEqual(44);
    }
    // app.check (end of the test) fails a document that overflows sideways.
  });
});

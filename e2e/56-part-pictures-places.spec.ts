import type { Locator, Page } from "@playwright/test";
import { cell, createBox, createItem, createPlace, tag } from "./support/data";
import { expect, test } from "./support/test";
import { choosePlace, mapCells, startsWith } from "./support/ui";

/**
 * Flow 56: pictures of parts where flow 55 does not look, and what goes wrong.
 *
 * The place picker's map and the page of a shelf draw the part with its real
 * material (a black part is black, a nylon nut and a tool have none: a wrong
 * picture is worse than none). The sizes the strip needs one line for, at 375
 * px. A black part is darker than steel in the dark scheme too. A picture that
 * fails to load leaves nothing behind. Each spec checks the address of the
 * picture (type, thread, length, material), not only that something loaded.
 */

const pictures = (scope: Locator | Page) =>
  scope.locator("img[data-part-picture]");

const srcOf = (img: Locator) =>
  img.evaluate((el: HTMLImageElement) => decodeURIComponent(el.currentSrc));

async function loaded(img: Locator): Promise<void> {
  await img.scrollIntoViewIfNeeded();
  await expect
    .poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth))
    .toBeGreaterThan(0);
}

type Api = Parameters<typeof createBox>[0];

/** A box whose cells hold a black screw, a brass nut, a nylon nut and a tool. */
async function materialsBox(api: Api) {
  const id = tag();
  const room = await createPlace(api, { kind: "room", name: `Room ${id}` });
  const box = await createBox(api, {
    name: `Mix ${id}`,
    rows: 3,
    cols: 2,
    parentId: room.id,
  });
  const put = (
    name: string,
    where: string,
    rest: {
      spec?: string;
      material?: string;
      kind?: "part" | "tool";
    },
  ) =>
    createItem(api, {
      name,
      tags: [id],
      placement: { locationId: cell(box, where).id, quantity: 5 },
      ...rest,
    });
  await put("Socket Head Cap Screw", "A1", {
    spec: "M3×8",
    material: "Black Oxide",
  });
  await put("Hex Nut", "B1", { spec: "M4", material: "Brass" });
  await put("Hex Nut", "A2", { spec: "M4", material: "Nylon" });
  await put("Hex Key", "B2", { spec: "M3", kind: "tool" });
  await put("Flat Washer", "A3", { spec: "M5", material: "Black Zinc" });
  return { id, room, box };
}

test.describe("phone 430, light: the picker's map draws the real material", () => {
  test.use({ colorScheme: "light", viewport: { width: 430, height: 900 } });

  test("a black screw is black, a brass nut brass, a nylon nut and a tool have none", async ({
    app,
    page,
  }) => {
    await app.signIn("/places");
    const { box } = await materialsBox(app.api);
    await app.visit("/inventory/new");
    await choosePlace(page, {
      label: "Place",
      search: box.box.code ?? "",
      result: `Organiser box ${box.box.name}`,
    });
    await expect(mapCells(page)).toHaveCount(6);

    const strip = (where: string) =>
      pictures(page.getByRole("button", { name: startsWith(`${where},`) }));
    const a1 = strip("A1");
    await expect(a1).toHaveCount(1);
    await loaded(a1);
    expect(await srcOf(a1)).toContain(
      "type=shcs&thread=M3&length=8&material=black&size=44x24",
    );
    const b1 = strip("B1");
    await loaded(b1);
    expect(await srcOf(b1)).toContain(
      "type=nut&thread=M4&material=brass&size=44x24",
    );
    const a3 = strip("A3");
    await loaded(a3);
    expect(await srcOf(a3)).toContain(
      "type=washer&thread=M5&material=black&size=44x24",
    );
    await expect(strip("A2")).toHaveCount(0);
    await expect(strip("B2")).toHaveCount(0);

    // The box page agrees with the picker, cell by cell.
    await app.visit(`/places/${box.box.code}`);
    await expect(mapCells(page)).toHaveCount(6);
    const onPage = pictures(
      page.getByRole("button", { name: startsWith("A1,") }),
    );
    await loaded(onPage);
    expect(await srcOf(onPage)).toContain("material=black");
    await expect(
      pictures(page.getByRole("button", { name: startsWith("A2,") })),
    ).toHaveCount(0);
  });
});

test.describe("phone 375, light: a shelf's page", () => {
  test.use({ colorScheme: "light", viewport: { width: 375, height: 900 } });

  test("its rows show the drawn parts with their material, none for a nylon nut or a bearing, and the names line up", async ({
    app,
    page,
  }) => {
    await app.signIn("/places");
    const id = tag();
    const room = await createPlace(app.api, {
      kind: "room",
      name: `Room ${id}`,
    });
    const shelf = await createPlace(app.api, {
      kind: "shelf",
      name: `Shelf ${id}`,
      parentId: room.id,
    });
    const put = (name: string, rest: { spec?: string; material?: string }) =>
      createItem(app.api, {
        name,
        placement: { locationId: shelf.id, quantity: 4 },
        ...rest,
      });
    await put("Ball Bearing", { spec: "608ZZ" });
    await put("Hex Nut", { spec: "M3", material: "Nylon" });
    await put("Button Head Screw", { spec: "M5×10", material: "Black Oxide" });
    await put("Heat-Set Insert", { spec: "M3×5×4", material: "Brass" });
    await put("Flat Washer", { spec: "M5", material: "Black Zinc" });

    await app.visit(`/places/${shelf.code}`);
    const rows = page.locator('a[href^="/i/"]');
    await expect(rows).toHaveCount(5);
    const row = (name: string) => rows.filter({ hasText: name });

    const screw = pictures(row("Button Head Screw"));
    await expect(screw).toHaveCount(1);
    await loaded(screw);
    expect(await srcOf(screw)).toContain(
      "type=bhcs&thread=M5&length=10&material=black&size=40x40",
    );
    const insert = pictures(row("Heat-Set Insert"));
    await loaded(insert);
    expect(await srcOf(insert)).toContain(
      "type=insert&thread=M3&length=4&od=5&material=brass",
    );
    const washer = pictures(row("Flat Washer"));
    await loaded(washer);
    expect(await srcOf(washer)).toContain(
      "type=washer&thread=M5&material=black",
    );
    await expect(pictures(row("Hex Nut"))).toHaveCount(0);
    await expect(pictures(row("Ball Bearing"))).toHaveCount(0);

    // The rows without a picture keep its room, so every name starts at one x.
    const lefts = await rows.evaluateAll((links) =>
      links.map(
        (a) =>
          a
            .querySelector<HTMLElement>(".type-body-strong")
            ?.getBoundingClientRect().left ?? -1,
      ),
    );
    expect(new Set(lefts.map((x) => Math.round(x))).size).toBe(1);
  });
});

test.describe("phone 375, dark: a 6-column box", () => {
  test.use({ colorScheme: "dark", viewport: { width: 375, height: 900 } });

  test("the strip shows for a size of up to five characters (M3×12, M5×20), sizes alone for six", async ({
    app,
    page,
  }) => {
    await app.signIn("/places");
    const id = tag();
    const room = await createPlace(app.api, {
      kind: "room",
      name: `Room ${id}`,
    });
    const box = await createBox(app.api, {
      name: `Six ${id}`,
      rows: 2,
      cols: 6,
      parentId: room.id,
    });
    const put = (
      name: string,
      where: string,
      spec: string,
      material?: string,
    ) =>
      createItem(app.api, {
        name,
        placement: { locationId: cell(box, where).id, quantity: 20 },
        spec,
        material,
      });
    await put("Button Head Cap Screw", "A1", "M3×8");
    await put("Button Head Cap Screw", "B1", "M3×12", "Black Oxide");
    await put("Socket Head Cap Screw", "C1", "M5×20");
    await put("Hex Nut", "D1", "M3");
    await put("Heat-Set Insert", "E1", "M3×5×4", "Brass");
    await put("Button Head Cap Screw", "F1", "M10×50");
    await app.visit(`/places/${box.box.code}`);
    await expect(mapCells(page)).toHaveCount(12);
    const width = await page
      .getByRole("button", { name: startsWith("A1,") })
      .evaluate((el) => el.getBoundingClientRect().width);
    expect(Math.round(width)).toBe(48);

    const shown = async (where: string) =>
      pictures(
        page.getByRole("button", { name: startsWith(`${where},`) }),
      ).evaluateAll((imgs) =>
        imgs.map((img) => img.getBoundingClientRect().width),
      );
    for (const where of ["A1", "B1", "C1", "D1"]) {
      const widths = await shown(where);
      expect(widths, where).toHaveLength(1);
      expect(widths[0], where).toBeGreaterThan(20);
    }
    // Six characters need two lines: the size alone, as before, with nothing cut.
    for (const where of ["E1", "F1"]) {
      const widths = await shown(where);
      expect(
        widths.every((w) => w === 0),
        where,
      ).toBe(true);
    }
    const overflow = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("[data-map-cell]")].map(
        (el) =>
          el.scrollHeight - el.clientHeight + (el.scrollWidth - el.clientWidth),
      ),
    );
    for (const o of overflow) expect(o).toBeLessThanOrEqual(0);
  });
});

test.describe("phone 390, light: a dowel pin's address", () => {
  test.use({ colorScheme: "light", viewport: { width: 390, height: 844 } });

  test("a dowel picture's address has no thread, and the part's page shows the picture", async ({
    app,
    page,
  }) => {
    await app.signIn("/inventory");
    const id = tag();
    const pin = await createItem(app.api, {
      name: "D3 Dowel Pin",
      spec: "3×16 mm",
      material: "Stainless Steel",
      tags: [id],
    });
    await app.visit(`/inventory?q=${id}`);
    const row = page
      .getByRole("list", { name: "Inventory" })
      .getByRole("listitem")
      .filter({ hasText: "D3 Dowel Pin" });
    const img = pictures(row);
    await expect(img).toHaveCount(1);
    await loaded(img);
    const src = await srcOf(img);
    expect(src).toContain(
      "type=dowel&length=16&od=3&material=steel&size=40x40",
    );
    expect(src).not.toContain("thread=");
    expect(src).toContain("scheme=light");

    await app.visit(`/i/${pin.code}`);
    const hero = pictures(page.locator("main"));
    await expect(hero).toHaveCount(1);
    await loaded(hero);
    expect(await srcOf(hero)).not.toContain("thread=");
  });
});

test.describe("dark scheme: black reads as black", () => {
  test.use({ colorScheme: "dark", viewport: { width: 390, height: 844 } });

  test("a black oxide screw is much darker than a steel one of the same kind, and its outline is lighter than the surface", async ({
    app,
    page,
  }) => {
    await app.signIn("/inventory");
    const id = tag();
    for (const [name, material] of [
      ["Socket Head Cap Screw", "Black Oxide"],
      ["Socket Head Cap Screw", "Zinc Plated"],
    ] as const) {
      await createItem(app.api, {
        name,
        spec: "M3×8",
        material,
        tags: [id],
      });
    }
    await app.visit(`/inventory?q=${id}`);
    const stats = async (material: string) => {
      const img = pictures(
        page
          .getByRole("list", { name: "Inventory" })
          .getByRole("listitem")
          .filter({ hasText: material }),
      );
      await expect(img).toHaveCount(1);
      await loaded(img);
      expect(await srcOf(img)).toContain("scheme=dark");
      return img.evaluate((el: HTMLImageElement) => {
        const canvas = document.createElement("canvas");
        canvas.width = el.naturalWidth;
        canvas.height = el.naturalHeight;
        const context = canvas.getContext("2d") as CanvasRenderingContext2D;
        context.drawImage(el, 0, 0);
        const { data } = context.getImageData(
          0,
          0,
          canvas.width,
          canvas.height,
        );
        let total = 0;
        let count = 0;
        let lit = 0;
        for (let i = 0; i < data.length; i += 4) {
          if ((data[i + 3] as number) < 200) continue;
          const b =
            0.2126 * (data[i] as number) +
            0.7152 * (data[i + 1] as number) +
            0.0722 * (data[i + 2] as number);
          total += b;
          count += 1;
          if (b > 24 + 50) lit += 1;
        }
        return { mean: total / count, lit: lit / count };
      });
    };
    const black = await stats("Black Oxide");
    const steel = await stats("Zinc Plated");
    expect(black.mean).toBeLessThan(steel.mean * 0.7);
    // Its outline and highlights are still clearly lighter than the surface (about 24 of 255).
    expect(black.lit).toBeGreaterThan(0.05);
  });
});

test.describe("a picture that cannot be had", () => {
  test.use({ colorScheme: "dark", viewport: { width: 390, height: 844 } });

  test("is left out: no broken-image icon on the list, the box page or the part's page", async ({
    app,
    page,
  }) => {
    // The 500s are what this spec makes happen, not a fault of the page.
    app.allowConsoleError(/status of 500/);
    await app.signIn("/inventory");
    const id = tag();
    const room = await createPlace(app.api, {
      kind: "room",
      name: `Room ${id}`,
    });
    const box = await createBox(app.api, {
      name: `Fail ${id}`,
      rows: 2,
      cols: 2,
      parentId: room.id,
    });
    const screw = await createItem(app.api, {
      name: "Socket Head Cap Screw",
      spec: "M3×8",
      tags: [id],
      placement: { locationId: cell(box, "A1").id, quantity: 20 },
    });
    // The signed-in session ended, or the server failed: every picture answers 500.
    await page.route("**/api/v1/part-pictures*", (route) =>
      route.fulfill({ status: 500, body: "no" }),
    );

    await app.visit(`/inventory?q=${id}`);
    const row = page
      .getByRole("list", { name: "Inventory" })
      .getByRole("listitem")
      .filter({ hasText: "Socket Head Cap Screw" });
    await expect(row).toHaveCount(1);
    await expect(pictures(row)).toHaveCount(0);
    await expect(row.getByText("M3×8")).toBeVisible();

    await app.visit(`/places/${box.box.code}`);
    await expect(mapCells(page)).toHaveCount(4);
    await expect(pictures(page.locator("main"))).toHaveCount(0);

    await app.visit(`/i/${screw.code}`);
    await expect(
      page.getByRole("heading", { name: "Socket Head Cap Screw" }),
    ).toBeVisible();
    await expect(pictures(page.locator("main"))).toHaveCount(0);
  });
});

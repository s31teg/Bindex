import type { Locator, Page } from "@playwright/test";
import { cell, createBox, createItem, createPlace, tag } from "./support/data";
import { expect, test } from "./support/test";
import { mapCells, startsWith } from "./support/ui";

/**
 * Flow 55: pictures of parts on the screens (design-spec amendment 30).
 *
 * The owner's own parts (Hex Nut M3 Carbon Steel, a BHCS Machine Screw M4×10,
 * the Round Threaded Brass Heat-Insert Nut M3×5×4, a black oxide Socket Head
 * Cap Screw M3×8, a Flat Washer M5) show their drawn pictures in Inventory,
 * under the box map, in the compartment card, on the part's page and in the
 * map's cells; a Deburring Tool, Kapton Tape and a Compression Spring show
 * none. The pictures come from the signed-in route with the long cache header,
 * each colour scheme asks for its own, and at 320 px nothing is cut that must
 * not be and the targets stay 44 px.
 *
 * Every spec finds its own items by a tag, not by a word in the name: a name
 * with a word Bindex does not know would get no picture.
 */

const DRAWN = [
  "BHCS Machine Screw",
  "Flat Washer",
  "Round Threaded Brass Heat-Insert Nut",
  "Socket Head Cap Screw",
  "Hex Nut",
  "D3 Dowel Pin",
  "Round Magnet",
  "Smooth Ball Spring Plunger",
  "Square Nut",
  "Plain Washer",
  "Self Tapping Screw",
  "Self Locking Nut",
];
const UNDRAWN = ["Deburring Tool", "Kapton Tape", "Compression Spring"];
/** Every item the spec makes: the rows of a list that holds only them. */
const TOTAL = DRAWN.length + UNDRAWN.length;

type Seed = {
  id: string;
  box: Awaited<ReturnType<typeof createBox>>;
  codes: Record<string, string>;
};

async function seed(app: Parameters<typeof createBox>[0]): Promise<Seed> {
  const id = tag();
  const room = await createPlace(app, { kind: "room", name: `Room ${id}` });
  const box = await createBox(app, {
    name: "Box 01",
    rows: 5,
    cols: 5,
    notes: "Screws & Nuts",
    parentId: room.id,
  });
  const make = async (
    name: string,
    where: string,
    quantity: number,
    rest: { spec?: string; material?: string; minQty?: number } = {},
  ) =>
    (
      await createItem(app, {
        name,
        tags: [id],
        placement: { locationId: cell(box, where).id, quantity },
        ...rest,
      })
    ).code;
  const codes: Record<string, string> = {};
  codes["Hex Nut"] = await make("Hex Nut", "A5", 20, {
    spec: "M3",
    material: "Carbon Steel",
  });
  codes["BHCS Machine Screw"] = await make("BHCS Machine Screw", "A1", 50, {
    spec: "M4×10",
  });
  codes["Round Threaded Brass Heat-Insert Nut"] = await make(
    "Round Threaded Brass Heat-Insert Nut",
    "B2",
    132,
    { spec: "M3×5×4", material: "Brass" },
  );
  codes["Socket Head Cap Screw"] = await make(
    "Socket Head Cap Screw",
    "C3",
    6,
    {
      spec: "M3×8",
      material: "Black Oxide",
      minQty: 10,
    },
  );
  codes["Flat Washer"] = await make("Flat Washer", "D1", 100, { spec: "M5" });
  codes["Deburring Tool"] = await make("Deburring Tool", "E1", 1);
  codes["Kapton Tape"] = await make("Kapton Tape", "E2", 3, {
    spec: "10mm × 33m",
  });
  codes["Compression Spring"] = await make("Compression Spring", "E3", 12, {
    spec: "8×20",
  });
  // The newer types: a dowel pin, a magnet, a plunger, a square nut and a washer
  // with its own size are drawn, and so are a self-tapping screw that names no
  // head (a button head) and a self-locking nut (a nylon-insert nut).
  codes["D3 Dowel Pin"] = await make("D3 Dowel Pin", "B3", 11, {
    spec: "3×16 mm",
    material: "Stainless Steel",
  });
  codes["Round Magnet"] = await make("Round Magnet", "C1", 20, {
    spec: "10×3 mm",
    material: "Neodymium N52",
  });
  codes["Smooth Ball Spring Plunger"] = await make(
    "Smooth Ball Spring Plunger",
    "C2",
    4,
    { spec: "3×4 mm" },
  );
  codes["Square Nut"] = await make("Square Nut", "B4", 30, {
    spec: "M3",
    material: "Carbon Steel",
  });
  codes["Plain Washer"] = await make("Plain Washer", "B5", 50, {
    spec: "M3×6×0.5",
    material: "Carbon Steel",
  });
  codes["Self Tapping Screw"] = await make("Self Tapping Screw", "E4", 40, {
    spec: "BT3×8",
  });
  codes["Self Locking Nut"] = await make("Self Locking Nut", "E5", 25, {
    spec: "M3",
    material: "Carbon Steel",
  });
  return { id, box, codes };
}

/** The pictures inside a place, and whether each has loaded (a lazy one loads when it is near the screen). */
const pictures = (scope: Locator | Page) =>
  scope.locator("img[data-part-picture]");

async function loaded(img: Locator): Promise<void> {
  await img.scrollIntoViewIfNeeded();
  await expect
    .poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth))
    .toBeGreaterThan(0);
}

/** The row of the phone list that holds `name`. */
const phoneRow = (page: Page, name: string) =>
  page
    .getByRole("list", { name: "Inventory" })
    .getByRole("listitem")
    .filter({ has: page.getByText(name, { exact: true }) });

test.describe("phone 390, dark: the owner's parts", () => {
  test.use({ colorScheme: "dark", viewport: { width: 390, height: 844 } });

  test("Inventory rows: a picture before the name for what is drawn, nothing for the rest, and every name in one column", async ({
    app,
    page,
  }) => {
    await app.signIn("/inventory");
    const { id } = await seed(app.api);
    await app.visit(`/inventory?q=${id}`);

    for (const name of DRAWN) {
      const row = phoneRow(page, name);
      await expect(pictures(row)).toHaveCount(1);
      await loaded(pictures(row));
      await expect(pictures(row)).toHaveAttribute("alt", "");
    }
    for (const name of UNDRAWN) {
      const row = phoneRow(page, name);
      await expect(row).toHaveCount(1);
      await expect(pictures(row)).toHaveCount(0);
    }

    // Rows with no picture keep its room empty, so every name starts at one x.
    const lefts = await page
      .getByRole("list", { name: "Inventory" })
      .getByRole("listitem")
      .evaluateAll((rows) =>
        rows.map(
          (row) =>
            row
              .querySelector<HTMLElement>(".type-body-strong")
              ?.getBoundingClientRect().left ?? -1,
        ),
      );
    expect(lefts).toHaveLength(TOTAL);
    expect(new Set(lefts.map((x) => Math.round(x))).size).toBe(1);

    // A row is still one link, 80 px or more.
    const heights = await page
      .locator('a[href^="/i/"]')
      .evaluateAll((links) =>
        links.map((a) => a.getBoundingClientRect().height),
      );
    for (const h of heights) expect(h).toBeGreaterThanOrEqual(79.5);
  });

  test("the picture's address answers 200 with an image and the immutable cache header", async ({
    app,
    page,
  }) => {
    await app.signIn("/inventory");
    const { id } = await seed(app.api);
    await app.visit(`/inventory?q=${id}`);
    const img = pictures(phoneRow(page, "Socket Head Cap Screw"));
    await loaded(img);
    const src = await img.evaluate((el: HTMLImageElement) => el.currentSrc);
    // The drawing is read from the part: black oxide, length 8, 40 px, the dark scheme.
    expect(src).toContain(
      "type=shcs&thread=M3&length=8&material=black&size=40x40",
    );
    const response = await page.request.get(src);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toBe("image/webp");
    expect(response.headers()["cache-control"]).toBe(
      "private, max-age=31536000, immutable",
    );
  });

  test("the newer types ask for their own addresses: no thread for a dowel pin, a magnet or a plunger", async ({
    app,
    page,
  }) => {
    await app.signIn("/inventory");
    const { id } = await seed(app.api);
    await app.visit(`/inventory?q=${id}`);
    for (const [name, want] of [
      ["D3 Dowel Pin", "type=dowel&length=16&od=3&material=steel&size=40x40"],
      ["Round Magnet", "type=magnet&length=3&od=10&material=steel&size=40x40"],
      [
        "Smooth Ball Spring Plunger",
        "type=plunger&length=4&od=3&material=steel&size=40x40",
      ],
      ["Square Nut", "type=squarenut&thread=M3&material=steel&size=40x40"],
      [
        "Self Tapping Screw",
        "type=btbhcs&length=8&od=3&material=steel&size=40x40",
      ],
      ["Self Locking Nut", "type=nylocnut&thread=M3&material=steel&size=40x40"],
      [
        "Plain Washer",
        "type=washerdim&thread=M3&length=0.5&od=6&material=steel&size=40x40",
      ],
    ] as const) {
      const img = pictures(phoneRow(page, name));
      await loaded(img);
      const src = await img.evaluate((el: HTMLImageElement) => el.currentSrc);
      expect(src, name).toContain(want);
      const response = await page.request.get(src);
      expect(response.status(), name).toBe(200);
      expect(response.headers()["content-type"], name).toBe("image/webp");
    }
  });

  test("the box page: the map's cells, the list under it and the compartment's card", async ({
    app,
    page,
  }) => {
    await app.signIn("/places");
    const { box, codes } = await seed(app.api);
    await app.visit(`/places/${box.box.code}?cell=B2`);
    await expect(mapCells(page)).toHaveCount(25);

    // A cell with a picture: the size, the strip in place of the name, the quantity.
    const a5 = page.getByRole("button", { name: startsWith("A5,") });
    await expect(a5).toHaveAccessibleName("A5, Hex Nut M3, 20 left");
    await expect(pictures(a5)).toHaveCount(1);
    await loaded(pictures(a5));
    expect(
      (await a5.innerText())
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean),
    ).toEqual(["M3", "20"]);
    // A low cell keeps its glyph, its number and its words.
    const c3 = page.getByRole("button", { name: startsWith("C3,") });
    await expect(c3).toHaveAccessibleName(
      "C3, Socket Head Cap Screw M3×8, 6 left, low",
    );
    await expect(c3.getByRole("img", { name: "Low stock" })).toBeVisible();
    await expect(pictures(c3)).toHaveCount(1);
    // A part with no picture: the cell is what it was, size, name, quantity.
    const e3 = page.getByRole("button", { name: startsWith("E3,") });
    await expect(e3).toHaveAccessibleName(
      "E3, Compression Spring 8×20, 12 left",
    );
    await expect(pictures(e3)).toHaveCount(0);
    expect(
      (await e3.innerText())
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean)[0],
    ).toBe("8×20");
    const e1 = page.getByRole("button", { name: startsWith("E1,") });
    await expect(pictures(e1)).toHaveCount(0);

    // The list under the map: a picture in each row of a drawn part, none for the rest.
    const list = page.getByRole("region", { name: "In the compartments" });
    await expect(list.getByRole("listitem")).toHaveCount(TOTAL);
    for (const name of DRAWN) {
      const row = list.getByRole("listitem").filter({ hasText: name });
      await expect(pictures(row)).toHaveCount(1);
      await loaded(pictures(row));
    }
    for (const name of UNDRAWN) {
      const row = list.getByRole("listitem").filter({ hasText: name });
      await expect(pictures(row)).toHaveCount(0);
    }

    // The card of the selected compartment (B2, the insert).
    const card = page
      .getByRole("button", { name: "Take out 1" })
      .locator("xpath=ancestor::div[contains(@class,'flex-col')][1]");
    await expect(card).toContainText("Round Threaded Brass Heat-Insert Nut");
    await expect(pictures(card)).toHaveCount(1);
    await loaded(pictures(card));

    // The part's own page: a larger picture with the name and the size.
    await app.visit(`/i/${codes["Round Threaded Brass Heat-Insert Nut"]}`);
    const hero = pictures(page.locator("main"));
    await expect(hero).toHaveCount(1);
    await loaded(hero);
    expect(await hero.evaluate((el) => el.getBoundingClientRect().width)).toBe(
      120,
    );
    await expect(page.getByText("M3×5×4").first()).toBeVisible();

    // A part with no picture keeps the photo frame on its page.
    await app.visit(`/i/${codes["Compression Spring"]}`);
    await expect(pictures(page.locator("main"))).toHaveCount(0);
    await expect(page.getByRole("img", { name: "No photo yet" })).toBeVisible();
  });

  test("scan result and stock check show the picture too", async ({
    app,
    page,
  }) => {
    await page.addInitScript(() => {
      const devices = navigator.mediaDevices;
      if (!devices) return;
      devices.getUserMedia = () =>
        Promise.reject(
          new DOMException("Requested device not found", "NotFoundError"),
        );
    });
    await app.signIn("/inventory");
    const { codes } = await seed(app.api);

    await page.getByRole("link", { name: "Scan" }).click();
    await expect(page).toHaveURL(/\/scan$/);
    await app.hydrated();
    await page
      .getByLabel("Or type the code")
      .fill(codes["BHCS Machine Screw"] ?? "");
    await page.getByRole("button", { name: "Find" }).click();
    const sheet = page.getByRole("dialog", { name: "Found it" });
    await expect(sheet).toContainText("BHCS Machine Screw");
    await expect(pictures(sheet)).toHaveCount(1);
    await loaded(pictures(sheet));

    // A box with one drawn part: the card of the stock check is that part, with its picture.
    const only = await createBox(app.api, {
      name: `Check ${tag()}`,
      rows: 1,
      cols: 1,
    });
    await createItem(app.api, {
      name: "Button Head Cap Screw",
      spec: "M3×12",
      material: "Black Oxide",
      placement: { locationId: cell(only, "A1").id, quantity: 7 },
    });
    await app.visit(`/places/${only.box.code}`);
    await page.getByRole("link", { name: "Start stock check" }).click();
    await expect(
      page.getByRole("heading", { name: "Stock check", level: 1 }),
    ).toBeVisible();
    await app.hydrated();
    const card = page
      .getByRole("heading", { level: 2 })
      .first()
      .locator("xpath=../..");
    await expect(card).toContainText("Button Head Cap Screw");
    await expect(pictures(card)).toHaveCount(1);
    await loaded(pictures(card));
    const src = await pictures(card).evaluate(
      (el: HTMLImageElement) => el.currentSrc,
    );
    expect(src).toContain(
      "type=bhcs&thread=M3&length=12&material=black&size=64x64",
    );
  });
});

test.describe("desktop 1440: the table's picture column and the panel", () => {
  test.use({
    colorScheme: "dark",
    viewport: { width: 1440, height: 900 },
    isMobile: false,
    hasTouch: false,
    deviceScaleFactor: 1,
  });

  test("a narrow column of pictures before Name, an empty cell where there is none, and the part's picture in the panel", async ({
    app,
    page,
  }) => {
    await app.signIn("/inventory");
    const { id, codes } = await seed(app.api);
    await app.visit(`/inventory?q=${id}`);
    const table = page.getByRole("table", { name: "Inventory" });
    await expect(table.getByRole("columnheader").nth(1)).toHaveText("Picture");
    await expect(table.getByRole("columnheader").nth(2)).toHaveText("Name");
    const rows = table.locator("tbody tr");
    await expect(rows).toHaveCount(TOTAL);
    for (const name of DRAWN) {
      const row = rows.filter({ hasText: name });
      await expect(pictures(row)).toHaveCount(1);
      await loaded(pictures(row));
    }
    for (const name of UNDRAWN) {
      await expect(pictures(rows.filter({ hasText: name }))).toHaveCount(0);
    }
    // Rows are 56 px, with or without a picture, and the names start in one column.
    const facts = await rows.evaluateAll((trs) =>
      trs.map((tr) => ({
        height: tr.getBoundingClientRect().height,
        nameLeft:
          tr.querySelectorAll("td")[2]?.getBoundingClientRect().left ?? -1,
      })),
    );
    for (const f of facts) expect(f.height).toBeGreaterThanOrEqual(55.5);
    expect(new Set(facts.map((f) => Math.round(f.nameLeft))).size).toBe(1);

    // The selected row's panel shows the part's picture, 96 px.
    await app.visit(`/inventory?q=${id}&item=${codes["BHCS Machine Screw"]}`);
    const panel = page.getByRole("complementary");
    const hero = pictures(panel);
    await expect(hero).toHaveCount(1);
    await loaded(hero);
    expect(await hero.evaluate((el) => el.getBoundingClientRect().width)).toBe(
      96,
    );
  });

  test("a 6 x 4 box at desktop width: the strip is 24 px high in a 64 px cell", async ({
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
      name: `Wide ${id}`,
      rows: 4,
      cols: 6,
      parentId: room.id,
    });
    await createItem(app.api, {
      name: "Heat-Insert Nut",
      spec: "M3×5×4",
      material: "Brass",
      placement: { locationId: cell(box, "B1").id, quantity: 20 },
    });
    await app.visit(`/places/${box.box.code}`);
    const b1 = page.getByRole("button", { name: startsWith("B1,") });
    await loaded(pictures(b1));
    const facts = await b1.evaluate((el) => {
      const img = el.querySelector("img") as HTMLImageElement;
      return {
        cellHeight: el.getBoundingClientRect().height,
        imgHeight: img.getBoundingClientRect().height,
        overflowY: el.scrollHeight - el.clientHeight,
      };
    });
    expect(facts.cellHeight).toBeGreaterThanOrEqual(63.5);
    expect(facts.imgHeight).toBe(24);
    expect(facts.overflowY).toBeLessThanOrEqual(0);
  });
});

for (const scheme of ["dark", "light"] as const) {
  test.describe(`colour scheme ${scheme}`, () => {
    test.use({ colorScheme: scheme, viewport: { width: 390, height: 844 } });

    test(`asks for the ${scheme} picture, and a black part is visible on the ${scheme} surface`, async ({
      app,
      page,
    }) => {
      await app.signIn("/inventory");
      const { id } = await seed(app.api);
      await app.visit(`/inventory?q=${id}`);
      const img = pictures(phoneRow(page, "Socket Head Cap Screw"));
      await loaded(img);
      const src = await img.evaluate((el: HTMLImageElement) => el.currentSrc);
      expect(src).toContain(`scheme=${scheme}`);
      expect(src).not.toContain(
        `scheme=${scheme === "dark" ? "light" : "dark"}`,
      );

      // The picture is not lost against its surface: its opaque pixels are
      // lighter than the dark surface (#17181C) or darker than the white one.
      const stats = await img.evaluate((el: HTMLImageElement) => {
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
        return { mean: count ? total / count : -1, count, lit };
      });
      expect(stats.count).toBeGreaterThan(20);
      // The dark surface is about 24 of 255; the white one is 255. A black part
      // stays dark in both (flow 56 compares it with steel); on the dark surface its
      // outline and highlights are what stand out, so look at those.
      if (scheme === "dark")
        expect(stats.lit / stats.count).toBeGreaterThan(0.05);
      else expect(stats.mean).toBeLessThan(255 - 100);
    });
  });
}

test.describe("phone 320, dark: nothing cut, targets of 44 px", () => {
  test.use({ colorScheme: "dark", viewport: { width: 320, height: 700 } });

  test("the map's cells, the list under it, Inventory rows and the part's page", async ({
    app,
    page,
  }) => {
    await app.signIn("/places");
    const { id, box, codes } = await seed(app.api);
    await app.visit(`/places/${box.box.code}?cell=B2`);
    await expect(mapCells(page)).toHaveCount(25);

    // Every cell is 44 px or more and nothing runs out of it, a strip included.
    const cells = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("[data-map-cell]")].map(
        (el) => ({
          id: el.dataset.cellId,
          width: el.getBoundingClientRect().width,
          height: el.getBoundingClientRect().height,
          overflowX: el.scrollWidth - el.clientWidth,
          overflowY: el.scrollHeight - el.clientHeight,
          picture: el.querySelector("img") !== null,
          pictureVisible: (() => {
            const img = el.querySelector("img");
            return img ? img.getBoundingClientRect().width > 0 : false;
          })(),
        }),
      ),
    );
    for (const c of cells) {
      expect(c.width, `cell ${c.id} width`).toBeGreaterThanOrEqual(44);
      expect(c.height, `cell ${c.id} height`).toBeGreaterThanOrEqual(44);
      expect(c.overflowX, `cell ${c.id} sideways`).toBeLessThanOrEqual(0);
      expect(c.overflowY, `cell ${c.id} down`).toBeLessThanOrEqual(0);
    }
    // The cells of drawn parts show their strip, even this narrow (a size on one line decides).
    const a5 = page.getByRole("button", { name: startsWith("A5,") });
    await loaded(pictures(a5));
    expect(
      await pictures(a5).evaluate((el) => el.getBoundingClientRect().width),
    ).toBeGreaterThan(20);
    // The sizes that need two lines keep today's cell: no picture is shown.
    const b2 = cells.find(
      (c) => c.id === box.compartments.find((x) => x.name === "B2")?.id,
    );
    expect(b2?.pictureVisible).toBe(false);

    // The list under the map gives its picture up under 360 px, so the name keeps its room.
    const list = page.getByRole("region", { name: "In the compartments" });
    await expect(pictures(list.getByRole("listitem").first())).toBeHidden();
    const targets = await list
      .getByRole("button")
      .evaluateAll((buttons) =>
        buttons.map((b) => b.getBoundingClientRect().height),
      );
    for (const h of targets) expect(h).toBeGreaterThanOrEqual(71.5);

    // Inventory: rows 80 px or more, the document does not scroll sideways.
    await app.visit(`/inventory?q=${id}`);
    await expect(phoneRow(page, "Hex Nut")).toBeVisible();
    const rows = await page
      .locator('a[href^="/i/"]')
      .evaluateAll((links) =>
        links.map((a) => a.getBoundingClientRect().height),
      );
    expect(rows).toHaveLength(TOTAL);
    for (const h of rows) expect(h).toBeGreaterThanOrEqual(79.5);
    for (const name of DRAWN) await loaded(pictures(phoneRow(page, name)));

    // The part's page: the picture is 96 px under 360 px.
    await app.visit(`/i/${codes["BHCS Machine Screw"]}`);
    const hero = pictures(page.locator("main"));
    await loaded(hero);
    expect(await hero.evaluate((el) => el.getBoundingClientRect().width)).toBe(
      96,
    );
    await app.check();
  });
});

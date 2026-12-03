import sharp from "sharp";
import { pressUntil } from "./support/back";
import {
  barcodesOf,
  cell,
  createBox,
  createItem,
  ean13,
  rememberBarcode,
  tag,
  upcA,
} from "./support/data";
import {
  holdNext,
  installFlightHold,
  releaseAll,
  waitUntilHeld,
} from "./support/flight-hold";
import { tabThroughContent } from "./support/footer-focus";
import { packagingPicture, putPackagingPhoto } from "./support/packaging";
import {
  alertIn,
  codeField,
  escapeSheet,
  expectGreenNote,
  expectNotGreen,
  expectStatusInView,
  footerFacts,
  ledgerOf,
  makeWorld,
  openPutAway,
  printerOnline,
  putSheet,
  putStatus,
  settled,
  typeCode,
  typeCodeEnter,
  whichItemSheet,
  withoutCamera,
} from "./support/put-away";
import { expect, test } from "./support/test";
import { choosePlace, toast } from "./support/ui";

/**
 * Flow 97, the learning half: what Put away does with a barcode Bindex does not
 * know yet, on a phone (390 x 844) with typed codes and no camera. The first
 * test is the owner's own path (section 21, L7): "link a barcode from a package
 * to the bindex label so when more products come i can scan them to add and
 * lookup the location". Every barcode of a test is made for that test.
 */

test.beforeEach(async ({ page }) => {
  await withoutCamera(page);
});

test("the owner's path: a packet nothing knows, Which item is this?, Scan its Bindex label, Remembered, Add; the same packet opens the sheet that says where it goes; Look up finds the item by it", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  await printerOnline(app);
  const world = await makeWorld(app);
  const packet = ean13();
  await openPutAway(app);

  // 1. A packet nothing knows: "Which item is this?", and nothing is written.
  await typeCode(page, packet);
  const which = whichItemSheet(page);
  await expect(which).toBeVisible();
  await settled(which);
  await expect(
    which.getByText(
      `Bindex does not know the barcode ${packet} yet. Choose the item it belongs to, and Bindex will remember it.`,
    ),
  ).toBeVisible();
  expect((await barcodesOf(app.api, world.insert)).length).toBe(0);

  // 2. "Scan its Bindex label": the sheet closes into a wait for the item's label.
  await which.getByRole("button", { name: "Scan its Bindex label" }).click();
  await expect(which).toBeHidden();
  await expect(
    page.getByText(
      "Scan the Bindex label of the item, or of the place it lives in.",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Cancel scanning a label" }),
  ).toBeVisible();
  // Nothing is remembered until the label is scanned.
  expect((await barcodesOf(app.api, world.insert)).length).toBe(0);

  // 3. The item's own label: M31 opens, "Remembered ... for this item." with Undo, and it says where it goes.
  await typeCodeEnter(page, world.insert.code);
  const sheet = putSheet(page);
  await expect(sheet).toBeVisible();
  await settled(sheet);
  await expectGreenNote(
    putStatus(sheet),
    `Remembered ${packet} for this item.`,
    { undo: 52 },
  );
  await expect(
    page.getByRole("button", { name: "Cancel scanning a label" }),
  ).toHaveCount(0);
  await expect(sheet.getByText("Goes in", { exact: true })).toBeVisible();
  await expect(
    sheet.locator("h3", { hasText: `Box ${world.id}` }),
  ).toBeVisible();
  const remembered = await barcodesOf(app.api, world.insert);
  expect(remembered).toEqual([
    expect.objectContaining({ text: packet, source: "scan" }),
  ]);

  // 4. Add what arrived: one receive of the pack at the place it goes.
  await sheet
    .getByRole("button", { name: `Add 20 to Box ${world.id} / B2` })
    .click();
  await expect(putStatus(sheet)).toContainText(
    `Added 20 to Box ${world.id} / B2. 152 there now.`,
  );
  expect(
    (await ledgerOf(app, world.insert)).filter((m) => m.reason === "receive"),
  ).toEqual([
    expect.objectContaining({
      delta: 20,
      locationPath: `Shop ${world.id} / Box ${world.id} / B2`,
    }),
  ]);
  await sheet.getByRole("button", { name: "Done" }).click();
  await expect(sheet).toBeHidden();
  await expect(codeField(page)).toBeFocused();

  // 5. More products come: the same packet opens the sheet that says where it goes, found by its barcode.
  await typeCodeEnter(page, packet);
  await expect(sheet).toBeVisible();
  await settled(sheet);
  await expect(sheet.getByText(`Found by its barcode ${packet}`)).toBeVisible();
  await expect(
    sheet.locator("h3", { hasText: `Box ${world.id}` }),
  ).toBeVisible();
  await expect(sheet.getByText("in B2 now")).toBeVisible();
  await expect(sheet.locator(".type-qty", { hasText: "152" })).toBeVisible();
  await expect(
    sheet.getByRole("button", { name: `Add 20 to Box ${world.id} / B2` }),
  ).toBeVisible();
  await escapeSheet(page);
  await expect(sheet).toBeHidden();
  await expect(codeField(page)).toBeFocused();

  // 6. Look up finds the item by the same barcode.
  await page.getByRole("button", { name: "Look up", exact: true }).click();
  await typeCodeEnter(page, packet);
  const found = page.getByRole("dialog", { name: "Found it" });
  await expect(found).toContainText(world.insert.name);
  await expect(found.getByRole("link", { name: "Open item" })).toHaveAttribute(
    "href",
    `/i/${world.insert.code}?from=%2Fscan`,
  );
  await page.keyboard.press("Escape");
  // Put the stored mode back for the specs that follow.
  await page.getByRole("button", { name: "Look up", exact: true }).click();
});

test("a place's label: it lists what is kept there, the owner chooses, and nothing is remembered before; a wrong scan keeps the wait, Cancel ends it, and a place with nothing in it says so", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  const bolt = await createItem(app.api, {
    name: `Bolt ${world.id}`,
    spec: "M6",
    tags: [world.id],
    placement: { locationId: cell(world.box, "A1").id, quantity: 30 },
  });
  const packet = ean13();
  const a1 = cell(world.box, "A1");
  const empty = cell(world.box, "C2");
  await openPutAway(app);
  await typeCode(page, packet);
  const which = whichItemSheet(page);
  await expect(which).toBeVisible();
  await which.getByRole("button", { name: "Scan its Bindex label" }).click();
  await expect(which).toBeHidden();

  // Something that is not a Bindex label keeps the wait.
  await typeCodeEnter(page, "hello there");
  await expect(
    toast(
      page,
      "That is not a Bindex label. Scan the item's label or its place's, or Cancel.",
    ),
  ).toBeVisible();
  // A code no part or place has keeps it too.
  await typeCodeEnter(page, "ZZZZ22");
  await expect(
    toast(page, "No part or place has the code ZZZZ22."),
  ).toBeVisible();
  // A place with nothing in it keeps it.
  await typeCodeEnter(page, empty.code as string);
  await expect(
    toast(
      page,
      `Nothing is kept in Box ${world.id} / C2. Scan the item's label, or Cancel.`,
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Cancel scanning a label" }),
  ).toBeVisible();

  // The place's label: the place's variant of "Which item is this?", the items kept there, and Close.
  await typeCodeEnter(page, a1.code as string);
  await expect(which).toBeVisible();
  await settled(which);
  await expect(
    which.getByText(
      `Box ${world.id} / A1 holds 1 item. Choose it if the barcode ${packet} is its.`,
    ),
  ).toBeVisible();
  await expect(
    which.getByRole("button", { name: "Scan its Bindex label" }),
  ).toHaveCount(0);
  await expect(
    which.getByRole("button", { name: "Add it to Bindex" }),
  ).toHaveCount(0);
  // Before the choice, no item carries the barcode.
  const none = await app.api.get<{ items: unknown[] }>(
    `/api/v1/items?q=${packet}`,
  );
  expect(none.items).toEqual([]);
  expect((await barcodesOf(app.api, bolt)).length).toBe(0);

  // Choosing the row remembers it, and M31 opens for it.
  await which
    .getByRole("button", { name: new RegExp(`Bolt ${world.id}`) })
    .click();
  const sheet = putSheet(page);
  await expect(sheet).toBeVisible();
  await expect(putStatus(sheet)).toContainText(
    `Remembered ${packet} for this item.`,
  );
  expect(await barcodesOf(app.api, bolt)).toEqual([
    expect.objectContaining({ text: packet, source: "scan" }),
  ]);
  await escapeSheet(page);
  await expect(sheet).toBeHidden();

  // Cancel ends the wait, and remembers nothing.
  const other = ean13();
  await typeCodeEnter(page, other);
  await expect(which).toBeVisible();
  await which.getByRole("button", { name: "Scan its Bindex label" }).click();
  await page.getByRole("button", { name: "Cancel scanning a label" }).click();
  await expect(
    page.getByRole("button", { name: "Cancel scanning a label" }),
  ).toHaveCount(0);
  // Cancel is gone with the wait: focus is in the typed form's code field, never on the page body.
  await expect(codeField(page)).toBeFocused();
  const none2 = await app.api.get<{ items: unknown[] }>(
    `/api/v1/items?q=${other}`,
  );
  expect(none2.items).toEqual([]);
});

test("a name search in Which item is this?: choose, Remembered, Undo forgets, choose again; the item page lists it, and Remove and its Undo work there", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  const nut = await createItem(app.api, {
    name: `Hex nut ${world.id}`,
    spec: "M4",
    tags: [world.id],
    placement: { locationId: cell(world.box, "A1").id, quantity: 40 },
  });
  const nutName = `Hex nut ${world.id} M4`;
  const packet = ean13();
  await openPutAway(app);
  await typeCode(page, packet);
  const which = whichItemSheet(page);
  await expect(which).toBeVisible();
  await settled(which);

  // The search is 250 ms after typing stops; a word that matches nothing says so.
  const find = which.getByLabel("Find the item");
  await find.fill("Xyloqzvw");
  await expect(which.getByText('No item matches "Xyloqzvw".')).toBeVisible();
  await find.fill(`Hex nut ${world.id}`);
  const row = which.getByRole("button", {
    name: new RegExp(`Hex nut ${world.id}`),
  });
  await expect(row).toBeVisible();
  await row.click();

  const sheet = putSheet(page);
  await expect(sheet).toBeVisible();
  await expectGreenNote(
    putStatus(sheet),
    `Remembered ${packet} for this item.`,
    { undo: 52 },
  );
  expect((await barcodesOf(app.api, nut)).map((b) => b.text)).toEqual([packet]);
  // Undo forgets it, and says so in the green note, with nothing more to take back.
  await putStatus(sheet).getByRole("button", { name: "Undo" }).click();
  await expectGreenNote(
    putStatus(sheet),
    `Bindex no longer pairs ${packet} with this item.`,
    { undo: false },
  );
  expect(await barcodesOf(app.api, nut)).toEqual([]);
  await escapeSheet(page);
  await expect(sheet).toBeHidden();

  // Choose again: it is remembered, and stays.
  await typeCodeEnter(page, packet);
  await expect(which).toBeVisible();
  await which.getByLabel("Find the item").fill(`Hex nut ${world.id}`);
  await which
    .getByRole("button", { name: new RegExp(`Hex nut ${world.id}`) })
    .click();
  await expect(putStatus(sheet)).toContainText(
    `Remembered ${packet} for this item.`,
  );
  await escapeSheet(page);
  await expect(sheet).toBeHidden();

  // The item's page lists it: how and when it came, and Remove with its Undo.
  await app.visit(`/i/${nut.code}`);
  const card = page.locator("section", {
    has: page.getByRole("heading", { name: "Barcodes", level: 2 }),
  });
  await expect(card.getByText(packet, { exact: true })).toBeVisible();
  await expect(
    card.getByText(/^Remembered in Put away, \d{1,2} [A-Z][a-z]{2} \d{4}$/),
  ).toBeVisible();
  await card.getByRole("button", { name: `Remove barcode ${packet}` }).click();
  const removed = toast(page, `Removed barcode ${packet} from ${nutName}.`);
  await expect(removed).toBeVisible();
  await expect(card.getByText(packet, { exact: true })).toHaveCount(0);
  expect(await barcodesOf(app.api, nut)).toEqual([]);
  await removed.getByRole("button", { name: "Undo" }).click();
  await expect(card.getByText(packet, { exact: true })).toBeVisible();
  await expect(
    card.getByText(/^Remembered in Put away, \d{1,2} [A-Z][a-z]{2} \d{4}$/),
  ).toBeVisible();
  expect(await barcodesOf(app.api, nut)).toEqual([
    expect.objectContaining({ text: packet, source: "scan" }),
  ]);
});

test('"Bindex already pairs ..." is a plain line in ink: nothing just happened, so it is not the green note and has no Undo', async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  const nut = await createItem(app.api, {
    name: `Hex nut ${world.id}`,
    spec: "M4",
    tags: [world.id],
    placement: { locationId: cell(world.box, "A1").id, quantity: 40 },
  });
  const packet = ean13();
  await openPutAway(app);
  await typeCode(page, packet);
  const which = whichItemSheet(page);
  await expect(which).toBeVisible();
  await settled(which);
  // While the sheet asks which item this is, the packet is paired with the nut from somewhere else.
  await rememberBarcode(app.api, nut, packet);
  await which.getByLabel("Find the item").fill(`Hex nut ${world.id}`);
  await which
    .getByRole("button", { name: new RegExp(`Hex nut ${world.id}`) })
    .click();
  const sheet = putSheet(page);
  await expect(sheet).toBeVisible();
  await expect(putStatus(sheet)).toContainText(
    `Bindex already pairs ${packet} with this item.`,
  );
  await expect(putStatus(sheet)).toHaveAttribute("role", "status");
  await expectNotGreen(putStatus(sheet));
  await expect(putStatus(sheet).getByRole("button")).toHaveCount(0);
  await app.check();
});

// L11: "Remembered ... for this item." and its Undo are in view when the sheet opens, above the Add button.
for (const [width, height] of [
  [390, 844],
  [320, 568],
] as const) {
  test(`L11: just paired, the sentence and its Undo are whole in view above Add when the sheet opens, and Undo's answer is in view too, at ${width} x ${height}`, async ({
    app,
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: "dark" });
    await app.signIn("/inventory");
    const world = await makeWorld(app);
    const nut = await createItem(app.api, {
      name: `Hex nut ${world.id}`,
      spec: "M4",
      tags: [world.id],
      placement: { locationId: cell(world.box, "A1").id, quantity: 40 },
    });
    const packet = ean13();
    await openPutAway(app);
    await typeCode(page, packet);
    const which = whichItemSheet(page);
    await expect(which).toBeVisible();
    await settled(which);
    await which.getByLabel("Find the item").fill(`Hex nut ${world.id}`);
    await which
      .getByRole("button", { name: new RegExp(`Hex nut ${world.id}`) })
      .click();
    const sheet = putSheet(page);
    await expect(sheet).toBeVisible();
    await expect(putStatus(sheet)).toContainText(
      `Remembered ${packet} for this item.`,
    );
    const paired = await expectStatusInView(sheet, "just paired", {
      undo: true,
    });
    // Add is whole in view as well, and the content scrolls under the footer with nothing hidden at its end.
    await expect(
      sheet.getByRole("button", { name: /^Add 1 to Box / }),
    ).toBeInViewport({ ratio: 1 });
    if (width === 320) {
      expect(
        paired.lines,
        "at 320 the sentence is on more than one line",
      ).toBeGreaterThanOrEqual(2);
    }
    const ends = await footerFacts(sheet);
    expect(ends.lastContentBottomAtEnd ?? 0).toBeLessThanOrEqual(
      (ends.footerTopAtEnd ?? 0) + 0.5,
    );
    // Undo forgets it, and what it says is in view too.
    await putStatus(sheet).getByRole("button", { name: "Undo" }).click();
    await expect(putStatus(sheet)).toContainText(
      `Bindex no longer pairs ${packet} with this item.`,
    );
    await expectStatusInView(sheet, "after Undo of the pairing");
    expect(await barcodesOf(app.api, nut)).toEqual([]);
    await app.check();
  });
}

// T1 and T2, with the sentence of a pairing standing in the footer (the footer is then 133 to 149 px tall).
for (const [width, height] of [
  [390, 844],
  [320, 568],
] as const) {
  for (const scheme of ["dark", "light"] as const) {
    test(`T1 and T2: just paired, Tab never leaves a focused control under the footer, and nothing shows in the gutters beside it, at ${width} x ${height} in the ${scheme} scheme`, async ({
      app,
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.emulateMedia({ colorScheme: scheme });
      await app.signIn("/inventory");
      const world = await makeWorld(app);
      await createItem(app.api, {
        name: `Hex nut ${world.id}`,
        spec: "M4",
        tags: [world.id],
        placement: { locationId: cell(world.box, "A1").id, quantity: 40 },
      });
      const packet = ean13();
      await openPutAway(app);
      await typeCode(page, packet);
      const which = whichItemSheet(page);
      await expect(which).toBeVisible();
      await settled(which);
      await which.getByLabel("Find the item").fill(`Hex nut ${world.id}`);
      await which
        .getByRole("button", { name: new RegExp(`Hex nut ${world.id}`) })
        .click();
      const sheet = putSheet(page);
      await expect(putStatus(sheet)).toContainText(
        `Remembered ${packet} for this item.`,
      );
      await settled(sheet);
      const footer = sheet.locator("[data-modal-footer]");
      expect(
        (await footer.boundingBox())?.height ?? 0,
        "the sentence and its Undo make the footer taller than the 81 px that 112 px of room fitted",
      ).toBeGreaterThan(120);

      // T2, first: at rest, nothing of the content shows beside the footer. The gutter on each side of it, for the
      // footer's height, is read from a screenshot's pixels and is the sheet's own surface colour. Pixels are the
      // honest test: a box-shadow is painted but is not part of what elementsFromPoint hits, so asking which element
      // is at that point would answer with the chip underneath even when the shadow hides it.
      const gutters = await sheet.evaluate((dialog) => {
        const f = dialog.querySelector<HTMLElement>("[data-modal-footer]");
        if (!f) return null;
        const fr = f.getBoundingClientRect();
        const dr = dialog.getBoundingClientRect();
        const leftEdge = dr.left + dialog.clientLeft;
        const rightEdge = leftEdge + dialog.clientWidth;
        const top = fr.top + 2;
        const bottom = Math.min(fr.bottom, dr.bottom) - 2;
        // Content that reaches into the right gutter beside the footer (the chip row scrolls to the sheet's edge).
        const reaching = [
          ...dialog.querySelectorAll<HTMLElement>(
            "fieldset button, fieldset a",
          ),
        ]
          .map((el) => el.getBoundingClientRect())
          .filter(
            (r) =>
              r.right > fr.right + 1 && r.bottom > fr.top && r.top < fr.bottom,
          ).length;
        return {
          surface: getComputedStyle(dialog).backgroundColor,
          left: { x: leftEdge, width: fr.left - leftEdge },
          right: { x: fr.right, width: rightEdge - fr.right },
          top,
          height: bottom - top,
          reaching,
          scale: window.devicePixelRatio,
        };
      });
      expect(gutters, "the sheet has a footer").not.toBeNull();
      const g = gutters as NonNullable<typeof gutters>;
      expect(g.left.width, "a gutter on the left").toBeGreaterThanOrEqual(15);
      expect(g.right.width, "a gutter on the right").toBeGreaterThanOrEqual(15);
      if (width === 320) {
        expect(
          g.reaching,
          "at 320 the tail of a chip reaches into the gutter beside the footer",
        ).toBeGreaterThan(0);
      }
      const surface = /rgb\((\d+), (\d+), (\d+)\)/.exec(g.surface);
      expect(
        surface,
        `the sheet's surface is a plain colour (${g.surface})`,
      ).not.toBeNull();
      const want = (surface ?? []).slice(1, 4).map(Number);
      for (const side of ["left", "right"] as const) {
        const area = g[side];
        const png = await page.screenshot({
          clip: { x: area.x, y: g.top, width: area.width, height: g.height },
        });
        const { data, info } = await sharp(png)
          .removeAlpha()
          .raw()
          .toBuffer({ resolveWithObject: true });
        let off = 0;
        for (let i = 0; i < data.length; i += info.channels) {
          if (
            data[i] !== want[0] ||
            data[i + 1] !== want[1] ||
            data[i + 2] !== want[2]
          ) {
            off += 1;
          }
        }
        expect(
          off,
          `the ${side} gutter beside the footer is the sheet's surface colour (${g.surface}) in every pixel (${info.width} x ${info.height} px read)`,
        ).toBe(0);
      }

      // T1: Tab from "Show on the map" through the chips, the stepper's three controls and the label line's Print.
      await sheet.getByRole("link", { name: /^Show on the map/ }).focus();
      const { names, scrolled } = await tabThroughContent(
        page,
        sheet,
        `just paired, ${width} x ${height}`,
      );
      expect(names).toEqual(
        expect.arrayContaining(["Another place…", "One fewer", "One more"]),
      );
      expect(names.some((name) => /^Print/.test(name))).toBe(true);
      if (height === 568) {
        expect(scrolled, "at 320 x 568 the sheet scrolled on the way").toBe(
          true,
        );
      }
      await app.check();
    });
  }
}

test("a barcode two items carry: Which one came in? lists them, choosing opens that item and remembers nothing, and None of these opens Which item is this?", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  const m3 = await createItem(app.api, {
    name: `Hex nut ${world.id}`,
    spec: "M3",
    tags: [world.id],
    placement: { locationId: cell(world.box, "D1").id, quantity: 210 },
  });
  const m4 = await createItem(app.api, {
    name: `Hex nut ${world.id}`,
    spec: "M4",
    tags: [world.id],
    placement: { locationId: cell(world.box, "D2").id, quantity: 95 },
  });
  const shared = ean13();
  await rememberBarcode(app.api, m3, shared);
  await rememberBarcode(app.api, m4, shared);
  await openPutAway(app);
  await typeCode(page, shared);
  const which = page.getByRole("dialog", { name: "Which one came in?" });
  await expect(which).toBeVisible();
  await settled(which);
  await expect(
    which.getByText(`2 items have the barcode ${shared}.`),
  ).toBeVisible();
  await expect(
    which.getByText(
      "The barcode stays on all of them. To take it off one, open that item's page.",
    ),
  ).toBeVisible();
  await expect(
    which.getByRole("button", { name: new RegExp(`Hex nut ${world.id} M3`) }),
  ).toBeVisible();
  await expect(
    which.getByRole("button", { name: new RegExp(`Hex nut ${world.id} M4`) }),
  ).toBeVisible();

  // Choosing opens that item's sheet, found by the barcode, and remembers nothing new.
  await which
    .getByRole("button", { name: new RegExp(`Hex nut ${world.id} M4`) })
    .click();
  const sheet = putSheet(page);
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText(`Found by its barcode ${shared}`)).toBeVisible();
  await expect(
    sheet.locator("h3", { hasText: `Box ${world.id}` }),
  ).toBeVisible();
  await expect(
    sheet.getByRole("link", { name: `Open Hex nut ${world.id} M4` }),
  ).toBeVisible();
  expect((await barcodesOf(app.api, m3)).map((b) => b.text)).toEqual([shared]);
  expect((await barcodesOf(app.api, m4)).map((b) => b.text)).toEqual([shared]);
  await escapeSheet(page);
  await expect(sheet).toBeHidden();

  // None of these: Which item is this? for the same text, with no suggestion.
  await typeCodeEnter(page, shared);
  await expect(which).toBeVisible();
  await which.getByRole("button", { name: "None of these" }).click();
  const unknown = whichItemSheet(page);
  await expect(unknown).toBeVisible();
  await expect(
    unknown.getByText(`Bindex does not know the barcode ${shared} yet.`),
  ).toBeVisible();
  await expect(unknown.getByText("In its photos")).toHaveCount(0);
  await expect(
    unknown.getByRole("button", { name: "Scan its Bindex label" }),
  ).toBeVisible();
});

test("a bare six-character text nothing carries cannot be remembered: the sheet says so, offers only the search, and choosing an item opens it found by name and remembers nothing", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  await openPutAway(app);
  await typeCode(page, "123456");
  const which = whichItemSheet(page);
  await expect(which).toBeVisible();
  await settled(which);
  await expect(
    which.getByText(
      "No Bindex label has the code 123456. If it is printed on the packet, Bindex cannot remember it as a barcode, because it reads like a Bindex label code. Find the item to put it away.",
    ),
  ).toBeVisible();
  await expect(
    which.getByRole("button", { name: "Scan its Bindex label" }),
  ).toHaveCount(0);
  await expect(
    which.getByRole("button", { name: "Add it to Bindex" }),
  ).toHaveCount(0);
  await which.getByLabel("Find the item").fill(`Heat-set insert ${world.id}`);
  await which
    .getByRole("button", { name: new RegExp(`Heat-set insert ${world.id}`) })
    .click();
  const sheet = putSheet(page);
  await expect(sheet).toBeVisible();
  await expect(
    sheet.getByText("Found by name. Check it is the right item."),
  ).toBeVisible();
  await expect(putStatus(sheet)).not.toContainText("Remembered");
  expect(await barcodesOf(app.api, world.insert)).toEqual([]);
  expect((await ledgerOf(app, world.insert)).map((m) => m.reason)).toEqual([
    "initial",
  ]);
});

test("the same barcode in every written form is one: a UPC-A typed, its 13 digits, and a GS1 string of two batches each open the item that carries it", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  const upc = upcA();
  const ean = ean13();
  await rememberBarcode(app.api, world.insert, upc);
  await rememberBarcode(app.api, world.insert, ean);
  await openPutAway(app);
  const sheet = putSheet(page);
  for (const [typed, shown] of [
    [upc, upc],
    [`0${upc}`, `0${upc}`],
    [`(01)0${ean}(10)LOT1`, `(01)0${ean}(10)LOT1`],
    [`(01)0${ean}(10)LOT2`, `(01)0${ean}(10)LOT2`],
  ] as const) {
    await typeCodeEnter(page, typed);
    await expect(sheet, typed).toBeVisible();
    await expect(
      sheet.getByText(`Found by its barcode ${shown}`),
      typed,
    ).toBeVisible();
    await expect(
      sheet.getByRole("link", { name: `Open ${world.insertName}` }),
      typed,
    ).toBeVisible();
    await escapeSheet(page);
    await expect(sheet).toBeHidden();
    await expect(codeField(page)).toBeFocused();
  }
  // Remembering a written form that is already carried is not a second barcode.
  expect((await barcodesOf(app.api, world.insert)).length).toBe(2);
});

test("a photo suggestion: the packet's number is in an item's packaging photo, so Which item is this? offers it under In its photos, and choosing it remembers the number", async ({
  app,
  page,
  baseURL,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  const packet = ean13();
  // A drawn bag with the made-up number printed as a barcode, and the word "illustration".
  const photo = await putPackagingPhoto(
    page,
    String(baseURL),
    world.insert.id,
    { retail: packet },
  );
  expect(photo.decoded.map((code) => code.text)).toContain(packet);
  await openPutAway(app);
  await typeCode(page, packet);
  const which = whichItemSheet(page);
  await expect(which).toBeVisible();
  await settled(which);
  await expect(
    which.getByRole("heading", { name: "In its photos", level: 3 }),
  ).toBeVisible();
  const row = which.getByRole("button", {
    name: new RegExp(`Heat-set insert ${world.id}`),
  });
  await expect(row).toContainText("The barcode is in its photo.");
  expect(await barcodesOf(app.api, world.insert)).toEqual([]);
  await row.click();
  const sheet = putSheet(page);
  await expect(sheet).toBeVisible();
  await expect(putStatus(sheet)).toContainText(
    `Remembered ${packet} for this item.`,
  );
  expect(await barcodesOf(app.api, world.insert)).toEqual([
    expect.objectContaining({ text: packet, source: "scan" }),
  ]);
});

test("the Barcodes card: Add a barcode refuses a Bindex code and words, adds a number (Enter works), says already has, links the other item, and an archived item has Remove and no Add", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  const other = await createItem(app.api, {
    name: `Hex nut ${world.id}`,
    spec: "M4",
    tags: [world.id],
    placement: { locationId: cell(world.box, "A1").id, quantity: 12 },
  });
  const typed = ean13();
  await rememberBarcode(app.api, other, typed);
  await app.visit(`/i/${world.insert.code}`);
  const card = page.locator("section", {
    has: page.getByRole("heading", { name: "Barcodes", level: 2 }),
  });
  await expect(
    card.getByText(
      "No barcodes yet. Scan one of its packets in Put away, or add one here.",
    ),
  ).toBeVisible();
  await card.getByRole("button", { name: "Add a barcode" }).click();
  const field = card.getByLabel("Barcode", { exact: true });
  await expect(field).toBeFocused();
  await expect(
    card.getByText(
      "Type the digits under the bars, or scan them with a hand-held reader. Bindex never looks a barcode up anywhere.",
    ),
  ).toBeVisible();

  // A text that reads as a Bindex code is refused under the field, with its sentence; Enter adds.
  await field.fill("7K2Q9X");
  await field.press("Enter");
  await expect(
    alertIn(
      card,
      "That reads as a Bindex code, so a scan would take it for a label. Bindex cannot remember it as a barcode.",
    ),
  ).toBeVisible();
  await field.fill("heat insert");
  await field.press("Enter");
  await expect(
    alertIn(card, /^That reads as words, not a barcode\./),
  ).toBeVisible();
  expect(await barcodesOf(app.api, world.insert)).toEqual([]);
  // After a refusal focus stays in the field, so the owner can correct it.
  await expect(field).toBeFocused();

  // A number another item carries is allowed: the row says "Also on" the other item, a link.
  await field.fill(typed);
  await field.press("Enter");
  await expect(
    toast(page, `Remembered ${typed} for ${world.insertName}.`),
  ).toBeVisible();
  await expect(card.getByText("Typed in, ", { exact: false })).toBeVisible();
  const alsoOn = card.getByRole("link", {
    name: new RegExp(`Hex nut ${world.id}`),
  });
  await expect(alsoOn).toHaveAttribute(
    "href",
    new RegExp(`^/i/${other.code}\\?from=%2Fi%2F${world.insert.code}`),
  );
  // The field stays open for the next one; the same number again says it is already there.
  await expect(field).toHaveValue("");
  await field.fill(typed);
  await field.press("Enter");
  await expect(
    toast(page, `${world.insertName} already has ${typed}.`),
  ).toBeVisible();
  expect(
    (await barcodesOf(app.api, world.insert)).map((b) => b.source),
  ).toEqual(["typed"]);
  await card.getByRole("button", { name: "Cancel" }).click();
  await expect(
    card.getByRole("button", { name: "Add a barcode" }),
  ).toBeVisible();
  // Cancel took the field away: focus goes to Add a barcode, not to the page.
  await expect(
    card.getByRole("button", { name: "Add a barcode" }),
  ).toBeFocused();

  // Remove, and its Undo, put the barcode away and back; after a removal focus is on Add a barcode.
  await card.getByRole("button", { name: `Remove barcode ${typed}` }).click();
  const gone = toast(
    page,
    `Removed barcode ${typed} from ${world.insertName}.`,
  );
  await expect(gone).toBeVisible();
  await expect(
    card.getByRole("button", { name: "Add a barcode" }),
  ).toBeFocused();
  expect(await barcodesOf(app.api, world.insert)).toEqual([]);
  await gone.getByRole("button", { name: "Undo" }).click();
  await expect(
    card.getByRole("button", { name: `Remove barcode ${typed}` }),
  ).toBeVisible();
  expect(
    (await barcodesOf(app.api, world.insert)).map((b) => [b.text, b.source]),
  ).toEqual([[typed, "typed"]]);

  // The "Also on" link opens the other item, whose card links back.
  await alsoOn.click();
  await expect(page).toHaveURL(new RegExp(`/i/${other.code}\\?from=`));
  const otherCard = page.locator("section", {
    has: page.getByRole("heading", { name: "Barcodes", level: 2 }),
  });
  await expect(
    otherCard.getByRole("link", {
      name: new RegExp(`Heat-set insert ${world.id}`),
    }),
  ).toHaveAttribute(
    "href",
    new RegExp(`^/i/${world.insert.code}\\?from=%2Fi%2F${other.code}`),
  );

  // An archived item keeps its rows and Remove, and has no Add.
  await app.api.post(`/api/v1/items/${other.id}/archive`);
  await app.visit(`/i/${other.code}`);
  const archivedCard = page.locator("section", {
    has: page.getByRole("heading", { name: "Barcodes", level: 2 }),
  });
  await expect(archivedCard.getByText(typed, { exact: true })).toBeVisible();
  await expect(
    archivedCard.getByRole("button", { name: `Remove barcode ${typed}` }),
  ).toBeVisible();
  await expect(
    archivedCard.getByRole("button", { name: "Add a barcode" }),
  ).toHaveCount(0);
});

test("Add it to Bindex and Add by hand instead carry the barcode: the page says so, the quantity is what arrived, a save goes back to Put away, and the same packet then opens the new item", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const id = tag();
  const box = await createBox(app.api, {
    name: `New box ${id}`,
    rows: 2,
    cols: 4,
  });
  const packet = ean13();
  const sentence = `The new item will remember the barcode ${packet}. The quantity you save is what arrived, so do not add this packet again in Put away.`;
  await openPutAway(app);
  await typeCode(page, packet);
  const which = whichItemSheet(page);
  await expect(which).toBeVisible();
  await expect(which.getByText("Not in Bindex yet?")).toBeVisible();
  await expect(
    which.getByRole("link", { name: "Add it to Bindex" }),
  ).toHaveAttribute("href", `/add?barcode=${packet}&back=scan`);
  const byHand = which.getByRole("link", { name: "Add by hand instead" });
  await expect(byHand).toHaveAttribute(
    "href",
    `/inventory/new?barcode=${packet}&back=scan`,
  );

  // Add it to Bindex: the photo screen says what the new item will remember, and Back goes to the scanner.
  await which.getByRole("link", { name: "Add it to Bindex" }).click();
  await expect(page).toHaveURL(
    new RegExp(`/add\\?barcode=${packet}&back=scan`),
  );
  await expect(page.getByText(sentence)).toBeVisible();
  await page
    .getByRole("link", { name: "Back to Scan", exact: true })
    .first()
    .click();
  await expect(page).toHaveURL(/\/scan\?mode=put-away/);
  // The scanner keeps its state while the owner is away, but what Which item is this? said is not kept: it is closed.
  await expect(codeField(page)).toBeVisible();
  await expect(which).toHaveCount(0);

  // Add by hand instead: the same sentence above the fields, and the quantity saved is what arrived.
  // Back went back to the scanner, and a press in the half second after that is swallowed on purpose: press Find again until it takes.
  await pressUntil(
    page,
    () => typeCode(page, packet),
    () => expect(which).toBeVisible({ timeout: 1500 }),
  );
  await which.getByRole("link", { name: "Add by hand instead" }).click();
  await expect(page).toHaveURL(
    new RegExp(`/inventory/new\\?barcode=${packet}&back=scan`),
  );
  // The page of the screen before is kept hidden, with its own copy of the sentence: look at the one that is shown.
  await expect(page.getByText(sentence).locator("visible=true")).toBeVisible();
  const name = `Cable tie ${id}`;
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Spec").fill("100 x 2.5");
  await choosePlace(page, {
    label: "Place",
    search: box.box.name,
    result: "Organiser box",
    cell: "B2",
  });
  await page.getByRole("spinbutton", { name: "Starting quantity" }).fill("100");
  await page.getByRole("button", { name: "Save" }).click();
  // Saved: back on the scanner in Put away, and the sheet that said "does not know" is not left standing.
  await expect(page).toHaveURL(/\/scan\?mode=put-away/);
  await expect(codeField(page)).toBeVisible();
  await expect(which).toHaveCount(0);
  const made = await app.api.get<{
    items: { id: string; code: string; name: string }[];
  }>(`/api/v1/items?q=${encodeURIComponent(name)}`);
  const item = made.items.find((row) => row.name === name);
  if (!item) throw new Error("the saved item was not found");
  expect(await barcodesOf(app.api, item)).toEqual([
    expect.objectContaining({ text: packet, source: "scan" }),
  ]);

  // The same packet now opens the sheet for the new item: where it goes, and how many are there.
  await app.hydrated();
  await typeCodeEnter(page, packet);
  const sheet = putSheet(page);
  await expect(sheet).toBeVisible();
  await settled(sheet);
  await expect(sheet.getByText(`Found by its barcode ${packet}`)).toBeVisible();
  await expect(sheet.locator("h3", { hasText: `New box ${id}` })).toBeVisible();
  await expect(sheet.locator(".type-qty", { hasText: "100" })).toBeVisible();
  // The quantity saved was what arrived: nothing was added by the scan.
  expect((await ledgerOf(app, item)).map((m) => m.reason)).toEqual(["initial"]);
});

test("Add from a photo of a packet: the carried barcode and the retail number are ticked, a shop's Code 128 is not until it is ticked, and a save remembers each with its source and goes back to Put away", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const id = tag();
  const box = await createBox(app.api, {
    name: `Photo box ${id}`,
    rows: 2,
    cols: 4,
  });
  const carried = ean13();
  const retail = ean13();
  const shop = `SHOP-${id.toUpperCase()}-7`;
  await app.visit(`/add?barcode=${carried}&back=scan`);
  await expect(
    page.getByText(
      `The new item will remember the barcode ${carried}. The quantity you save is what arrived, so do not add this packet again in Put away.`,
    ),
  ).toBeVisible();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Choose photos" }).click();
  await (await chooser).setFiles({
    name: "packet.jpg",
    mimeType: "image/jpeg",
    buffer: await packagingPicture({ retail, shop }),
  });
  await expect(page).toHaveURL(/\/add\/[0-9a-f-]{36}/);
  await app.hydrated();
  // The draft keeps the way back, and says what it carries.
  expect(page.url()).toContain("back=scan");
  const remember = (text: string) =>
    page.getByRole("checkbox", { name: `Remember for this item (${text})` });
  await expect(
    page.getByText(`Barcode ${carried} from Put away`),
  ).toBeVisible();
  await expect(remember(carried)).toBeChecked();
  await expect(
    page.getByText(new RegExp(`Found a barcode \\(EAN13\\): ${retail}`)),
  ).toBeVisible();
  await expect(remember(retail)).toBeChecked();
  await expect(remember(shop)).not.toBeChecked();
  await expect(
    page.getByText(/^Ticked barcodes are remembered for the new item/),
  ).toBeVisible();
  // The owner ticks the shop's own code too.
  await remember(shop).check();
  await expect(remember(shop)).toBeChecked();

  const name = `Cable tie ${id}`;
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Spec").fill("100 x 2.5");
  await choosePlace(page, {
    label: "Where",
    search: box.box.name,
    result: "Organiser box",
    cell: "A1",
  });
  const printAfter = page.getByRole("switch", {
    name: "Print label after saving",
  });
  if (await printAfter.isEnabled()) await printAfter.click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page).toHaveURL(/\/scan\?mode=put-away/);

  const made = await app.api.get<{
    items: { id: string; code: string; name: string }[];
  }>(`/api/v1/items?q=${encodeURIComponent(name)}`);
  const item = made.items.find((row) => row.name === name);
  if (!item) throw new Error("the saved item was not found");
  const kept = await barcodesOf(app.api, item);
  expect(kept.map((b) => [b.text, b.source]).sort()).toEqual(
    [
      [carried, "scan"],
      [retail, "photo"],
      [shop, "photo"],
    ].sort(),
  );
  // The item's page lists them with how each came.
  await app.visit(`/i/${item.code}`);
  const card = page.locator("section", {
    has: page.getByRole("heading", { name: "Barcodes", level: 2 }),
  });
  await expect(
    card.getByText(/^Read from its photo when it was added, /),
  ).toHaveCount(2);
  await expect(card.getByText(/^Remembered in Put away, /)).toHaveCount(1);
});

test("a barcode that cannot be one, carried in the address of Add by hand or Add item, is ignored: no sentence promises it, the item is saved without it, and the way back is kept", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const id = tag();
  const box = await createBox(app.api, {
    name: `New box ${id}`,
    rows: 2,
    cols: 4,
  });
  // Add item: no sentence about a barcode.
  await app.visit("/add?barcode=7K2Q9X&back=scan");
  await expect(
    page.getByText(/The new item will remember the barcode/),
  ).toHaveCount(0);
  // Add by hand: the same, and the save goes back to Put away all the same.
  await app.visit("/inventory/new?barcode=7K2Q9X&back=scan");
  await expect(
    page.getByText(/The new item will remember the barcode/),
  ).toHaveCount(0);
  const name = `Cable tie ${id}`;
  await page.getByLabel("Name", { exact: true }).fill(name);
  await choosePlace(page, {
    label: "Place",
    search: box.box.name,
    result: "Organiser box",
    cell: "B2",
  });
  await page.getByRole("spinbutton", { name: "Starting quantity" }).fill("5");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page).toHaveURL(/\/scan\?mode=put-away/);
  const made = await app.api.get<{ items: { id: string; name: string }[] }>(
    `/api/v1/items?q=${encodeURIComponent(name)}`,
  );
  const item = made.items.find((row) => row.name === name);
  if (!item) throw new Error("the saved item was not found");
  expect(await barcodesOf(app.api, item)).toEqual([]);
});

test("a second press of a row while the first one's answer is on its way does nothing: one request, one pairing, and the sheet keeps its Undo", async ({
  app,
  page,
}) => {
  await installFlightHold(page);
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  const nut = await createItem(app.api, {
    name: `Hex nut ${world.id}`,
    spec: "M4",
    tags: [world.id],
    placement: { locationId: cell(world.box, "A1").id, quantity: 40 },
  });
  const packet = ean13();
  // Every request that asks to remember the packet's number.
  let pairings = 0;
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      request.headers()["next-action"] &&
      (request.postData() ?? "").includes(packet) &&
      (request.postData() ?? "").includes(nut.id)
    ) {
      pairings += 1;
    }
  });
  await openPutAway(app);
  await typeCode(page, packet);
  const which = whichItemSheet(page);
  await expect(which).toBeVisible();
  await settled(which);
  await which.getByLabel("Find the item").fill(`Hex nut ${world.id}`);
  const row = which.getByRole("button", {
    name: new RegExp(`Hex nut ${world.id}`),
  });
  await expect(row).toBeVisible();
  try {
    // The answer of the pairing is held back after the server has done it.
    await holdNext(page, {
      request: "action",
      cuts: [{ pattern: "(^|\\n)1:", at: "start" }],
    });
    await row.click();
    await waitUntilHeld(page);
    // The owner presses again while nothing has changed on the screen.
    await row.click({ noWaitAfter: true });
    expect(pairings, "one request for two presses").toBe(1);
  } finally {
    await releaseAll(page);
  }
  const sheet = putSheet(page);
  await expect(sheet).toBeVisible();
  await expect(putStatus(sheet)).toContainText(
    `Remembered ${packet} for this item.`,
  );
  // A barrier: the Undo's request would wait behind a second pairing, and the second pairing would have taken
  // the Undo away ("already pairs" has none).
  await putStatus(sheet).getByRole("button", { name: "Undo" }).click();
  await expect(putStatus(sheet)).toContainText(
    `Bindex no longer pairs ${packet} with this item.`,
  );
  expect(pairings).toBe(1);
  expect(await barcodesOf(app.api, nut)).toEqual([]);
});

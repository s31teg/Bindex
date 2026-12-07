import {
  cell,
  createBox,
  createItem,
  createPlace,
  ean13,
  rememberBarcode,
  tag,
  upcA,
} from "./support/data";
import {
  expectAboveFooter,
  focusFacts,
  tabThroughContent,
} from "./support/footer-focus";
import { fakePrinter } from "./support/printer-control";
import {
  alertIn,
  blurEverything,
  codeField,
  copiesSent,
  escapeSheet,
  expectGreenNote,
  expectNotGreen,
  expectStatusInView,
  footerFacts,
  ledgerOf,
  makeWorld,
  newestJobs,
  openPutAway,
  printerOnline,
  putSheet,
  putStatus,
  readerScan,
  settled,
  statusFacts as statusFactsOf,
  typeCode,
  typeCodeEnter,
  withoutCamera,
} from "./support/put-away";
import { setAfterPrint, setLargeLabels } from "./support/settings";
import { expectGreenToast, takeConfirm, takeSheet } from "./support/take-out";
import { expect, test } from "./support/test";
import { choosePlace, toast } from "./support/ui";

/**
 * Flow 97: Put away on a phone (390 x 844) with typed codes and no camera. The
 * scanner has a fourth mode; a packet's barcode opens the sheet that says where
 * the item goes, how many are there and whether it needs a label; one press of
 * Add writes one receive. Every item, place and barcode of a test is made for
 * that test (section 21, L5). The owner's own path (an unknown packet, "Which
 * item is this?", "Scan its Bindex label") is flow 97's learn spec.
 */

test.beforeEach(async ({ page }) => {
  await withoutCamera(page);
});

test("a known barcode typed: where it goes, Print sends one label, Add writes one receive, the toast, Undo", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  await printerOnline(app);
  await setAfterPrint(page, "close");
  const world = await makeWorld(app);
  const code = ean13();
  await rememberBarcode(app.api, world.insert, code);
  await fakePrinter.clearJobs();
  const jobsBefore = (await newestJobs(app, 1))[0]?.id ?? 0;

  await openPutAway(app);
  await typeCode(page, code);
  const sheet = putSheet(page);
  await expect(sheet).toBeVisible();
  await settled(sheet);

  // The words of 11.3, in order: the item as one link, found by its barcode, where it goes in large letters.
  await expect(
    sheet.getByRole("link", { name: `Open ${world.insertName}` }),
  ).toHaveAttribute("href", `/i/${world.insert.code}?from=%2Fscan`);
  await expect(sheet.getByText(`Found by its barcode ${code}`)).toBeVisible();
  await expect(sheet.getByText("Goes in", { exact: true })).toBeVisible();
  // The visual lines are hidden from a screen reader beside one spoken sentence.
  await expect(
    sheet.getByText(
      `Goes in Box ${world.id}, B2. Shop ${world.id} / Box ${world.id} / B2.`,
    ),
  ).toHaveCount(1);
  await expect(
    sheet.locator("h3", { hasText: `Box ${world.id}` }),
  ).toBeVisible();
  const cellName = sheet.getByText("B2", { exact: true });
  expect(
    await cellName.first().evaluate((el) => getComputedStyle(el).fontSize),
    "the place's name is in large letters",
  ).toBe("40px");
  await expect(
    sheet.getByText(`Shop ${world.id} / Box ${world.id} / B2`, { exact: true }),
  ).toBeVisible();
  await expect(
    sheet.getByRole("link", { name: `Show on the map: Box ${world.id} / B2` }),
  ).toHaveAttribute("href", /\/places\//);
  await expect(sheet.getByText("in B2 now")).toBeVisible();
  await expect(sheet.locator(".type-qty", { hasText: "132" })).toBeVisible();
  const chips = sheet.getByRole("group", { name: "Where it goes" });
  await expect(chips).toContainText(`Box ${world.id} / B2`);
  await expect(
    chips.getByRole("button", { name: "Another place…" }),
  ).toBeVisible();
  const amount = sheet.getByRole("spinbutton", { name: "How many came in" });
  await expect(amount).toHaveValue("20");
  await expect(sheet.getByText("A pack is 20.")).toBeVisible();
  await expect(
    sheet.getByText("Kept in bags of 20, so each new bag needs a label."),
  ).toBeVisible();
  const add = sheet.getByRole("button", {
    name: `Add 20 to Box ${world.id} / B2`,
  });
  await expect(add).toBeVisible();

  // A scan wrote nothing: not a movement, not a label.
  expect((await ledgerOf(app, world.insert)).map((m) => m.reason)).toEqual([
    "initial",
  ]);
  expect(await copiesSent()).toBe(0);

  // Print 1 label: one job of one copy, and the sent bar.
  await sheet.getByRole("button", { name: "Print 1 label" }).click();
  await expect(
    sheet.getByText(/^Label sent to Workshop Zebra \(127\.0\.0\.1:\d+\)\.$/),
  ).toBeVisible();
  await expect(
    sheet.getByRole("button", { name: "Print again" }),
  ).toBeVisible();
  expect(await copiesSent()).toBe(1);
  const jobs = (await newestJobs(app, 5)).filter((j) => j.id > jobsBefore);
  expect(jobs).toHaveLength(1);
  expect(jobs[0]).toMatchObject({
    status: "sent",
    copies: 1,
    itemId: world.insert.id,
  });

  // Add: the printed label covers the bag, so the sheet closes and the toast says what was added.
  await add.click();
  const added = toast(
    page,
    `Added 20 ${world.insertName} to Box ${world.id} / B2. 152 there now.`,
  );
  await expect(added).toBeVisible();
  await expect(sheet).toBeHidden();
  const ledger = await ledgerOf(app, world.insert);
  expect(ledger.filter((m) => m.reason === "receive")).toEqual([
    expect.objectContaining({
      delta: 20,
      locationPath: `Shop ${world.id} / Box ${world.id} / B2`,
    }),
  ]);
  // Focus is not lost to the page: the sheet came from the typed form, so the form's code field has it (D3).
  await expect(codeField(page)).toBeFocused();
  expect(await copiesSent()).toBe(1);

  // Undo takes it back.
  // The closing pop-up is the green kind (amendment 54), with its Undo.
  await expectGreenToast(
    page,
    `Added 20 ${world.insertName} to Box ${world.id} / B2. 152 there now.`,
    { undo: 44 },
  );
  await added.getByRole("button", { name: "Undo" }).click();
  await expect(
    toast(page, `Took back 20 ${world.insertName}. 132 left.`),
  ).toBeVisible();
  await expectGreenToast(page, `Took back 20 ${world.insertName}. 132 left.`, {
    undo: false,
  });
  const after = await app.api.get<{ stock: { quantity: number }[] }>(
    `/api/v1/items/${world.insert.id}`,
  );
  expect(after.stock.reduce((sum, row) => sum + row.quantity, 0)).toBe(132);
});

test("the switch has four one-line segments of 44 px at 320 and 390, and the address and the stored mode choose the mode", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await openPutAway(app);
    const group = page.getByRole("group", { name: "What a scan does" });
    const names = ["Look up", "Take out", "Count", "Put away"];
    const buttons = group.getByRole("button");
    await expect(buttons).toHaveCount(4);
    expect(await buttons.allInnerTexts()).toEqual(names);
    for (const [index, name] of names.entries()) {
      const facts = await buttons.nth(index).evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const lines = new Set(
          [...range.getClientRects()].map((r) => Math.round(r.top)),
        );
        return {
          height: el.getBoundingClientRect().height,
          lines: lines.size,
        };
      });
      expect(facts, `${name} at ${width} px`).toEqual({ height: 44, lines: 1 });
    }
    await expect(
      group.getByRole("button", { name: "Put away" }),
    ).toHaveAttribute("aria-pressed", "true");
    await app.check();
  }

  // An address names the mode, in any case, and stores nothing; only a tap stores it.
  await app.visit("/scan?mode=Put");
  await expect(
    page.getByRole("button", { name: "Put away", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await app.visit("/scan?mode=PUT-AWAY");
  await expect(
    page.getByRole("button", { name: "Put away", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await app.visit("/scan");
  await expect(
    page.getByRole("button", { name: "Look up", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Put away", exact: true }).click();
  await app.visit("/scan");
  await expect(
    page.getByRole("button", { name: "Put away", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Take out", exact: true }).click();
  await app.visit("/scan?mode=put-away");
  await app.visit("/scan");
  await expect(
    page.getByRole("button", { name: "Take out", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  // Put the stored mode back for the specs that follow.
  await page.getByRole("button", { name: "Look up", exact: true }).click();
});

// The two sizes of the brief, and a phone's height with less room than 844 (an iPhone SE is 375 x 667).
for (const [width, height] of [
  [390, 844],
  [390, 700],
  [320, 568],
] as const) {
  test(`D1: the ending row is in view when the sheet opens, in every state, at ${width} x ${height}`, async ({
    app,
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: "dark" });
    await app.signIn("/inventory");
    await printerOnline(app);
    const world = await makeWorld(app);
    const code = ean13();
    await rememberBarcode(app.api, world.insert, code);
    // An item that lives nowhere yet, and one that is archived.
    const nowhere = await createItem(app.api, {
      name: `Wing nut ${world.id}`,
      spec: "M5",
      tags: [world.id],
    });
    const nowhereCode = ean13();
    await rememberBarcode(app.api, nowhere, nowhereCode);
    const archived = await createItem(app.api, {
      name: `Washer ${world.id}`,
      spec: "M4",
      tags: [world.id],
    });
    // An archived item is found by its Bindex label, not by a barcode (search leaves archived items out).
    await app.api.post(`/api/v1/items/${archived.id}/archive`);

    const inView = async (state: string) => {
      const sheet = putSheet(page);
      const facts = await footerFacts(sheet);
      expect(
        facts.footer,
        `${state}: the sheet has a footer row`,
      ).not.toBeNull();
      const footer = facts.footer as NonNullable<typeof facts.footer>;
      expect(
        footer.top,
        `${state}: the footer starts inside the screen`,
      ).toBeGreaterThanOrEqual(0);
      expect(
        footer.bottom,
        `${state}: the footer ends inside the screen`,
      ).toBeLessThanOrEqual(facts.viewportHeight + 0.5);
      for (const button of facts.buttons) {
        expect(
          button.top,
          `${state}: "${button.name}" starts inside the screen`,
        ).toBeGreaterThanOrEqual(0);
        expect(
          button.bottom,
          `${state}: "${button.name}" ends inside the screen`,
        ).toBeLessThanOrEqual(facts.viewportHeight + 0.5);
      }
      expect(
        facts.dialogBottom,
        `${state}: the sheet ends at the screen's edge`,
      ).toBeLessThanOrEqual(facts.viewportHeight + 0.5);
      expect(
        facts.dialogTop,
        `${state}: the sheet starts inside the screen`,
      ).toBeGreaterThanOrEqual(0);
      // Scrolled to its end, the content clears the footer that sticks over it.
      if (
        facts.scrolls &&
        facts.lastContentBottomAtEnd !== null &&
        facts.footerTopAtEnd !== null
      ) {
        expect(
          facts.lastContentBottomAtEnd,
          `${state}: nothing is hidden behind the footer at the end of the scroll`,
        ).toBeLessThanOrEqual(facts.footerTopAtEnd + 0.5);
      }
      return facts;
    };
    const closeSheet = async () => {
      await escapeSheet(page);
      await expect(putSheet(page)).toBeHidden();
      // The page has it again once the app has closed the sheet (focus is put in the code field, D3).
      await expect(codeField(page)).toBeFocused();
    };

    await openPutAway(app);

    // Before Add: Add is wholly in view.
    await typeCode(page, code);
    const sheet = putSheet(page);
    const add = sheet.getByRole("button", {
      name: `Add 20 to Box ${world.id} / B2`,
    });
    await expect(add).toBeVisible();
    const before = await inView("before Add");
    await expect(add).toBeInViewport({ ratio: 1 });
    // The row is the shell's sticky footer: it stays at the bottom edge while the content scrolls under it.
    expect(before.footerPosition).toBe("sticky");

    // After Add with a label still wanted: Done and Print are in view.
    await add.click();
    await expect(
      sheet.getByRole("button", { name: "Print 1 label" }),
    ).toBeVisible();
    await expect(putStatus(sheet)).toContainText("Added 20 to");
    await inView("after Add, a label still wanted");
    await expect(sheet.getByRole("button", { name: "Done" })).toBeInViewport({
      ratio: 1,
    });
    await expect(
      sheet.getByRole("button", { name: "Print 1 label" }),
    ).toBeInViewport({ ratio: 1 });
    await sheet.getByRole("button", { name: "Done" }).click();
    await expect(sheet).toBeHidden();

    // No place: the unavailable Add is in view.
    await typeCodeEnter(page, nowhereCode);
    await expect(sheet.getByText("No place yet")).toBeVisible();
    await inView("no place");
    // Nothing packs it, so the amount starts at 1: the words are "Add 1", unavailable but still there.
    const unavailable = sheet.locator('[data-put="add"]');
    await expect(unavailable).toHaveText("Add 1");
    await expect(unavailable).toHaveAttribute("aria-disabled", "true");
    await expect(unavailable).toBeInViewport({ ratio: 1 });
    await closeSheet();

    // Archived: Open item is in view.
    await typeCodeEnter(page, archived.code);
    await expect(
      sheet.getByText(/is archived\. Restore it from its page/),
    ).toBeVisible();
    await inView("archived");
    await expect(sheet.getByRole("link", { name: "Open item" })).toBeInViewport(
      { ratio: 1 },
    );
    await closeSheet();
    await app.check();
  });
}

// L11: the status line belongs to the ending. It is in the sheet's footer, above the buttons, so a sentence that
// appears is in view at once however tall the content is.
for (const [width, height] of [
  [390, 844],
  [320, 568],
] as const) {
  test(`L11: the status line is in view above the ending row, after a reader's scan, after Add, and with no place, at ${width} x ${height}`, async ({
    app,
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: "dark" });
    await app.signIn("/inventory");
    await printerOnline(app);
    await setAfterPrint(page, "close");
    const world = await makeWorld(app);
    const code = ean13();
    await rememberBarcode(app.api, world.insert, code);
    const nowhere = await createItem(app.api, {
      name: `Wing nut ${world.id}`,
      spec: "M5",
      tags: [world.id],
    });
    const nowhereCode = ean13();
    await rememberBarcode(app.api, nowhere, nowhereCode);

    const endClears = async (state: string) => {
      const facts = await footerFacts(putSheet(page));
      if (
        facts.lastContentBottomAtEnd !== null &&
        facts.footerTopAtEnd !== null
      ) {
        expect(
          facts.lastContentBottomAtEnd,
          `${state}: nothing of the content is hidden behind the footer at the end of the scroll`,
        ).toBeLessThanOrEqual(facts.footerTopAtEnd + 0.5);
      }
      expect(
        facts.footer?.bottom ?? 9999,
        `${state}: the footer is whole inside the screen`,
      ).toBeLessThanOrEqual(facts.viewportHeight + 0.5);
    };

    await openPutAway(app);
    await typeCode(page, code);
    const sheet = putSheet(page);
    await expect(sheet).toBeVisible();
    await settled(sheet);
    const add = sheet.getByRole("button", {
      name: `Add 20 to Box ${world.id} / B2`,
    });
    // Nothing said yet: the status line takes no room, so the footer is as tall as before.
    const empty = await statusFactsOf(sheet);
    expect(
      empty.status?.height ?? 0,
      "an empty status line has no height",
    ).toBe(0);
    await endClears("empty status");
    // (f) With no sentence the footer is exactly as tall as before the status line moved into it: Add, its room
    // above and below and the 1 px rule, 29 px in all around the button. That is 81 px when Add's words fit one line
    // (52 px); a long place name wraps them, and the footer then grows by exactly what Add grew.
    const emptyFooter = await footerFacts(sheet);
    const addHeight = (await add.boundingBox())?.height ?? 0;
    expect(addHeight, "Add is at least 52 px").toBeGreaterThanOrEqual(52);
    expect(
      emptyFooter.footer?.height ?? 0,
      "an empty status line leaves the footer as tall as it was (Add and the 29 px around it: 81 px for one line)",
    ).toBeCloseTo(addHeight + 29, 0);

    // (c) A reader's scan while the sheet is open before Add.
    const other = ean13();
    await blurEverything(page);
    await readerScan(page, other);
    await expect(putStatus(sheet)).toHaveText(
      `Scanned ${other}. Add or close this one first.`,
    );
    const scanned = await expectStatusInView(
      sheet,
      "a reader's scan before Add",
    );
    if (width === 320) {
      expect(
        scanned.lines,
        "at 320 the sentence takes two lines",
      ).toBeGreaterThanOrEqual(2);
    }
    await expect(add).toBeInViewport({ ratio: 1 });
    await endClears("a reader's scan before Add");

    // (a, e) Add with a label still wanted: Done and Print, the status line says what was added, with Undo, and has focus.
    await add.click();
    await expect(putStatus(sheet)).toContainText(
      `Added 20 to Box ${world.id} / B2. 152 there now.`,
    );
    await expect(putStatus(sheet)).toBeFocused();
    await expectStatusInView(sheet, "after Add", { undo: true });
    // The note is the green bar: the footer takes it and its 52 px Undo (68 px with its padding).
    await expectGreenNote(
      putStatus(sheet),
      `Added 20 to Box ${world.id} / B2. 152 there now.`,
      { undo: 52 },
    );
    await expect(sheet.getByRole("button", { name: "Done" })).toBeInViewport({
      ratio: 1,
    });
    await expect(
      sheet.getByRole("button", { name: "Print 1 label" }),
    ).toBeInViewport({ ratio: 1 });
    await endClears("after Add");
    // The sentence with its 52 px Undo adds its row (at least 52 px, taller when the sentence takes three lines) and an
    // 8 px gap to the same footer: 81 + 8 + the row.
    const said = await statusFactsOf(sheet);
    expect(
      said.status?.height ?? 0,
      "the row is at least as tall as its Undo",
    ).toBeGreaterThanOrEqual(52);
    expect(
      said.status?.height ?? 0,
      "the green note is its 52 px Undo with 8 px above and below it (the footer's rule wins)",
    ).toBeGreaterThanOrEqual(68);
    expect(
      (await footerFacts(sheet)).footer?.height ?? 0,
      "a sentence with Undo makes the footer 81 + 8 + its row",
    ).toBeCloseTo(81 + 8 + (said.status?.height ?? 0), 0);
    await sheet.getByRole("button", { name: "Done" }).click();
    await expect(sheet).toBeHidden();

    // (b) No place: a press of Add says why it cannot act, in view at once.
    await typeCodeEnter(page, nowhereCode);
    await expect(sheet.getByText("No place yet")).toBeVisible();
    await settled(sheet);
    const unavailable = sheet.locator('[data-put="add"]');
    await expect(unavailable).toHaveAttribute("aria-disabled", "true");
    await unavailable.click({ force: true });
    await expect(putStatus(sheet)).toHaveText("Choose where it goes first.");
    // A refusal stays an alert in ink: no green, no Check icon.
    await expect(putStatus(sheet)).toHaveAttribute("role", "alert");
    await expectNotGreen(putStatus(sheet));
    await expectStatusInView(sheet, "no place, a press of Add");
    await expect(unavailable).toBeInViewport({ ratio: 1 });
    await endClears("no place");
    await app.check();
  });
}

// T1: a control that has keyboard focus is never under the footer. The shell keeps the footer's real height (and a
// gap) under whatever it scrolls to, so a sentence that makes the footer taller does not hide a focused control.
for (const [width, height] of [
  [390, 844],
  [320, 568],
] as const) {
  test(`T1: with a reader's scan's sentence showing, Tab from "Show on the map" through the chips, the stepper and Print never leaves the focused control under the footer, at ${width} x ${height}`, async ({
    app,
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: "dark" });
    await app.signIn("/inventory");
    await printerOnline(app);
    const world = await makeWorld(app);
    const code = ean13();
    await rememberBarcode(app.api, world.insert, code);
    await openPutAway(app);
    await typeCode(page, code);
    const sheet = putSheet(page);
    await expect(sheet).toBeVisible();
    await settled(sheet);
    // A reader's scan while the sheet is open leaves a sentence in the footer, which is then taller than 81 px.
    await blurEverything(page);
    const other = ean13();
    await readerScan(page, other);
    await expect(putStatus(sheet)).toHaveText(
      `Scanned ${other}. Add or close this one first.`,
    );
    const footer = sheet.locator("[data-modal-footer]");
    const footerHeight = (await footer.boundingBox())?.height ?? 0;
    expect(
      footerHeight,
      "the sentence makes the footer taller than the 81 px that 112 px of room fitted",
    ).toBeGreaterThan(96);
    await sheet.getByRole("link", { name: /^Show on the map/ }).focus();
    const { names, scrolled } = await tabThroughContent(
      page,
      sheet,
      `a reader's scan, ${width} x ${height}`,
    );
    // It went through what it means to: the place chip, the stepper's three controls and the label line's Print.
    expect(names.some((name) => /^Box .* \/ B2, 132$/.test(name))).toBe(true);
    expect(names.some((name) => /^One (pack )?fewer$/.test(name))).toBe(true);
    expect(names.some((name) => /^One (pack )?more$/.test(name))).toBe(true);
    expect(names.some((name) => /^Print/.test(name))).toBe(true);
    // The room under a scrolled-to control is the footer's real height and a gap, not a fixed 112 px.
    const room = await sheet.evaluate(
      (dialog) => getComputedStyle(dialog).scrollPaddingBottom,
    );
    expect(Number.parseFloat(room)).toBeGreaterThanOrEqual(footerHeight + 16);
    if (height === 568) {
      expect(scrolled, "at 320 x 568 the sheet scrolled on the way").toBe(true);
    }
    await app.check();
  });
}

test("T1: when the footer grows while a place chip has focus (a reader's scan), the chip is brought back above it", async ({
  app,
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ colorScheme: "dark" });
  await app.signIn("/inventory");
  await printerOnline(app);
  const world = await makeWorld(app);
  const code = ean13();
  await rememberBarcode(app.api, world.insert, code);
  await openPutAway(app);
  await typeCode(page, code);
  const sheet = putSheet(page);
  await expect(sheet).toBeVisible();
  await settled(sheet);
  const footer = sheet.locator("[data-modal-footer]");
  const quiet = (await footer.boundingBox())?.height ?? 0;
  // Add is 52 px when its words fit one line (the footer is then 81 px); a long place name wraps them.
  const addHeight =
    (
      await sheet
        .getByRole("button", { name: `Add 20 to Box ${world.id} / B2` })
        .boundingBox()
    )?.height ?? 0;
  expect(addHeight, "Add is at least 52 px").toBeGreaterThanOrEqual(52);
  expect(
    quiet,
    "no sentence yet: the footer is Add and the 29 px around it (81 px for one line)",
  ).toBeCloseTo(addHeight + 29, 0);
  const chip = sheet
    .getByRole("group", { name: "Where it goes" })
    .getByRole("button", { name: `Box ${world.id} / B2, 132` });
  await chip.focus();
  // Put the chip where the old fixed room (112 px) leaves a focused control: its foot at the edge of that room.
  await sheet.evaluate((dialog) => {
    const focused = document.activeElement as HTMLElement;
    const edge = window.innerHeight - 112;
    dialog.scrollTop += focused.getBoundingClientRect().bottom - edge;
  });
  await expect(chip).toBeFocused();
  const before = await focusFacts(sheet);
  expectAboveFooter(before, "before the sentence");
  expect(
    before.bottom,
    "the chip's foot is at the edge of the old room, so a taller footer would cover it",
  ).toBeGreaterThan(568 - 112 - 2);
  // A hand-held reader's scan: its keys go to the page and the chip keeps focus; the sentence makes the footer grow.
  const other = ean13();
  await readerScan(page, other);
  await expect(putStatus(sheet)).toHaveText(
    `Scanned ${other}. Add or close this one first.`,
  );
  await expect(chip).toBeFocused();
  await expect
    .poll(async () => {
      const facts = await focusFacts(sheet);
      return facts.bottom <= (facts.footerTop ?? 0) + 0.5;
    }, "the chip is wholly above the footer that grew")
    .toBe(true);
  expect(
    (await footer.boundingBox())?.height ?? 0,
    "the footer did grow",
  ).toBeGreaterThan(quiet + 40);
  await app.check();
});

test("a part-filled last bag: 37 of 20 says what each label states, and a print follows the amount", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  await printerOnline(app);
  await setAfterPrint(page, "close");
  const world = await makeWorld(app);
  const code = ean13();
  await rememberBarcode(app.api, world.insert, code);
  await fakePrinter.clearJobs();
  await openPutAway(app);
  await typeCode(page, code);
  const sheet = putSheet(page);
  await settled(sheet);
  const amount = sheet.getByRole("spinbutton", { name: "How many came in" });

  await amount.fill("37");
  await expect(
    sheet.getByRole("button", { name: `Add 37 to Box ${world.id} / B2` }),
  ).toBeVisible();
  await expect(
    sheet.getByText(
      "Kept in bags of 20: this makes 1 full bag and 1 of 17. Each label says 20.",
    ),
  ).toBeVisible();
  await sheet.getByRole("button", { name: "Print 2 labels" }).click();
  // One job of two copies: the sentence counts labels (L12).
  await expect(
    sheet.getByText(/^2 labels sent to Workshop Zebra/),
  ).toBeVisible();
  expect(await copiesSent()).toBe(2);
  expect((await newestJobs(app, 1))[0]).toMatchObject({
    status: "sent",
    copies: 2,
    itemId: world.insert.id,
  });

  // 40 is two bags, and two labels were printed: nothing more is wanted.
  await amount.fill("40");
  await expect(
    sheet.getByRole("button", { name: "Print again" }),
  ).toBeVisible();
  // 60 is three bags: one more is wanted, and one is sent.
  await amount.fill("60");
  await expect(
    sheet.getByRole("button", { name: "Print 1 more label" }),
  ).toBeVisible();
  await sheet.getByRole("button", { name: "Print 1 more label" }).click();
  await expect.poll(copiesSent).toBe(3);
  await expect(
    sheet.getByRole("button", { name: "Print again" }),
  ).toBeVisible();

  // The three labels cover the three bags: Add closes at once.
  await sheet
    .getByRole("button", { name: `Add 60 to Box ${world.id} / B2` })
    .click();
  await expect(
    toast(
      page,
      `Added 60 ${world.insertName} to Box ${world.id} / B2. 192 there now.`,
    ),
  ).toBeVisible();
  await expect(sheet).toBeHidden();
  expect(
    (await ledgerOf(app, world.insert)).filter((m) => m.reason === "receive"),
  ).toEqual([expect.objectContaining({ delta: 60 })]);
});

test("a part that is not bagged: a label that was sent says so and Add closes at once; a tool never sent one says that and prints one", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  await printerOnline(app);
  await setAfterPrint(page, "close");
  const world = await makeWorld(app);
  const loose = await createItem(app.api, {
    name: `Hex nut ${world.id}`,
    spec: "M4",
    tags: [world.id],
    placement: { locationId: cell(world.box, "A1").id, quantity: 50 },
  });
  const tool = await createItem(app.api, {
    kind: "tool",
    name: `Tap wrench ${world.id}`,
    tags: [world.id],
    placement: { locationId: cell(world.box, "A2").id, quantity: 1 },
  });
  const looseCode = ean13();
  const toolCode = ean13();
  await rememberBarcode(app.api, loose, looseCode);
  await rememberBarcode(app.api, tool, toolCode);
  // A label that was sent for the nut.
  await app.api.post("/api/v1/labels/print", {
    targets: [{ itemId: loose.id }],
  });
  await fakePrinter.clearJobs();

  await openPutAway(app);
  await typeCodeEnter(page, looseCode);
  const sheet = putSheet(page);
  await expect(
    sheet.getByText(
      /^Label sent \d{1,2} [A-Z][a-z]{2} \d{4}\. Print another only if it is missing\.$/,
    ),
  ).toBeVisible();
  await expect(
    sheet.getByRole("button", { name: "Print again" }),
  ).toBeVisible();
  // A part with no pack and no bag size starts at one.
  await sheet.getByRole("button", { name: /^Add 1 to / }).click();
  await expect(
    toast(
      page,
      new RegExp(
        `^Added 1 Hex nut ${world.id} M4 to Box ${world.id} / A1\\. 51 there now\\.`,
      ),
    ),
  ).toBeVisible();
  await expect(sheet).toBeHidden();
  expect(await copiesSent()).toBe(0);

  // A tool: stepped by one, no help line, and no label was ever sent.
  await typeCodeEnter(page, toolCode);
  await expect(
    sheet.getByText("Bindex has no record of a label for it."),
  ).toBeVisible();
  await expect(sheet.getByRole("button", { name: "One more" })).toBeVisible();
  await expect(sheet.getByText(/A (pack|bag) (is|holds)/)).toHaveCount(0);
  await sheet.getByRole("button", { name: "Print label", exact: true }).click();
  await expect(sheet.getByText(/^Label sent to Workshop Zebra/)).toBeVisible();
  expect(await copiesSent()).toBe(1);
  // The line is drawn again from what Bindex recorded: it no longer says there is no record, and offers Print again.
  await expect(
    sheet.getByText(
      /^Label sent \d{1,2} [A-Z][a-z]{2} \d{4}\. Print another only if it is missing\.$/,
    ),
  ).toBeVisible();
  await expect(
    sheet.getByText("Bindex has no record of a label for it."),
  ).toHaveCount(0);
  await expect(
    sheet.getByRole("button", { name: "Print again" }),
  ).toBeVisible();
  await sheet.getByRole("button", { name: /^Add 1 to / }).click();
  await expect(sheet).toBeHidden();
  expect(await copiesSent()).toBe(1);
});

test("the printer off: Print says so in an alert with Open waiting labels, the label waits and is not sent again by itself", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  await printerOnline(app);
  const world = await makeWorld(app);
  const code = ean13();
  await rememberBarcode(app.api, world.insert, code);
  await fakePrinter.clearJobs();
  await openPutAway(app);
  await typeCode(page, code);
  const sheet = putSheet(page);
  await settled(sheet);
  await fakePrinter.setMode("refuse");
  try {
    await sheet.getByRole("button", { name: "Print 1 label" }).click();
    await expect(
      alertIn(
        sheet,
        /^Label not sent\. Printer at 127\.0\.0\.1:\d+ refused the connection\./,
      ),
    ).toBeVisible();
    await expect(
      sheet.getByText(
        "The unsent labels are waiting. Nothing is sent again by itself.",
      ),
    ).toBeVisible();
    await expect(
      sheet.getByRole("link", { name: "Open waiting labels" }),
    ).toHaveAttribute("href", "/labels");
    const [job] = await newestJobs(app, 1);
    expect(job).toMatchObject({ status: "failed", itemId: world.insert.id });
    // The copies wait in Labels, which sends them: the line says so and offers no second press that would make them twice.
    await expect(
      sheet.getByText(
        "Kept in bags of 20, so each new bag needs a label. One is waiting in Labels.",
      ),
    ).toBeVisible();
    await expect(sheet.getByRole("button", { name: /^Print/ })).toHaveCount(0);
    expect(
      (await newestJobs(app, 5)).filter((j) => j.itemId === world.insert.id),
    ).toHaveLength(1);
    // A label waiting in Labels counts: Add closes, and nothing is sent.
    await fakePrinter.setMode("online");
    await sheet
      .getByRole("button", { name: `Add 20 to Box ${world.id} / B2` })
      .click();
    await expect(sheet).toBeHidden();
    expect(await copiesSent()).toBe(0);
    expect((await newestJobs(app, 1))[0]?.status).toBe("failed");
    // Tidy: the waiting label is given up, so no other spec finds it in the queue.
    await app.api.post(`/api/v1/print-jobs/${job?.id}/cancel`);
  } finally {
    await fakePrinter.setMode("online");
  }
});

test("the printer off and two labels wanted: one failed job of 2 copies, and the line says 2 are waiting in Labels (labels, not jobs)", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  await printerOnline(app);
  const world = await makeWorld(app);
  const code = ean13();
  await rememberBarcode(app.api, world.insert, code);
  await fakePrinter.clearJobs();
  const jobsBefore = (await newestJobs(app, 1))[0]?.id ?? 0;
  await openPutAway(app);
  await typeCode(page, code);
  const sheet = putSheet(page);
  await settled(sheet);
  await sheet.getByRole("spinbutton", { name: "How many came in" }).fill("40");
  await fakePrinter.setMode("refuse");
  try {
    await sheet.getByRole("button", { name: "Print 2 labels" }).click();
    await expect(
      alertIn(
        sheet,
        /^2 labels not sent\. Printer at 127\.0\.0\.1:\d+ refused the connection\./,
      ),
    ).toBeVisible();
    await expect(
      sheet.getByText(
        "Kept in bags of 20, so each new bag needs a label. 2 are waiting in Labels.",
      ),
    ).toBeVisible();
    const jobs = (await newestJobs(app, 5)).filter(
      (j) => j.id > jobsBefore && j.itemId === world.insert.id,
    );
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ status: "failed", copies: 2 });
    // Tidy: the waiting labels are given up, so no other spec finds them in the queue.
    await app.api.post(`/api/v1/print-jobs/${jobs[0]?.id}/cancel`);
  } finally {
    await fakePrinter.setMode("online");
  }
});

test("the roll changed after the sheet opened: Print sends nothing and says which roll is in; with 50 x 40 mm labels on, a sheet prints at the roll's size", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  await printerOnline(app);
  await setAfterPrint(page, "stay");
  const world = await makeWorld(app);
  const code = ean13();
  await rememberBarcode(app.api, world.insert, code);
  await setLargeLabels(page, true);
  const other = await page.context().newPage();
  try {
    await fakePrinter.clearJobs();
    await openPutAway(app);
    await typeCode(page, code);
    const sheet = putSheet(page);
    await settled(sheet);
    // The 35 x 15 mm roll is in: the sheet prints that size.
    await expect(sheet.locator("[data-print-size]").first()).toHaveAttribute(
      "data-print-size",
      "35x15",
    );

    // Meanwhile the owner says, on another screen, that the 50 x 40 mm roll is in (as flow 85 does).
    await other.goto(`/places/${world.box.box.code}`);
    await other.getByRole("button", { name: "Print box label" }).click();
    const popup = other.getByRole("dialog", { name: "Box label" });
    await popup
      .getByRole("button", { name: "Print 50 × 40 mm", exact: true })
      .click();
    await popup
      .getByRole("button", { name: "The 50 × 40 mm roll is in" })
      .click();
    await expect(
      popup.getByText("Workshop Zebra has the 50 × 40 mm roll in.", {
        exact: true,
      }),
    ).toBeVisible();
    await fakePrinter.clearJobs();

    // The sheet still thinks 35 x 15 mm: Print is refused, and nothing is sent.
    await sheet.getByRole("button", { name: "Print 1 label" }).click();
    const refusal = sheet
      .getByRole("status")
      .filter({ hasText: "Nothing was sent." });
    await expect(refusal).toContainText(
      "Nothing was sent. Workshop Zebra has the 50 × 40 mm roll in.",
    );
    expect(await copiesSent()).toBe(0);
    expect((await fakePrinter.snapshot()).labels).toEqual([]);
    // A refusal is never green.
    expect(
      await refusal.evaluate((el) => getComputedStyle(el).backgroundColor),
    ).not.toBe("rgb(61, 190, 110)");
    // Add is still there, and writes the stock all the same.
    await expect(
      sheet.getByRole("button", { name: `Add 20 to Box ${world.id} / B2` }),
    ).toBeVisible();

    // A new sheet is drawn for the roll that is in: its print button is the 50 x 40 mm one.
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(sheet).toBeHidden();
    await openPutAway(app);
    await typeCode(page, code);
    await settled(sheet);
    await expect(sheet.locator("[data-print-size]").first()).toHaveAttribute(
      "data-print-size",
      "50x40",
    );
    await sheet.getByRole("button", { name: "Print 1 label" }).click();
    await expect(
      sheet.getByText(/^50 × 40 mm label sent to Workshop Zebra/),
    ).toBeVisible();
    await expect
      .poll(async () => (await fakePrinter.snapshot()).labels.length)
      .toBe(1);
    const label = (await fakePrinter.snapshot()).labels[0] as string;
    expect(label).toContain("^PW400");
    expect(label).toContain("^LL320");
  } finally {
    await other.close();
    await setLargeLabels(page, false);
    await setAfterPrint(page, "close");
  }
});

test("two places: the one holding most is the target, a chip chooses the other and Add goes there; Another place picks a compartment that becomes one of its places", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  await printerOnline(app);
  await setAfterPrint(page, "close");
  const world = await makeWorld(app);
  const a1 = cell(world.box, "A1");
  await app.api.post("/api/v1/stock/assign", {
    itemId: world.insert.id,
    locationId: a1.id,
  });
  await app.api.post("/api/v1/stock/adjust", {
    itemId: world.insert.id,
    locationId: a1.id,
    delta: 12,
    reason: "receive",
  });
  const code = ean13();
  await rememberBarcode(app.api, world.insert, code);
  // Both labels are not wanted here: the sent label of a printed bag is not the subject.
  await openPutAway(app);
  await typeCode(page, code);
  const sheet = putSheet(page);
  await settled(sheet);

  // The place that holds the most comes first and is the target (the owner has not chosen otherwise).
  const chips = sheet.getByRole("group", { name: "Where it goes" });
  const chipNames = await chips.getByRole("button").allInnerTexts();
  expect(chipNames[0]).toContain("B2");
  expect(chipNames[1]).toContain("A1");
  await expect(
    chips.getByRole("button", { name: `Box ${world.id} / B2, 132` }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    sheet.locator("h3", { hasText: `Box ${world.id}` }),
  ).toBeVisible();
  await expect(
    sheet.getByRole("button", { name: `Add 20 to Box ${world.id} / B2` }),
  ).toBeVisible();

  // The other chip: the block, the quantity line and the Add words follow, and the label's words keep the amount.
  await chips.getByRole("button", { name: `Box ${world.id} / A1, 12` }).click();
  await expect(sheet.getByText("in A1 now")).toBeVisible();
  await expect(sheet.locator(".type-qty", { hasText: "12" })).toBeVisible();
  const addA1 = sheet.getByRole("button", {
    name: `Add 20 to Box ${world.id} / A1`,
  });
  await expect(addA1).toBeVisible();

  // Another place: an organiser box waits for a tap on one of its compartments.
  await sheet.getByRole("button", { name: "Another place…" }).click();
  await choosePlace(sheet, {
    label: "Another place",
    search: `Box ${world.id}`,
    result: `Organiser box Box ${world.id}`,
    cell: "D1",
  });
  await expect(
    sheet.getByText("in D1 now \u00b7 a new place for it"),
  ).toBeVisible();
  const addD1 = sheet.getByRole("button", {
    name: `Add 20 to Box ${world.id} / D1`,
  });
  await expect(addD1).toBeVisible();
  // The new place is a chip, selected and marked new.
  await expect(
    chips.getByRole("button", { name: `Box ${world.id} / D1, new` }),
  ).toHaveAttribute("aria-pressed", "true");
  // Focus is on the new chip, never on Add.
  await expect(
    chips.getByRole("button", { name: `Box ${world.id} / D1, new` }),
  ).toBeFocused();

  await addD1.click();
  // No label was printed, so the sheet stays and says it in its own line; Done closes it with the toast.
  await expect(putStatus(sheet)).toHaveText(
    new RegExp(`^Added 20 to Box ${world.id} / D1\\. 20 there now\\.`),
  );
  await sheet.getByRole("button", { name: "Done" }).click();
  await expect(
    toast(
      page,
      `Added 20 ${world.insertName} to Box ${world.id} / D1. 20 there now.`,
    ),
  ).toBeVisible();
  const moves = (await ledgerOf(app, world.insert)).filter(
    (m) => m.reason === "receive",
  );
  expect(moves[0]).toMatchObject({
    delta: 20,
    locationPath: `Shop ${world.id} / Box ${world.id} / D1`,
  });
  // It now lives in three places.
  const item = await app.api.get<{
    stock: { quantity: number; locationPath: string }[];
  }>(`/api/v1/items/${world.insert.id}`);
  expect(item.stock.map((row) => row.quantity).sort((x, y) => x - y)).toEqual([
    12, 20, 132,
  ]);
});

test("no place yet: Add is unavailable and says why, Scan where it goes waits for a place's label, a wrong scan keeps the wait, and the place chosen is where it goes", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  await printerOnline(app);
  await setAfterPrint(page, "close");
  const world = await makeWorld(app);
  const nowhere = await createItem(app.api, {
    name: `Wing nut ${world.id}`,
    spec: "M5",
    tags: [world.id],
  });
  const code = ean13();
  await rememberBarcode(app.api, nowhere, code);
  const c1 = cell(world.box, "C1");
  await openPutAway(app);
  await typeCode(page, code);
  const sheet = putSheet(page);
  await settled(sheet);
  await expect(sheet.getByText("No place yet")).toBeVisible();
  await expect(
    sheet.getByText(
      "Choose where it lives. This packet goes there, and so will the next one.",
    ),
  ).toBeVisible();
  // Add is there, says Add 1 and is unavailable. A script click (Playwright does not click what is aria-disabled).
  const add = sheet.locator('[data-put="add"]');
  await expect(add).toHaveText("Add 1");
  await expect(add).toHaveAttribute("aria-disabled", "true");
  await add.evaluate((el) => (el as HTMLElement).click());
  await expect(alertIn(sheet, "Choose where it goes first.")).toBeVisible();
  expect((await ledgerOf(app, nowhere)).length).toBe(0);

  // Scan where it goes: the sheet closes into a wait, with a sentence and a Cancel above the typed field.
  await sheet.getByRole("button", { name: "Scan where it goes" }).click();
  await expect(sheet).toBeHidden();
  await expect(
    page.getByText(
      `Scan the label of the place where Wing nut ${world.id} M5 goes.`,
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Cancel scanning a place" }),
  ).toBeVisible();
  // An item's label is not a place's: a toast says so and the wait stays.
  await typeCodeEnter(page, world.insert.code);
  await expect(
    toast(
      page,
      "That is not a place's label. Scan the label of the place it goes in, or Cancel.",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Cancel scanning a place" }),
  ).toBeVisible();
  // The place's label: M31 opens again with that place as its target.
  await typeCodeEnter(page, c1.code as string);
  await expect(sheet).toBeVisible();
  await expect(
    sheet.getByText("in C1 now \u00b7 a new place for it"),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Cancel scanning a place" }),
  ).toHaveCount(0);
  await sheet
    .getByRole("button", { name: `Add 1 to Box ${world.id} / C1` })
    .click();
  await expect(putStatus(sheet)).toContainText(
    `Added 1 to Box ${world.id} / C1. 1 there now.`,
  );
  await sheet.getByRole("button", { name: "Done" }).click();
  await expect(
    toast(
      page,
      new RegExp(`^Added 1 Wing nut ${world.id} M5 to Box ${world.id} / C1\\.`),
    ),
  ).toBeVisible();
  const placed = await app.api.get<{ stock: { quantity: number }[] }>(
    `/api/v1/items/${nowhere.id}`,
  );
  expect(placed.stock.map((row) => row.quantity)).toEqual([1]);

  // Cancel ends a wait, and writes nothing.
  const other = await createItem(app.api, {
    name: `Wing nut spare ${world.id}`,
    spec: "M6",
    tags: [world.id],
  });
  const otherCode = ean13();
  await rememberBarcode(app.api, other, otherCode);
  await typeCodeEnter(page, otherCode);
  await sheet.getByRole("button", { name: "Scan where it goes" }).click();
  await page.getByRole("button", { name: "Cancel scanning a place" }).click();
  await expect(
    page.getByRole("button", { name: "Cancel scanning a place" }),
  ).toHaveCount(0);
  // Cancel is gone with the wait: focus is in the typed form's code field, where the next code is typed.
  await expect(codeField(page)).toBeFocused();
  expect((await ledgerOf(app, other)).length).toBe(0);
});

test("no answer: the put-away request is lost after the server has it; the controls are kept as they were, Add again is the same press, and the stock changes once", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  await printerOnline(app);
  await setAfterPrint(page, "close");
  const world = await makeWorld(app);
  const code = ean13();
  await rememberBarcode(app.api, world.insert, code);
  // The browser logs the connection it lost on purpose.
  app.allowConsoleError(/ERR_CONNECTION_RESET/);
  // The Add (a server action whose body has an amount and a key) reaches the server, and its answer is lost once.
  let lost = 0;
  const keys: string[] = [];
  await page.route("**/scan**", async (route) => {
    const request = route.request();
    const body = request.postData() ?? "";
    if (
      request.method() === "POST" &&
      request.headers()["next-action"] &&
      body.includes('"amount"') &&
      body.includes('"key"')
    ) {
      keys.push(/"key":"([^"]+)"/.exec(body)?.[1] ?? "");
      if (lost === 0) {
        lost += 1;
        await route.fetch();
        await route.abort("connectionreset");
        return;
      }
    }
    await route.continue();
  });
  await openPutAway(app);
  await typeCode(page, code);
  const sheet = putSheet(page);
  await settled(sheet);
  await sheet
    .getByRole("button", { name: `Add 20 to Box ${world.id} / B2` })
    .click();
  await expect(
    alertIn(
      sheet,
      /^(No answer from Bindex|Could not reach Bindex)\. It may or may not have been added\. Press Add again: within two minutes it is not added twice\./,
    ),
  ).toBeVisible();
  // The controls are kept as they were, and the sheet says why.
  await expect(
    sheet.getByText(
      "Kept as it was until Bindex answers, so it is not added twice.",
    ),
  ).toBeVisible();
  await expect(
    sheet.getByRole("button", { name: "One pack more" }),
  ).toBeDisabled();
  await expect(
    sheet.getByRole("button", { name: "One pack fewer" }),
  ).toBeDisabled();
  await expect(
    sheet.getByRole("spinbutton", { name: "How many came in" }),
  ).toBeDisabled();
  // The chips are drawn as they were and press nothing: no button of the group is left to press.
  const lockedChips = sheet.getByRole("group", { name: "Where it goes" });
  await expect(lockedChips).toContainText(`Box ${world.id} / B2`);
  await expect(lockedChips.getByRole("button")).toHaveCount(0);
  // The server did add it, once.
  expect(
    (await ledgerOf(app, world.insert)).filter((m) => m.reason === "receive"),
  ).toHaveLength(1);

  // Add again: the same key, so nothing is added twice, and the answer is the first one's.
  await sheet
    .getByRole("button", { name: `Add 20 to Box ${world.id} / B2` })
    .click();
  // The answer is the first one's: 152, once. The label is still wanted, so the sheet stays.
  await expect(putStatus(sheet)).toContainText(
    `Added 20 to Box ${world.id} / B2. 152 there now.`,
  );
  expect(keys).toHaveLength(2);
  expect(keys[1]).toBe(keys[0]);
  expect(
    (await ledgerOf(app, world.insert)).filter((m) => m.reason === "receive"),
  ).toHaveLength(1);
});

test("D2: an emptied amount field keeps the last amount, and Add's words always say what a press adds; a number too big is kept as typed and Add refuses it; Enter in the field does nothing", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  await printerOnline(app);
  const world = await makeWorld(app);
  const code = ean13();
  await rememberBarcode(app.api, world.insert, code);
  await openPutAway(app);
  await typeCode(page, code);
  const sheet = putSheet(page);
  await settled(sheet);
  const amount = sheet.getByRole("spinbutton", { name: "How many came in" });
  const add = sheet.locator('[data-put="add"]');
  const words = `Add 20 to Box ${world.id} / B2`;
  await expect(add).toHaveText(words);

  // Typed to 40, then emptied: the field is empty and the button still says what a press adds.
  await amount.fill("40");
  await expect(add).toHaveText(`Add 40 to Box ${world.id} / B2`);
  await amount.fill("");
  await expect(amount).toHaveValue("");
  await expect(add).toHaveText(`Add 40 to Box ${world.id} / B2`);
  await expect(add).not.toHaveAttribute("aria-disabled", "true");
  // Enter in the field does nothing (it is in no form): the sheet stays, nothing is written.
  await amount.press("Enter");
  await expect(add).toHaveText(`Add 40 to Box ${world.id} / B2`);
  expect((await ledgerOf(app, world.insert)).map((m) => m.reason)).toEqual([
    "initial",
  ]);
  // When the field loses focus it shows the amount again, and the press adds exactly that.
  await sheet.getByRole("heading", { name: "Put away" }).focus();
  await expect(amount).toHaveValue("40");
  await amount.fill("");
  await expect(add).toHaveText(`Add 40 to Box ${world.id} / B2`);
  await add.click();
  await expect(putStatus(sheet)).toContainText(
    `Added 40 to Box ${world.id} / B2. 172 there now.`,
  );
  expect(
    (await ledgerOf(app, world.insert)).filter((m) => m.reason === "receive"),
  ).toEqual([expect.objectContaining({ delta: 40 })]);
  await sheet.getByRole("button", { name: "Done" }).click();
  await expect(sheet).toBeHidden();

  // A number too big (a reader's 13 digits into the amount field): kept as typed, never clamped, and refused.
  await typeCodeEnter(page, code);
  await settled(sheet);
  await amount.fill("5012345678917");
  await expect(amount).toHaveValue("5012345678917");
  await expect(amount).toHaveAttribute("aria-invalid", "true");
  await expect(
    alertIn(sheet, "Enter an amount from 1 to 100,000."),
  ).toBeVisible();
  await expect(add).toHaveText("Add");
  await expect(add).toHaveAttribute("aria-disabled", "true");
  await add.evaluate((el) => (el as HTMLElement).click());
  await expect(add).toHaveText("Add");
  expect(
    (await ledgerOf(app, world.insert)).filter((m) => m.reason === "receive"),
  ).toHaveLength(1);
  // Back in range, Add works again.
  await amount.fill("25");
  await expect(add).toHaveText(`Add 25 to Box ${world.id} / B2`);
  await expect(amount).not.toHaveAttribute("aria-invalid", "true");
});

test("a tap in the amount field selects the number, in WebKit too: the first digit typed replaces it", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  await printerOnline(app);
  const world = await makeWorld(app);
  const code = ean13();
  await rememberBarcode(app.api, world.insert, code);
  await openPutAway(app);
  await typeCode(page, code);
  const sheet = putSheet(page);
  await settled(sheet);
  const amount = sheet.getByRole("spinbutton", { name: "How many came in" });
  const add = sheet.locator('[data-put="add"]');
  await expect(add).toHaveText(`Add 20 to Box ${world.id} / B2`);
  await amount.tap();
  await expect
    .poll(() =>
      amount.evaluate((el: HTMLInputElement) => [
        el.selectionStart,
        el.selectionEnd,
      ]),
    )
    .toEqual([0, 2]);
  await page.keyboard.type("5");
  await expect(amount).toHaveValue("5");
  await expect(add).toHaveText(`Add 5 to Box ${world.id} / B2`);
});

test("a real press on Add while the amount is out of range sends nothing: the number stays as typed, the line and the unavailable Add stay, and nothing is added", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  await printerOnline(app);
  const world = await makeWorld(app);
  const code = ean13();
  await rememberBarcode(app.api, world.insert, code);
  await openPutAway(app);
  await typeCode(page, code);
  const sheet = putSheet(page);
  await settled(sheet);
  const amount = sheet.getByRole("spinbutton", { name: "How many came in" });
  const add = sheet.locator('[data-put="add"]');
  // Every request that carries a key is an Add (or a print): counted, so "sends nothing" is read from the wire.
  const sent: string[] = [];
  page.on("request", (request) => {
    const body = request.postData() ?? "";
    if (request.method() === "POST" && body.includes('"key"')) sent.push(body);
  });

  // A reader's 13 digits typed into the focused amount field: kept as typed, refused in words, Add unavailable.
  await amount.fill("5012345678917");
  await expect(amount).toHaveAttribute("aria-invalid", "true");
  await expect(
    alertIn(sheet, "Enter an amount from 1 to 100,000."),
  ).toBeVisible();
  await expect(add).toHaveText("Add");
  await expect(add).toHaveAttribute("aria-disabled", "true");
  // A person's press: the pointer goes down on Add and the field loses focus before the click lands. (Playwright's
  // click waits for an enabled button, so the actionability check is skipped; the press itself is a real pointer press.)
  await add.click({ force: true });
  await page.waitForTimeout(1500);
  expect(sent, "no request was sent").toEqual([]);
  await expect(amount).toHaveValue("5012345678917");
  await expect(amount).toHaveAttribute("aria-invalid", "true");
  await expect(
    alertIn(sheet, "Enter an amount from 1 to 100,000."),
  ).toBeVisible();
  await expect(add).toHaveText("Add");
  await expect(add).toHaveAttribute("aria-disabled", "true");
  expect((await ledgerOf(app, world.insert)).map((m) => m.reason)).toEqual([
    "initial",
  ]);
  // Leaving the field by Tab holds the number the same way.
  await amount.focus();
  await page.keyboard.press("Tab");
  await expect(amount).toHaveValue("5012345678917");
  await expect(amount).toHaveAttribute("aria-invalid", "true");
  // Back in range, Add works and adds exactly the number shown.
  await amount.fill("25");
  await expect(add).toHaveText(`Add 25 to Box ${world.id} / B2`);
  await add.click();
  await expect(putStatus(sheet)).toContainText(
    `Added 25 to Box ${world.id} / B2. 157 there now.`,
  );
  expect(sent).toHaveLength(1);
  expect(sent[0]).toContain('"amount":25');
  expect(
    (await ledgerOf(app, world.insert)).filter((m) => m.reason === "receive"),
  ).toEqual([expect.objectContaining({ delta: 25 })]);
});

test("Escape after Add closes the sheet with the toast and its Undo; Undo takes it back", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  await printerOnline(app);
  await fakePrinter.clearJobs();
  const world = await makeWorld(app);
  const code = ean13();
  await rememberBarcode(app.api, world.insert, code);
  await openPutAway(app);
  await typeCode(page, code);
  const sheet = putSheet(page);
  await settled(sheet);
  await sheet
    .getByRole("button", { name: `Add 20 to Box ${world.id} / B2` })
    .click();
  // A label is still wanted: the sheet stays, with Undo in its status line, Done and Print.
  await expect(putStatus(sheet)).toContainText(
    `Added 20 to Box ${world.id} / B2. 152 there now.`,
  );
  await expect(sheet.getByRole("button", { name: "Done" })).toBeVisible();
  await expect(
    sheet.getByRole("button", { name: "Print 1 label" }),
  ).toBeVisible();
  expect(await copiesSent()).toBe(0);

  await escapeSheet(page);
  await expect(sheet).toBeHidden();
  const added = toast(
    page,
    `Added 20 ${world.insertName} to Box ${world.id} / B2. 152 there now.`,
  );
  await expect(added).toBeVisible();
  await expect(codeField(page)).toBeFocused();
  await expectGreenToast(
    page,
    `Added 20 ${world.insertName} to Box ${world.id} / B2. 152 there now.`,
    { undo: 44 },
  );
  await added.getByRole("button", { name: "Undo" }).click();
  await expect(
    toast(page, `Took back 20 ${world.insertName}. 132 left.`),
  ).toBeVisible();
  await expectGreenToast(page, `Took back 20 ${world.insertName}. 132 left.`, {
    undo: false,
  });
  // The pop-up's button went with the pop-up: focus is back in the typed field, where a reader's next code goes.
  await expect(codeField(page)).toBeFocused();
  const item = await app.api.get<{ stock: { quantity: number }[] }>(
    `/api/v1/items/${world.insert.id}`,
  );
  expect(item.stock.reduce((sum, row) => sum + row.quantity, 0)).toBe(132);
});

test("the sheet's Undo after Add takes the stock back and gives the sheet back; a print after Add closes it three seconds later unless Keep open is pressed", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  await printerOnline(app);
  await fakePrinter.clearJobs();
  await setAfterPrint(page, "close");
  const world = await makeWorld(app);
  const code = ean13();
  await rememberBarcode(app.api, world.insert, code);
  // The page's clock is ours, so "three seconds later" is moved to, never waited for.
  await page.clock.install();
  await openPutAway(app);
  await typeCode(page, code);
  const sheet = putSheet(page);
  await settled(sheet);

  // Undo in the sheet: the quantity at the target is read again and the controls come back.
  await sheet
    .getByRole("button", { name: `Add 20 to Box ${world.id} / B2` })
    .click();
  await expectGreenNote(
    putStatus(sheet),
    `Added 20 to Box ${world.id} / B2. 152 there now.`,
    { undo: 52 },
  );
  await putStatus(sheet).getByRole("button", { name: "Undo" }).click();
  // Undone is something that has just happened too: the green note, with nothing more to take back.
  await expectGreenNote(putStatus(sheet), "Undone. 132 in B2 now.", {
    undo: false,
  });
  await expect(putStatus(sheet)).toBeFocused();
  await expect(
    sheet.getByRole("spinbutton", { name: "How many came in" }),
  ).toBeVisible();
  await expect(
    sheet.getByRole("button", { name: `Add 20 to Box ${world.id} / B2` }),
  ).toBeVisible();
  expect(
    (await ledgerOf(app, world.insert))
      .filter((m) => m.reason === "receive")
      .map((m) => m.delta),
  ).toEqual([20]);
  const afterUndo = await app.api.get<{ stock: { quantity: number }[] }>(
    `/api/v1/items/${world.insert.id}`,
  );
  expect(afterUndo.stock.reduce((sum, row) => sum + row.quantity, 0)).toBe(132);

  // Add again, then Print: the short sent bar with Keep open, and the sheet closes 3 s later.
  await sheet
    .getByRole("button", { name: `Add 20 to Box ${world.id} / B2` })
    .click();
  await expect(putStatus(sheet)).toContainText("152 there now.");
  await sheet.getByRole("button", { name: "Print 1 label" }).click();
  await expect(sheet.getByText("Label sent to Workshop Zebra.")).toBeVisible();
  const keep = sheet.getByRole("button", { name: "Keep open" });
  await expect(keep).toBeVisible();
  await page.clock.fastForward(2500);
  await expect(sheet).toBeVisible();
  await page.clock.fastForward(1000);
  await expect(sheet).toBeHidden();
  await expect(
    toast(
      page,
      `Added 20 ${world.insertName} to Box ${world.id} / B2. 152 there now.`,
    ),
  ).toBeVisible();
  expect(await copiesSent()).toBe(1);

  // Keep open: the countdown is given up, and the sheet stays until Done.
  await typeCodeEnter(page, code);
  await settled(sheet);
  await sheet
    .getByRole("button", { name: `Add 20 to Box ${world.id} / B2` })
    .click();
  await expect(putStatus(sheet)).toContainText("172 there now.");
  await sheet.getByRole("button", { name: "Print 1 label" }).click();
  await expect(sheet.getByRole("button", { name: "Keep open" })).toBeVisible();
  await sheet.getByRole("button", { name: "Keep open" }).click();
  await expect(sheet.getByRole("button", { name: "Keep open" })).toHaveCount(0);
  await page.clock.fastForward(10_000);
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Done" })).toBeVisible();
  await sheet.getByRole("button", { name: "Done" }).click();
  await expect(sheet).toBeHidden();
  await expect(
    toast(
      page,
      `Added 20 ${world.insertName} to Box ${world.id} / B2. 172 there now.`,
    ),
  ).toBeVisible();
});

test("with After printing set to Keep it open, a print after Add does not close the sheet; Done does", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  await printerOnline(app);
  await setAfterPrint(page, "stay");
  try {
    const world = await makeWorld(app);
    const code = ean13();
    await rememberBarcode(app.api, world.insert, code);
    await page.clock.install();
    await openPutAway(app);
    await typeCode(page, code);
    const sheet = putSheet(page);
    await settled(sheet);
    await sheet
      .getByRole("button", { name: `Add 20 to Box ${world.id} / B2` })
      .click();
    await expect(putStatus(sheet)).toContainText("152 there now.");
    await sheet.getByRole("button", { name: "Print 1 label" }).click();
    await expect(
      sheet.getByText(/^Label sent to Workshop Zebra/),
    ).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Keep open" })).toHaveCount(
      0,
    );
    await page.clock.fastForward(10_000);
    await expect(sheet).toBeVisible();
    await sheet.getByRole("button", { name: "Done" }).click();
    await expect(sheet).toBeHidden();
    await expect(
      toast(
        page,
        `Added 20 ${world.insertName} to Box ${world.id} / B2. 152 there now.`,
      ),
    ).toBeVisible();
  } finally {
    await setAfterPrint(page, "close");
  }
});

test("an archived item is found by its label: the sheet says so, offers Open item, and has no Add", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const world = await makeWorld(app);
  const old = await createItem(app.api, {
    name: `Old washer ${world.id}`,
    spec: "M4",
    tags: [world.id],
    placement: { locationId: cell(world.box, "A1").id, quantity: 3 },
  });
  await app.api.post(`/api/v1/items/${old.id}/archive`);
  await openPutAway(app);
  await typeCode(page, old.code);
  const sheet = putSheet(page);
  await settled(sheet);
  await expect(
    sheet.getByText(
      `Old washer ${world.id} M4 is archived. Restore it from its page to put stock away.`,
    ),
  ).toBeVisible();
  await expect(sheet.getByRole("link", { name: "Open item" })).toHaveAttribute(
    "href",
    `/i/${old.code}?from=%2Fscan`,
  );
  await expect(sheet.locator('[data-put="add"]')).toHaveCount(0);
  await expect(sheet.getByRole("spinbutton")).toHaveCount(0);
  await expect(sheet.getByText("Goes in")).toHaveCount(0);
  expect((await ledgerOf(app, old)).map((m) => m.reason)).toEqual(["initial"]);
});

test("Look up, Take out and Count find the item by a remembered barcode: a UPC-A typed or read as 13 digits is one barcode", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  await printerOnline(app);
  const world = await makeWorld(app);
  const upc = upcA();
  await rememberBarcode(app.api, world.insert, upc);
  // An open stock check of the box, so that Count has a line to go to.
  const check = await app.api.post<{ id: string }>("/api/v1/stock-checks", {
    scopeLocationId: world.box.box.code,
  });

  await app.visit("/scan");
  // Look up: the 13-digit form of the UPC-A (what a camera reads) finds the item.
  await page.getByRole("button", { name: "Look up", exact: true }).click();
  await typeCodeEnter(page, `0${upc}`);
  const found = page.getByRole("dialog", { name: "Found it" });
  await expect(found).toContainText(world.insert.name);
  await escapeSheet(page);
  await expect(found).toBeHidden();
  await typeCodeEnter(page, upc);
  await expect(found).toContainText(world.insert.name);
  await escapeSheet(page);
  await expect(found).toBeHidden();

  // Take out: the code opens the sheet and removes nothing; its button removes one, and the pop-up's Undo puts it back.
  await page.getByRole("button", { name: "Take out", exact: true }).click();
  await typeCodeEnter(page, `0${upc}`);
  const takeOut = takeSheet(page);
  await expect(
    takeOut.getByRole("link", { name: `Open ${world.insertName}` }),
  ).toBeVisible();
  expect(
    (await ledgerOf(app, world.insert)).filter((m) => m.reason === "consume"),
  ).toEqual([]);
  await takeConfirm(takeOut).click();
  await expectGreenToast(
    page,
    new RegExp(`^Removed 1 ${world.insertName}\\. 131 left`),
    { undo: 44 },
  );
  expect(
    (await ledgerOf(app, world.insert))
      .filter((m) => m.reason === "consume")
      .map((m) => m.delta),
  ).toEqual([-1]);
  await page.getByRole("button", { name: "Undo" }).click();
  await expectGreenToast(
    page,
    new RegExp(`^Put back 1 ${world.insertName}\\. 132 left`),
    { undo: false },
  );

  // Count: the open check's line for the item.
  await page.getByRole("button", { name: "Count", exact: true }).click();
  await typeCodeEnter(page, upc);
  await expect(page).toHaveURL(new RegExp(`/check/${check.id}`));
  // Put the stored mode back for the specs that follow.
  await app.visit("/scan");
  await page.getByRole("button", { name: "Look up", exact: true }).click();
});

test("a tool whose print fails: the line says its label is waiting in Labels and offers no second press, so one press leaves one job", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  await printerOnline(app);
  const world = await makeWorld(app);
  const tool = await createItem(app.api, {
    kind: "tool",
    name: `Tap wrench ${world.id}`,
    tags: [world.id],
    placement: { locationId: cell(world.box, "A2").id, quantity: 1 },
  });
  const code = ean13();
  await rememberBarcode(app.api, tool, code);
  await fakePrinter.clearJobs();
  await openPutAway(app);
  await typeCode(page, code);
  const sheet = putSheet(page);
  await settled(sheet);
  await expect(
    sheet.getByText("Bindex has no record of a label for it."),
  ).toBeVisible();
  await fakePrinter.setMode("refuse");
  try {
    await sheet
      .getByRole("button", { name: "Print label", exact: true })
      .click();
    await expect(
      alertIn(sheet, /^Label not sent\. Printer at 127\.0\.0\.1:\d+ refused/),
    ).toBeVisible();
    await expect(
      sheet.getByText("Its label is waiting in Labels and has not been sent."),
    ).toBeVisible();
    await expect(
      sheet.getByText("Bindex has no record of a label for it."),
    ).toHaveCount(0);
    // Nothing on the sheet makes a second job for it.
    await expect(sheet.getByRole("button", { name: /^Print/ })).toHaveCount(0);
    const mine = (await newestJobs(app, 5)).filter((j) => j.itemId === tool.id);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ status: "failed", copies: 1 });
    // Add closes the sheet; the waiting label is still the one job.
    await sheet.getByRole("button", { name: /^Add 1 to / }).click();
    await expect(sheet).toBeHidden();
    expect(
      (await newestJobs(app, 5)).filter((j) => j.itemId === tool.id),
    ).toHaveLength(1);
    await app.api.post(`/api/v1/print-jobs/${mine[0]?.id}/cancel`);
  } finally {
    await fakePrinter.setMode("online");
  }
});

test("a new packet's Add never reuses the key of an earlier sheet whose answer was lost: the second delivery is counted", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  await printerOnline(app);
  await setAfterPrint(page, "close");
  const world = await makeWorld(app);
  const code = ean13();
  await rememberBarcode(app.api, world.insert, code);
  app.allowConsoleError(/ERR_CONNECTION_RESET/);
  // The first Add reaches the server and its answer is lost; every Add's key is kept.
  let lost = 0;
  const keys: string[] = [];
  await page.route("**/scan**", async (route) => {
    const request = route.request();
    const body = request.postData() ?? "";
    if (
      request.method() === "POST" &&
      request.headers()["next-action"] &&
      body.includes('"amount"') &&
      body.includes('"key"')
    ) {
      keys.push(/"key":"([^"]+)"/.exec(body)?.[1] ?? "");
      if (lost === 0) {
        lost += 1;
        await route.fetch();
        await route.abort("connectionreset");
        return;
      }
    }
    await route.continue();
  });
  await openPutAway(app);
  await typeCode(page, code);
  const sheet = putSheet(page);
  await settled(sheet);
  await sheet
    .getByRole("button", { name: `Add 20 to Box ${world.id} / B2` })
    .click();
  await expect(
    alertIn(sheet, /It may or may not have been added\./),
  ).toBeVisible();
  const receives = async () =>
    (await ledgerOf(app, world.insert)).filter((m) => m.reason === "receive");
  expect(await receives()).toHaveLength(1);

  // The owner closes the sheet and scans the next packet of the same item: a new sheet, a new press.
  await sheet.getByRole("button", { name: "Close" }).first().click();
  await expect(sheet).toBeHidden();
  await typeCode(page, code);
  await expect(sheet).toBeVisible();
  await settled(sheet);
  // The new sheet is drawn from the server: the first packet is in already.
  await expect(sheet.getByText("in B2 now")).toBeVisible();
  await expect(sheet.locator(".type-qty", { hasText: "152" })).toBeVisible();
  await sheet
    .getByRole("button", { name: `Add 20 to Box ${world.id} / B2` })
    .click();
  await expect(putStatus(sheet)).toContainText(
    `Added 20 to Box ${world.id} / B2. 172 there now.`,
  );
  expect(keys).toHaveLength(2);
  expect(keys[1], "a new sheet makes a new key").not.toBe(keys[0]);
  expect(await receives()).toHaveLength(2);
  expect((await ledgerOf(app, world.insert))[0]).toMatchObject({ delta: 20 });
});

test("the owner leaves the sheet by its link and comes back: the quantity, the chips and the label line are drawn again from what is true now", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  await printerOnline(app);
  await setAfterPrint(page, "close");
  const world = await makeWorld(app);
  const tool = await createItem(app.api, {
    kind: "tool",
    name: `Tap wrench ${world.id}`,
    tags: [world.id],
    placement: { locationId: cell(world.box, "A2").id, quantity: 10 },
  });
  const insertCode = ean13();
  const toolCode = ean13();
  await rememberBarcode(app.api, world.insert, insertCode);
  await rememberBarcode(app.api, tool, toolCode);
  await fakePrinter.clearJobs();

  // The quantity and the chip: 10 are taken out elsewhere while the owner looks at the item's page.
  await openPutAway(app);
  await typeCode(page, insertCode);
  const sheet = putSheet(page);
  await settled(sheet);
  await expect(sheet.getByText("in B2 now")).toBeVisible();
  await expect(sheet.locator(".type-qty", { hasText: "132" })).toBeVisible();
  await sheet.getByRole("link", { name: `Open ${world.insertName}` }).click();
  await expect(page).toHaveURL(new RegExp(`/i/${world.insert.code}`));
  await app.api.post("/api/v1/stock/adjust", {
    itemId: world.insert.id,
    locationId: cell(world.box, "B2").id,
    delta: -10,
    reason: "consume",
  });
  // Another place of a long name gains the most while the owner is away: the chips are listed most-first again.
  const longBox = await createBox(app.api, {
    name: `Drawer unit with the labelled sorting trays ${world.id}`,
    rows: 1,
    cols: 2,
    parentId: world.room.id,
  });
  await app.api.post("/api/v1/stock/adjust", {
    itemId: world.insert.id,
    locationId: cell(longBox, "A1").id,
    delta: 500,
    reason: "receive",
  });
  await page.goBack();
  await expect(sheet).toBeVisible();
  await expect(sheet.locator(".type-qty", { hasText: "122" })).toBeVisible();
  // R3: the redraw keeps the chosen place (B2) and brings its chip into view inside the row, with its quantity,
  // without moving focus out of the sheet and without scrolling the sheet itself.
  const chosen = sheet
    .getByRole("group", { name: "Where it goes" })
    .getByRole("button", { name: `Box ${world.id} / B2, 122` });
  await expect(chosen).toHaveAttribute("aria-pressed", "true");
  await expect
    .poll(async () =>
      chosen.evaluate((chip) => {
        const row = chip.closest("fieldset");
        if (!row) return "no row";
        const c = chip.getBoundingClientRect();
        const r = row.getBoundingClientRect();
        return c.left >= r.left - 1 && c.right <= r.right + 1
          ? "inside"
          : `chip ${Math.round(c.left)}..${Math.round(c.right)} row ${Math.round(r.left)}..${Math.round(r.right)}`;
      }),
    )
    .toBe("inside");
  expect(
    await sheet.evaluate((dialog) => dialog.scrollTop),
    "the sheet itself was not scrolled",
  ).toBe(0);
  await expect(sheet.locator(".type-qty", { hasText: "132" })).toHaveCount(0);
  await expect(
    sheet
      .getByRole("group", { name: "Where it goes" })
      .getByRole("button", { name: `Box ${world.id} / B2, 122` }),
  ).toBeVisible();
  // A press says the true figure too.
  await sheet
    .getByRole("button", { name: `Add 20 to Box ${world.id} / B2` })
    .click();
  await expect(putStatus(sheet)).toContainText(
    `Added 20 to Box ${world.id} / B2. 142 there now.`,
  );
  await sheet.getByRole("button", { name: "Done" }).click();
  await expect(sheet).toBeHidden();

  // The label line: a label is sent elsewhere meanwhile, so Print label no longer stands.
  await typeCode(page, toolCode);
  await expect(
    sheet.getByText("Bindex has no record of a label for it."),
  ).toBeVisible();
  await sheet.getByRole("link", { name: `Open ${tool.name}` }).click();
  await expect(page).toHaveURL(new RegExp(`/i/${tool.code}`));
  await app.api.post("/api/v1/labels/print", {
    targets: [{ itemId: tool.id }],
  });
  expect(await copiesSent()).toBe(1);
  await page.goBack();
  await expect(sheet).toBeVisible();
  await expect(
    sheet.getByText(
      /^Label sent \d{1,2} [A-Z][a-z]{2} \d{4}\. Print another only if it is missing\.$/,
    ),
  ).toBeVisible();
  await expect(
    sheet.getByText("Bindex has no record of a label for it."),
  ).toHaveCount(0);
  await expect(
    sheet.getByRole("button", { name: "Print label", exact: true }),
  ).toHaveCount(0);
  expect(await copiesSent()).toBe(1);
  await sheet.getByRole("button", { name: /^Add 1 to / }).click();
  await expect(sheet).toBeHidden();
  expect(await copiesSent()).toBe(1);
});

test("long names: Add keeps its amount in view, the link and the chips stay inside the sheet, the item's name is shown whole, and the footer is in view, at 390 and at 320", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  await printerOnline(app);
  const id = tag();
  const room = await createPlace(app.api, { kind: "room", name: `Shop ${id}` });
  const shelfName = `Upper shelf above the long bench beside the window ${id}`;
  const shelf = await createPlace(app.api, {
    kind: "shelf",
    name: shelfName,
    parentId: room.id,
  });
  const box = await createBox(app.api, {
    name: `Drawer unit with the labelled sorting trays ${id}`,
    rows: 1,
    cols: 2,
    parentId: room.id,
  });
  const itemName = `Heat-set threaded insert for thermoplastic prints, knurled body ${id}`;
  const item = await createItem(app.api, {
    name: itemName,
    spec: "M3 x 5 x 4",
    tags: [id],
    placement: { locationId: shelf.id, quantity: 40 },
  });
  const second = cell(box, "A1");
  await app.api.post("/api/v1/stock/adjust", {
    itemId: item.id,
    locationId: second.id,
    delta: 5,
    reason: "receive",
  });
  // A second compartment of the same long-named box: the two chips differ only in their last step.
  await app.api.post("/api/v1/stock/adjust", {
    itemId: item.id,
    locationId: cell(box, "B1").id,
    delta: 3,
    reason: "receive",
  });
  const code = ean13();
  await rememberBarcode(app.api, item, code);

  for (const [width, height] of [
    [390, 844],
    [320, 568],
  ] as const) {
    await page.setViewportSize({ width, height });
    await openPutAway(app);
    await typeCode(page, code);
    const sheet = putSheet(page);
    await expect(sheet).toBeVisible();
    await settled(sheet);
    const facts = await sheet.evaluate((dialog, expected) => {
      const box = dialog.getBoundingClientRect();
      const inside = (el: Element) => {
        const r = el.getBoundingClientRect();
        return r.left >= box.left - 1 && r.right <= box.right + 1;
      };
      const add = dialog.querySelector<HTMLElement>('[data-put="add"]');
      const link = [...dialog.querySelectorAll<HTMLElement>("a")].find((a) =>
        (a.getAttribute("aria-label") ?? "").startsWith("Open Upper shelf"),
      );
      const row = dialog.querySelector<HTMLElement>(
        '[data-put="chips"] fieldset',
      );
      const chips = row
        ? [...row.querySelectorAll<HTMLElement>("button")].map((b) => {
            const r = b.getBoundingClientRect();
            const rowBox = row.getBoundingClientRect();
            return {
              name: b.getAttribute("aria-label"),
              width: r.width,
              rowWidth: rowBox.width,
              cut: [...b.querySelectorAll("span")].some(
                (s) => s.scrollWidth > s.clientWidth + 1,
              ),
            };
          })
        : [];
      const name = [...dialog.querySelectorAll<HTMLElement>("span")].find(
        (s) => s.textContent === expected,
      );
      return {
        addText: add?.textContent ?? "",
        addWrapped: add ? add.scrollWidth <= add.clientWidth + 1 : false,
        addInside: add ? inside(add) : false,
        linkInside: link ? inside(link) : false,
        linkHeight: link?.getBoundingClientRect().height ?? 0,
        chips,
        nameCut: name ? name.scrollWidth > name.clientWidth + 1 : true,
        nameFound: name !== undefined,
      };
    }, itemName);
    const at = `at ${width} px`;
    expect(facts.addText, `Add's words ${at}`).toMatch(
      /^Add 1 to Shop .* \/ Upper shelf/,
    );
    expect(facts.addWrapped, `Add's words stay in the button ${at}`).toBe(true);
    expect(facts.addInside, `Add is inside the sheet ${at}`).toBe(true);
    expect(facts.linkInside, `the link is inside the sheet ${at}`).toBe(true);
    expect(facts.nameFound, `the item's name ${at}`).toBe(true);
    expect(facts.nameCut, `the item's name is whole ${at}`).toBe(false);
    for (const chip of facts.chips) {
      expect(
        chip.width,
        `a chip is never wider than its row ${at}: ${chip.name}`,
      ).toBeLessThanOrEqual(chip.rowWidth + 1);
    }
    // R2: the place's own name is never the cut part. Both compartments of the long-named box show theirs whole
    // ("... / A1", "... / B1"), the path in front of it is what gives way, and the quantity follows.
    const compartments = await sheet.evaluate((dialog) =>
      [...dialog.querySelectorAll<HTMLElement>('[data-put="chips"] button')]
        .filter((b) =>
          (b.getAttribute("aria-label") ?? "").includes("Drawer unit"),
        )
        .map((b) => {
          const own = b.querySelector<HTMLElement>("span.whitespace-pre");
          const path = own?.previousElementSibling as HTMLElement | null;
          const chipBox = b.getBoundingClientRect();
          const ownBox = own?.getBoundingClientRect();
          return {
            name: b.getAttribute("aria-label") ?? "",
            own: (own?.textContent ?? "").trim(),
            ownCut: own ? own.scrollWidth > own.clientWidth + 1 : true,
            pathCut: path ? path.scrollWidth > path.clientWidth + 1 : false,
            ownInside: ownBox ? ownBox.right <= chipBox.right + 1 : false,
          };
        }),
    );
    expect(
      compartments.map((c) => c.own),
      `both compartments show their own name ${at}`,
    ).toEqual(["/ A1", "/ B1"]);
    for (const c of compartments) {
      expect(c.ownCut, `${c.name}: its own name is whole ${at}`).toBe(false);
      expect(
        c.ownInside,
        `${c.name}: its own name is inside its chip ${at}`,
      ).toBe(true);
      expect(c.pathCut, `${c.name}: the path in front gives way ${at}`).toBe(
        true,
      );
    }
    // The long label is the cut part, and the quantity is named whole beside it.
    const long = facts.chips.find((c) => c.name?.includes("Upper shelf"));
    expect(long?.name).toMatch(/, 40$/);
    // S2: when the own name itself is longer than the chip, it is the cut part (with an ellipsis), the path in front has
    // given way entirely, and nothing is painted over the quantity, which is whole inside the chip.
    const own = await sheet.evaluate((dialog) => {
      const chip = [
        ...dialog.querySelectorAll<HTMLElement>('[data-put="chips"] button'),
      ].find((b) =>
        (b.getAttribute("aria-label") ?? "").includes("Upper shelf"),
      );
      const kept = chip?.querySelector<HTMLElement>("span.whitespace-pre");
      const detail = chip?.querySelector<HTMLElement>("span.type-small");
      if (!chip || !kept || !detail) return null;
      const k = kept.getBoundingClientRect();
      const q = detail.getBoundingClientRect();
      const c = chip.getBoundingClientRect();
      return {
        keptRight: k.right,
        detailLeft: q.left,
        detailRight: q.right,
        detailText: detail.textContent,
        detailWhole: detail.scrollWidth <= detail.clientWidth + 1,
        chipLeft: c.left,
        chipRight: c.right,
        keptCut: kept.scrollWidth > kept.clientWidth + 1,
        keptEllipsis: getComputedStyle(kept).textOverflow === "ellipsis",
      };
    });
    expect(own, `the long chip's parts ${at}`).not.toBeNull();
    expect(own?.keptCut, `the own name is the cut part ${at}`).toBe(true);
    expect(
      own?.keptEllipsis,
      `the cut own name ends in an ellipsis ${at}`,
    ).toBe(true);
    expect(
      own?.keptRight ?? 9999,
      `the own name stops at the quantity ${at}`,
    ).toBeLessThanOrEqual((own?.detailLeft ?? 0) + 0.5);
    expect(own?.detailText, `the quantity ${at}`).toBe("40");
    expect(own?.detailWhole, `the quantity is whole ${at}`).toBe(true);
    expect(
      own?.detailLeft ?? 0,
      `the quantity is inside the chip, left ${at}`,
    ).toBeGreaterThanOrEqual((own?.chipLeft ?? 9999) - 0.5);
    expect(
      own?.detailRight ?? 9999,
      `the quantity is inside the chip, right ${at}`,
    ).toBeLessThanOrEqual((own?.chipRight ?? 0) + 0.5);
    // The ending row is wholly in view as the sheet opens, and nothing hides behind it at the end of the scroll.
    const ends = await footerFacts(sheet);
    expect(ends.footer?.bottom ?? 9999).toBeLessThanOrEqual(
      ends.viewportHeight + 0.5,
    );
    expect(ends.footer?.top ?? 0).toBeGreaterThanOrEqual(0);
    expect(ends.lastContentBottomAtEnd ?? 0).toBeLessThanOrEqual(
      (ends.footerTopAtEnd ?? 0) + 0.5,
    );
    // The whole page never scrolls sideways.
    await app.check();
    // Tidy: close the sheet and the keyboard-reachable end of the chip row works.
    const other = sheet.getByRole("button", { name: "Another place…" });
    await other.focus();
    await expect(other).toBeFocused();
    expect(
      await other.evaluate((el) => {
        const row = el.closest("fieldset");
        if (!row) return false;
        const r = el.getBoundingClientRect();
        const w = row.getBoundingClientRect();
        // Focus brought it into the row's view.
        return r.right <= w.right + 1 && r.left >= w.left - 1;
      }),
      `Another place… is reachable by keyboard ${at}`,
    ).toBe(true);
    await sheet.getByRole("button", { name: "Close" }).first().click();
    await expect(sheet).toBeHidden();
  }
});

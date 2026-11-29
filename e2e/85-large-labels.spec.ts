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
import { setAfterPrint, setLargeLabels } from "./support/settings";
import { expect, test } from "./support/test";

/**
 * Flow 85: the second label size. With "Print 50 × 40 mm labels too" on, a label
 * popup has a button for each size; a size goes only to a printer whose roll
 * is that size, and the roll is what the owner said. The fake printer has no
 * media, so what it proves is what Bindex sends and when.
 */

test("two sizes: the wrong roll sends nothing, the roll is said, the large label goes out, the small one is refused, and with the setting off nothing changes", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/inventory");
  await ensurePrinter(app.api, Number(e2eEnv("E2E_PRINTER_PORT")));
  await fakePrinter.setMode("online");
  // The popup stays open after a print, so each result can be looked at.
  await setAfterPrint(page, "stay");
  const room = await createPlace(app.api, { kind: "room", name: `Room ${id}` });
  const box = await createBox(app.api, {
    name: `Big box ${id}`,
    rows: 2,
    cols: 3,
    parentId: room.id,
  });
  await setLargeLabels(page, true);

  try {
    await app.visit(`/places/${box.box.code}`);
    const opener = page.getByRole("button", { name: "Print box label" });
    await opener.click();
    const sheet = page.getByRole("dialog", { name: "Box label" });
    await expect(sheet).toBeVisible();

    // Both previews at their true sizes, both buttons, in this order.
    await expect(sheet.getByText("35 × 15 mm · 1 copy")).toBeVisible();
    await expect(sheet.getByText("50 × 40 mm · 1 copy")).toBeVisible();
    const small = sheet.getByRole("button", {
      name: "Print 35 × 15 mm",
      exact: true,
    });
    const large = sheet.getByRole("button", {
      name: "Print 50 × 40 mm",
      exact: true,
    });
    await expect(small).toBeVisible();
    await expect(large).toBeVisible();
    // 35 × 15 mm first, whatever the sheet's slide-in is doing: compare their order in the page.
    const largeHandle = await large.elementHandle();
    expect(
      await small.evaluate(
        (el, other) =>
          Boolean(
            other &&
              el.compareDocumentPosition(other as Node) &
                Node.DOCUMENT_POSITION_FOLLOWING,
          ),
        largeHandle,
      ),
      "35 × 15 mm first",
    ).toBe(true);
    await expect(
      sheet.getByText("Workshop Zebra has the 35 × 15 mm roll in.", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      sheet.getByRole("link", { name: "Print in browser, 50 × 40 mm" }),
    ).toHaveAttribute("href", /\/labels\/print\?place=.*&size=50x40$/);

    // The printer holds the small roll: the large label is refused, and nothing is sent.
    const before = await fakePrinter.snapshot();
    await large.click();
    const refusal = sheet
      .getByRole("status")
      .filter({ hasText: "Nothing was sent." });
    await expect(refusal).toContainText(
      "Nothing was sent. Workshop Zebra has the 35 × 15 mm roll in.",
    );
    await expect(refusal).toContainText("To print 50 × 40 mm:");
    await expect(refusal).toContainText("Load the 50 × 40 mm roll.");
    await expect(refusal).toBeInViewport();
    const after = await fakePrinter.snapshot();
    expect(after.connections).toBe(before.connections);
    expect(after.labels).toEqual(before.labels);
    // A refusal is never green.
    expect(
      await refusal.evaluate((el) => getComputedStyle(el).backgroundColor),
    ).not.toBe("rgb(61, 190, 110)");

    // Calibrate sends the printer's own calibration, and says what to do next.
    await refusal
      .getByRole("button", { name: "Calibrate", exact: true })
      .click();
    await expect(
      refusal.getByText(
        "Calibration sent to Workshop Zebra. When it stops feeding, press The 50 × 40 mm roll is in.",
      ),
    ).toBeVisible();

    // The owner says the roll is in: nothing prints, the roll line and the primary follow.
    await refusal
      .getByRole("button", { name: "The 50 × 40 mm roll is in" })
      .click();
    await expect(
      sheet.getByText(
        "Saved: Workshop Zebra has the 50 × 40 mm roll in. Press Print 50 × 40 mm.",
      ),
    ).toBeVisible();
    await expect(
      sheet.getByText("Workshop Zebra has the 50 × 40 mm roll in.", {
        exact: true,
      }),
    ).toBeVisible();
    expect((await fakePrinter.snapshot()).labels).toEqual(before.labels);
    await expect(large).toHaveClass(/bg-accent/);
    await expect(small).not.toHaveClass(/bg-accent/);

    // Print 50 × 40 mm: the large format is recalled at its own size, and the notice is green.
    await fakePrinter.clearJobs();
    await large.click();
    const sent = sheet.getByRole("status").filter({
      hasText: /50 × 40 mm label sent to Workshop Zebra \(127\.0\.0\.1:\d+\)\./,
    });
    await expect(sent).toBeVisible();
    await expect(sent).toBeInViewport({ ratio: 1 });
    expect(
      await sent.evaluate((el) => getComputedStyle(el).backgroundColor),
    ).toBe("rgb(61, 190, 110)");
    await expect(sent).toContainText("The printer does not confirm a print");
    await expect
      .poll(async () => (await fakePrinter.snapshot()).labels.length)
      .toBe(1);
    const label = (await fakePrinter.snapshot()).labels[0] as string;
    expect(label).toMatch(/\^XFE:BXW1[ABC]\.ZPL/);
    expect(label).toContain("^PW400");
    expect(label).toContain("^LL320");
    expect(label).not.toContain("^LH");
    expect(label).toContain("BIG BOX");
    const files = Object.keys((await fakePrinter.snapshot()).files);
    expect(files.some((name) => /BXW1[ABC]\.ZPL$/.test(name))).toBe(true);

    // The roll is now the large one, so the small label is the one refused.
    const labelsNow = (await fakePrinter.snapshot()).labels.length;
    await small.click();
    await expect(
      sheet.getByRole("status").filter({
        hasText: "Nothing was sent. Workshop Zebra has the 50 × 40 mm roll in.",
      }),
    ).toBeVisible();
    await page.waitForTimeout(300);
    expect((await fakePrinter.snapshot()).labels.length).toBe(labelsNow);

    // Print in browser at 50 × 40 mm: the sheet is drawn at that size.
    await sheet
      .getByRole("link", { name: "Print in browser, 50 × 40 mm" })
      .click();
    await expect(page).toHaveURL(/\/labels\/print\?.*size=50x40/);
    await expect(
      page.getByText("In the print dialog choose the 50 × 40 mm label size"),
    ).toBeVisible();
    const drawn = page.locator(".bx-label img").first();
    await expect(drawn).toBeVisible();
    const width = await drawn.evaluate(
      (el) => el.getBoundingClientRect().width,
    );
    expect(Math.round(width)).toBe(Math.round((50 / 25.4) * 96));
    expect(
      await page.evaluate(() =>
        [...document.querySelectorAll("style")]
          .map((style) => style.textContent)
          .join("\n"),
      ),
    ).toContain("size: 50mm 40mm");

    // Printer settings names the roll the owner said is in, not the stored 35 × 15 mm size.
    await app.visit("/settings/printer");
    await expect(
      page.getByText("Workshop Zebra · 50 × 40 mm roll", { exact: true }),
    ).toBeVisible();

    // Turning the setting off puts every printer back on the 35 × 15 mm roll.
    await setLargeLabels(page, false);
    await app.visit("/settings/printer");
    await expect(page.getByText("Roll in this printer")).toHaveCount(0);
    await expect(
      page.getByText("Workshop Zebra · 35×15 mm", { exact: true }),
    ).toBeVisible();
    // Remove the stored formats (the large ones too), then a fresh printer gets exactly seven.
    await page.getByRole("button", { name: "Remove Bindex formats" }).click();
    await page.getByRole("button", { name: "Remove formats" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: /Removed/ }),
    ).toBeVisible();
    expect(Object.keys((await fakePrinter.snapshot()).files)).toEqual([]);
    await page.getByRole("button", { name: "Install or verify" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: "Installed 7 formats" }),
    ).toBeVisible();
    expect(
      Object.keys((await fakePrinter.snapshot()).files).filter((name) =>
        name.includes("BXW"),
      ),
    ).toEqual([]);
  } finally {
    await setLargeLabels(page, false);
    await setAfterPrint(page, "close");
  }
});

test("with 50 × 40 mm labels off the popup has today's controls and no size buttons", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/inventory");
  await ensurePrinter(app.api, Number(e2eEnv("E2E_PRINTER_PORT")));
  await fakePrinter.setMode("online");
  await setLargeLabels(page, false);
  const room = await createPlace(app.api, { kind: "room", name: `Room ${id}` });
  const box = await createBox(app.api, {
    name: `Small box ${id}`,
    rows: 2,
    cols: 2,
    parentId: room.id,
  });
  await app.visit(`/places/${box.box.code}`);
  await page.getByRole("button", { name: "Print box label" }).click();
  const sheet = page.getByRole("dialog", { name: "Box label" });
  await expect(sheet.getByText("35 × 15 mm · 1 copy")).toBeVisible();
  await expect(
    sheet.getByRole("button", { name: "Print label", exact: true }),
  ).toBeVisible();
  await expect(
    sheet.getByRole("link", { name: "Print in browser", exact: true }),
  ).toBeVisible();
  await expect(sheet.getByText(/50 × 40 mm/)).toHaveCount(0);
  await expect(sheet.getByText("Print in browser").first()).toBeVisible();
});

test("in a part's sheet, saying the roll is in loads the block again: the roll line and the primary follow", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/inventory");
  await ensurePrinter(app.api, Number(e2eEnv("E2E_PRINTER_PORT")));
  await fakePrinter.setMode("online");
  await setAfterPrint(page, "stay");
  const room = await createPlace(app.api, { kind: "room", name: `Room ${id}` });
  const box = await createBox(app.api, {
    name: `Part box ${id}`,
    rows: 2,
    cols: 2,
    parentId: room.id,
  });
  await createItem(app.api, {
    name: "Bottle cap",
    spec: "M3 x 5",
    placement: { locationId: cell(box, "A1").id, quantity: 12 },
  });
  await setLargeLabels(page, true);
  try {
    await app.visit(`/places/${box.box.code}?cell=A1`);
    await page
      .getByRole("button", { name: /^Print label for Bottle cap/ })
      .click();
    const sheet = page.getByRole("dialog", { name: "Part label" });
    const large = sheet.getByRole("button", {
      name: "Print 50 × 40 mm",
      exact: true,
    });
    await expect(large).toBeVisible();
    const before = (await fakePrinter.snapshot()).labels.length;
    await large.click();
    const refusal = sheet
      .getByRole("status")
      .filter({ hasText: "Nothing was sent." });
    await expect(refusal).toContainText("has the 35 × 15 mm roll in.");
    await refusal
      .getByRole("button", { name: "The 50 × 40 mm roll is in" })
      .click();
    await expect(
      sheet.getByText("Workshop Zebra has the 50 × 40 mm roll in.", {
        exact: true,
      }),
    ).toBeVisible();
    await expect(large).toHaveClass(/bg-accent/);
    await expect(
      sheet.getByRole("button", { name: "Print 35 × 15 mm", exact: true }),
    ).not.toHaveClass(/bg-accent/);
    // Focus goes to the button that now fits, and nothing was printed.
    await expect(large).toBeFocused();
    expect((await fakePrinter.snapshot()).labels.length).toBe(before);
  } finally {
    await setLargeLabels(page, false);
    await setAfterPrint(page, "close");
  }
});

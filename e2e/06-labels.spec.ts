import {
  cell,
  createBox,
  createItem,
  ensurePrinter,
  tag,
} from "./support/data";
import { e2eEnv } from "./support/env";
import { fakePrinter } from "./support/printer-control";
import { copiesSent, newestJobs } from "./support/put-away";
import { expect, test } from "./support/test";

/**
 * Flow 6: printing an item's label. The job recalls a stored format and
 * carries only the text; a quantity appears only for a bagged part; a label
 * that cannot be sent waits in the tray until it is retried.
 */
test("labels: stored format, quantity only in a bag, the waiting tray", async ({
  app,
  page,
}) => {
  const id = tag();
  // A short name: a long one is shortened to fit the label.
  const name = "Heat-set insert";
  await app.signIn("/inventory");
  await ensurePrinter(app.api, Number(e2eEnv("E2E_PRINTER_PORT")));
  await fakePrinter.setMode("online");
  const box = await createBox(app.api, {
    name: `Label box ${id}`,
    rows: 4,
    cols: 6,
  });
  const item = await createItem(app.api, {
    name,
    spec: "M3 x 5 x 4",
    placement: { locationId: cell(box, "B2").id, quantity: 132 },
  });
  const upperName = name.toUpperCase();
  const payload = `HTTPS://BINDEX.EXAMPLE.COM/I/${item.code}`;

  try {
    await app.visit(`/i/${item.code}`);
    const printButton = page
      .getByRole("region", { name: "Label" })
      .or(page.locator("main"))
      .getByRole("button", { name: "Print label" })
      .first();

    // Loose in a compartment: the label has no quantity.
    await fakePrinter.clearJobs();
    await printButton.click();
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: /Label sent to Workshop Zebra/ }),
    ).toBeVisible();
    await expect
      .poll(async () => (await fakePrinter.snapshot()).labels.length)
      .toBe(1);
    let [label] = (await fakePrinter.snapshot()).labels as string[];
    expect(label).toMatch(/\^XFE:BXP1[ABC]\.ZPL/); // recalls a stored format
    expect(label).toContain(payload);
    expect(label).toContain("M3x5x4"); // the spec, printed with a plain x
    expect(label).toContain(upperName);
    expect(label).not.toContain("PCS");
    // A print job is only the text: no layout of its own.
    expect(label).not.toContain("^GB");

    // In a bag: the label states the quantity.
    await page
      .getByRole("switch", { name: "In a bag: print quantity on label" })
      .click();
    await page.getByRole("textbox", { name: "Pieces in the bag" }).fill("20");
    // The quantity is saved a moment after typing; the label reads it from there.
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: "Saved. The label shows 20 pcs." }),
    ).toBeVisible();
    await fakePrinter.clearJobs();
    await printButton.click();
    await expect
      .poll(async () => (await fakePrinter.snapshot()).labels.length)
      .toBe(1);
    [label] = (await fakePrinter.snapshot()).labels as string[];
    expect(label).toMatch(/\^XFE:BXP1[ABC]\.ZPL/);
    expect(label).toContain(payload);
    expect(label).toContain("20 PCS");

    // The printer is off: the label waits in the tray and nothing reaches it.
    await fakePrinter.clearJobs();
    await fakePrinter.setMode("refuse");
    await printButton.click();
    const refused = page
      .getByRole("alert")
      .filter({ hasText: "Label not sent." });
    await expect(refused).toContainText("refused the connection");
    await expect(refused).toContainText("The unsent labels are waiting");
    await refused.getByRole("link", { name: "Open waiting labels" }).click();
    await expect(page).toHaveURL(/\/labels$/);
    await expect(
      page.getByRole("heading", { name: /^Waiting \(1\)/ }),
    ).toBeVisible();
    expect((await fakePrinter.snapshot()).labels).toHaveLength(0);

    // The printer is back: Retry sends exactly one more label.
    await fakePrinter.setMode("online");
    await page.getByRole("button", { name: /^Retry/ }).click();
    await expect
      .poll(async () => (await fakePrinter.snapshot()).labels.length)
      .toBe(1);
    await expect(
      page.getByRole("heading", { name: /^Waiting \(0\)/ }),
    ).toBeVisible();
    // Give a stray second send time to show up.
    await page.waitForTimeout(1500);
    expect((await fakePrinter.snapshot()).labels).toHaveLength(1);
    [label] = (await fakePrinter.snapshot()).labels as string[];
    expect(label).toContain(payload);
    expect(label).toContain("20 PCS");
  } finally {
    await fakePrinter.setMode("online");
  }
});

/**
 * The bag quantity is saved 700 ms after the last keystroke and the print job
 * reads the saved value, but Print label is enabled as soon as a number is
 * typed. Printing straight away flushes the pending save first, so the label
 * states the quantity.
 */
test("labels: printing straight after typing the bag quantity states it", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/inventory");
  await ensurePrinter(app.api, Number(e2eEnv("E2E_PRINTER_PORT")));
  await fakePrinter.setMode("online");
  const box = await createBox(app.api, {
    name: `Race box ${id}`,
    rows: 2,
    cols: 2,
  });
  const item = await createItem(app.api, {
    name: "Heat-set insert",
    spec: "M3 x 5 x 4",
    placement: { locationId: cell(box, "A1").id, quantity: 50 },
  });
  await app.visit(`/i/${item.code}`);
  await page
    .getByRole("switch", { name: "In a bag: print quantity on label" })
    .click();
  await page.getByRole("textbox", { name: "Pieces in the bag" }).fill("20");
  await fakePrinter.clearJobs();
  await page.getByRole("button", { name: "Print label" }).first().click();
  await expect
    .poll(async () => (await fakePrinter.snapshot()).labels.length)
    .toBe(1);
  expect((await fakePrinter.snapshot()).labels[0]).toContain("20 PCS");
});

test("labels: two copies from the Label card are one job of 2 copies, and the bar says 2 labels sent", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/inventory");
  await ensurePrinter(app.api, Number(e2eEnv("E2E_PRINTER_PORT")));
  await fakePrinter.setMode("online");
  const box = await createBox(app.api, {
    name: `Copies box ${id}`,
    rows: 2,
    cols: 2,
  });
  const item = await createItem(app.api, {
    name: `Washer ${id}`,
    placement: { locationId: cell(box, "A1").id, quantity: 10 },
  });
  try {
    await app.visit(`/i/${item.code}`);
    const printButton = page
      .getByRole("region", { name: "Label" })
      .or(page.locator("main"))
      .getByRole("button", { name: "Print label" })
      .first();
    await page.getByRole("button", { name: "More copies" }).first().click();
    await fakePrinter.clearJobs();
    const before = (await newestJobs(app, 1))[0]?.id ?? 0;
    await printButton.click();
    // One job of 2 copies: the sentence counts labels, not jobs.
    await expect(
      page.getByRole("status").filter({
        hasText: /^2 labels sent to Workshop Zebra \(127\.0\.0\.1:\d+\)\./,
      }),
    ).toBeVisible();
    await expect.poll(copiesSent).toBe(2);
    const jobs = (await newestJobs(app, 5)).filter(
      (job) => job.id > before && job.itemId === item.id,
    );
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ status: "sent", copies: 2 });
  } finally {
    await fakePrinter.setMode("online");
  }
});

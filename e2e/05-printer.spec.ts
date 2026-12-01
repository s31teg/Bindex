import { e2eEnv } from "./support/env";
import { fakePrinter } from "./support/printer-control";
import { expect, test } from "./support/test";

const FORMATS = ["BXP1A", "BXP1B", "BXP1C", "BXL1A", "BXL1B", "BXL1C", "BXT1A"];

/**
 * Flow 5: the printer control panel. The printer is the fake Zebra; the
 * assertions are on what it received.
 */
test("printer settings: add, test, install formats, print the test label", async ({
  app,
  page,
}) => {
  const port = e2eEnv("E2E_PRINTER_PORT");
  await app.signIn("/settings/printer");
  await expect(
    page.getByRole("heading", { name: "Add a printer" }),
  ).toBeVisible();

  // Add the printer by address and port.
  await page.getByLabel("Name").fill("Workshop Zebra");
  await page.getByLabel("Address").fill("127.0.0.1");
  await page.getByLabel("Port").fill(port);
  await page.getByRole("button", { name: "Add printer" }).click();
  await expect(page.getByRole("heading", { name: "Connection" })).toBeVisible();
  await expect(page.getByLabel("Address")).toHaveValue("127.0.0.1");
  await expect(page.getByLabel("Port")).toHaveValue(port);
  await expect(
    page.getByRole("status").filter({ hasText: "Workshop Zebra" }).first(),
  ).toContainText("Ready");

  // Test the connection: the printer answers with its model and resolution.
  await app.hydrated();
  await page.getByRole("button", { name: "Test connection" }).click();
  const result = page
    .getByRole("status")
    .filter({ hasText: `Connected to 127.0.0.1:${port}.` });
  await expect(result).toContainText("ZD420-203dpi");
  await expect(result).toContainText("203 dpi (8 dots/mm)");

  // Nothing is stored on the printer yet: every format is missing.
  const formats = page.getByRole("list").filter({ hasText: "BXP1A" });
  for (const name of FORMATS) {
    await expect(
      formats.getByRole("listitem").filter({ hasText: name }),
    ).toContainText("Missing");
  }
  expect(Object.keys((await fakePrinter.snapshot()).files)).toEqual([]);

  // Install the stored formats.
  await page.getByRole("button", { name: "Install or verify" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Installed 7 formats" }),
  ).toContainText("All 7 are now on the printer");
  for (const name of FORMATS) {
    await expect(
      formats.getByRole("listitem").filter({ hasText: name }),
    ).toContainText("Installed");
  }
  // What the printer received: one ^DF file per format, with fields to fill.
  const stored = (await fakePrinter.snapshot()).files;
  expect(Object.keys(stored)).toEqual(
    FORMATS.map((name) => `E:${name}.ZPL`).sort(),
  );
  expect(stored["E:BXP1A.ZPL"]).toContain("^DFE:BXP1A.ZPL");
  expect(stored["E:BXP1A.ZPL"]).toContain("^FN1");
  expect(stored["E:BXP1A.ZPL"]).toContain("^BQ");

  // Print the test label: one label arrives, 280 x 120 dots (35 x 15 mm at 8 dots/mm).
  await fakePrinter.clearJobs();
  await page.getByRole("button", { name: "Print test label" }).click();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: `Test label sent to 127.0.0.1:${port}.` })
      .first(),
  ).toBeVisible();
  await expect
    .poll(async () => (await fakePrinter.snapshot()).labels.length)
    .toBe(1);
  const [label] = (await fakePrinter.snapshot()).labels;
  expect(label).toContain("^PW280");
  expect(label).toContain("^LL120");
  expect(label).toContain("^BQ");
  expect(label).toContain("HTTPS://BINDEX.EXAMPLE.COM/I/");
  expect(label).toContain("WORKSHOP ZEBRA");

  // With the second size off the Media card says that only 35 × 15 mm labels are printed, and links to the switch.
  await expect(
    page.getByText(
      "Bindex prints only 35 × 15 mm labels. The switch for 50 × 40 mm labels is in Label settings, under Label sizes.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Turn on 50 × 40 mm labels" }),
  ).toHaveAttribute("href", "/settings/labels");
  await expect(page.getByText("Roll in this printer")).toHaveCount(0);
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: `Test label sent to 127.0.0.1:${port}.` })
      .first(),
  ).toBeVisible();
});

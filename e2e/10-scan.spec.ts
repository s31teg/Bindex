import { cell, createBox, createItem, tag } from "./support/data";
import { expectGreenNote, expectNotGreen } from "./support/put-away";
import { expect, test } from "./support/test";

/**
 * Flow 10: scanning without a camera. The screen says so and the code is
 * typed. The machine that runs the suite may have a camera (a laptop does),
 * and the browser then answers differently, so the test tells the page there
 * is none instead of relying on the hardware.
 */
test("scan without a camera: type the code, get the quick amounts", async ({
  app,
  page,
}) => {
  const id = tag();
  await page.addInitScript(() => {
    const devices = navigator.mediaDevices;
    if (!devices) return;
    devices.getUserMedia = () =>
      Promise.reject(
        new DOMException("Requested device not found", "NotFoundError"),
      );
  });
  await app.signIn("/inventory");
  const box = await createBox(app.api, {
    name: `Scan box ${id}`,
    rows: 2,
    cols: 2,
  });
  const item = await createItem(app.api, {
    name: `Socket cap screw ${id}`,
    spec: "M3 x 23",
    placement: { locationId: cell(box, "A2").id, quantity: 9 },
  });

  await page.getByRole("link", { name: "Scan" }).click();
  await expect(page).toHaveURL(/\/scan$/);
  await app.check();
  await expect(
    page.getByRole("heading", { name: "Scan", level: 1 }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: "No camera was found on this device." }),
  ).toBeVisible();

  // Typing is forgiving: lower case is fine.
  await app.hydrated();
  const find = page.getByRole("button", { name: "Find" });
  await expect(find).toBeDisabled();
  await page.getByLabel("Or type the code").fill(item.code.toLowerCase());
  await find.click();

  const sheet = page.getByRole("dialog", { name: "Found it" });
  await expect(sheet).toContainText(`Socket cap screw ${id}`);
  await expect(sheet).toContainText("M3×23");
  await expect(sheet).toContainText(/9\s*left in/);
  await expect(sheet).toContainText("A2");
  const amounts = sheet.getByRole("group", { name: "Quick amounts" });
  // The item page's order: smallest take-out first.
  const labels = ["−1", "−5", "−10", "+1"];
  for (const label of labels) {
    await expect(
      amounts.getByRole("button", { name: label, exact: true }),
    ).toBeVisible();
  }
  expect(await amounts.getByRole("button").allInnerTexts()).toEqual(labels);

  // A quick amount works from here.
  await amounts.getByRole("button", { name: "−5", exact: true }).click();
  await expect(sheet).toContainText(/4\s*left in/);
  // What just happened is the green note (the Check icon and the words say it), with its Undo inside. The Undo is on
  // a line of the sheet's content, so it is 44 px, not the 52 px of a footer.
  const said = sheet.locator('[data-scan="status"]');
  await expectGreenNote(said, "Removed 5. 4 left.", { undo: 44 });
  await said.getByRole("button", { name: "Undo" }).click();
  await expect(sheet).toContainText(/9\s*left in/);
  await expectGreenNote(said, "Undone. 9 left.", { undo: false });
  // A double press on Undo undoes once: the second answer does not replace the green note with a refusal.
  await amounts.getByRole("button", { name: "−1", exact: true }).click();
  await expectGreenNote(said, "Removed 1. 8 left.", { undo: 44 });
  let sent = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && request.headers()["next-action"]) {
      sent += 1;
    }
  });
  await said.getByRole("button", { name: "Undo" }).dblclick();
  await expectGreenNote(said, "Undone. 9 left.", { undo: false });
  expect(sent, "the second press sent nothing").toBe(1);
  await expect(said).not.toContainText("already undone");
  // A failure keeps its look: ink, an alert, no Check icon (the connection is cut for one press).
  app.allowConsoleError(/ERR_INTERNET_DISCONNECTED/);
  await page.context().setOffline(true);
  await amounts.getByRole("button", { name: "−1", exact: true }).click();
  await expect(said).toHaveAttribute("role", "alert");
  await expect(said).toContainText("Could not reach Bindex.");
  await expectNotGreen(said);
  await page.context().setOffline(false);
  // And −5 again leaves the stock the next lines expect.
  await amounts.getByRole("button", { name: "−5", exact: true }).click();
  await expect(sheet).toContainText(/4\s*left in/);
  await expectGreenNote(said, "Removed 5. 4 left.", { undo: 44 });
  await expect(sheet.getByRole("link", { name: "Open item" })).toHaveAttribute(
    "href",
    `/i/${item.code}?from=%2Fscan`,
  );

  // The change is real.
  await app.visit(`/i/${item.code}`);
  await expect(page.getByRole("spinbutton", { name: "Count" })).toHaveValue(
    "4",
  );
});

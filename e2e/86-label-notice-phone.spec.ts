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
 * Flow 86: the green "Label sent" notice is seen. On an item page on a phone
 * the print button is in a bar fixed over the bottom of the screen, and the
 * notice sits further down the page: after a press it is scrolled to, and must
 * stop above the action bar and the tab bar, not behind them. And Retry all
 * says that a 50 x 40 mm label was left waiting, in the toast that outlives the
 * waiting list's own note.
 */

for (const width of [390, 320]) {
  for (const two of [false, true]) {
    test(`${width} px, 50 × 40 mm labels ${two ? "on" : "off"}: after the bar's print button the notice is on the screen and not under a bar`, async ({
      app,
      page,
    }) => {
      const id = tag();
      await app.signIn("/inventory");
      await ensurePrinter(app.api, Number(e2eEnv("E2E_PRINTER_PORT")));
      await fakePrinter.setMode("online");
      const box = await createBox(app.api, {
        name: `Notice box ${id}`,
        rows: 2,
        cols: 2,
      });
      const item = await createItem(app.api, {
        name: `Notice insert ${id}`,
        spec: "M3 x 5",
        placement: { locationId: cell(box, "A1").id, quantity: 12 },
      });
      await setLargeLabels(page, two);
      try {
        await page.setViewportSize({ width, height: 700 });
        await app.visit(`/i/${item.code}`);
        const bar = page.locator("[data-action-bar]").first();
        await expect(bar).toBeVisible();
        await bar
          .getByRole("button", {
            name: two ? "Print 35 × 15 mm" : "Print label",
            exact: true,
          })
          .click();
        const notice = page
          .getByRole("status")
          .filter({ hasText: /label sent to/i });
        await expect(notice).toBeVisible();
        // Scrolling is not an instant: wait until the notice is where it will stay.
        await expect
          .poll(async () =>
            notice.evaluate((el) => {
              const box = el.getBoundingClientRect();
              const at = document.elementFromPoint(
                box.left + box.width / 2,
                box.top + box.height / 2,
              );
              // The tops of what is fixed over the lower half of the screen.
              const barTop = Math.min(
                innerHeight,
                ...[...document.querySelectorAll("[data-action-bar], nav")]
                  .filter(
                    (node) =>
                      getComputedStyle(node).position === "fixed" &&
                      node.getBoundingClientRect().top > innerHeight / 2,
                  )
                  .map((node) => node.getBoundingClientRect().top),
              );
              return {
                inside: box.top >= 0 && box.bottom <= innerHeight,
                notCovered: at !== null && el.contains(at),
                aboveBars: box.bottom <= barTop,
              };
            }),
          )
          .toEqual({ inside: true, notCovered: true, aboveBars: true });
      } finally {
        await setLargeLabels(page, false);
      }
    });
  }
}

test("Retry all says that a 50 × 40 mm label was left waiting, when the setting is off", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/inventory");
  await ensurePrinter(app.api, Number(e2eEnv("E2E_PRINTER_PORT")));
  await fakePrinter.setMode("online");
  // Nothing from another spec waits: Retry all sends everything that does.
  const waiting = await app.api.get<{ items: { id: number }[] }>(
    "/api/v1/print-jobs?status=failed,pending",
  );
  for (const job of waiting.items) {
    await app.api.post(`/api/v1/print-jobs/${job.id}/cancel`);
  }
  await setAfterPrint(page, "stay");
  const room = await createPlace(app.api, { kind: "room", name: `Room ${id}` });
  const box = await createBox(app.api, {
    name: `Retry box ${id}`,
    rows: 2,
    cols: 2,
    parentId: room.id,
  });
  await setLargeLabels(page, true);
  try {
    await app.visit(`/places/${box.box.code}`);
    await page.getByRole("button", { name: "Print box label" }).click();
    const sheet = page.getByRole("dialog", { name: "Box label" });
    await expect(sheet).toBeVisible();
    // The printer is off: a 35 × 15 mm label waits, then a 50 × 40 mm one.
    await fakePrinter.setMode("refuse");
    await sheet
      .getByRole("button", { name: "Print 35 × 15 mm", exact: true })
      .click();
    await expect(
      sheet.getByRole("alert").filter({ hasText: "Label not sent." }),
    ).toBeVisible();
    await sheet
      .getByRole("button", { name: "Print 50 × 40 mm", exact: true })
      .click();
    await sheet
      .getByRole("status")
      .filter({ hasText: "Nothing was sent." })
      .getByRole("button", { name: "The 50 × 40 mm roll is in" })
      .click();
    await expect(
      sheet.getByText("Workshop Zebra has the 50 × 40 mm roll in.", {
        exact: true,
      }),
    ).toBeVisible();
    await sheet
      .getByRole("button", { name: "Print 50 × 40 mm", exact: true })
      .click();
    await expect(
      sheet.getByRole("alert").filter({ hasText: "Label not sent." }),
    ).toBeVisible();
    // Turning the setting off clears the rolls; the 50 × 40 mm label stays waiting.
    await setLargeLabels(page, false);
    await fakePrinter.setMode("online");
    await fakePrinter.clearJobs();

    await app.visit("/labels");
    await expect(
      page.getByRole("heading", { name: /^Waiting \(2\)/ }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Retry all 2" }).click();
    await expect(
      page
        .getByText(
          /1 label of 50 × 40 mm is still waiting: 50 × 40 mm labels are turned off\./,
        )
        .first(),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /^Waiting \(1\)/ }),
    ).toBeVisible();
    // Only the small label went to the printer.
    expect((await fakePrinter.snapshot()).labels).toHaveLength(1);
  } finally {
    await fakePrinter.setMode("online");
    await setLargeLabels(page, false);
    await setAfterPrint(page, "close");
    const left = await app.api.get<{ items: { id: number }[] }>(
      "/api/v1/print-jobs?status=failed,pending",
    );
    for (const job of left.items) {
      await app.api.post(`/api/v1/print-jobs/${job.id}/cancel`);
    }
  }
});

import { cell, createBox, createItem, createPlace, tag } from "./support/data";
import { expect, test } from "./support/test";

/** Flow 8: a stock check on a box: count differently, review, confirm. */
test("stock check: count a compartment, review, confirm", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/inventory");
  const box = await createBox(app.api, {
    name: `Check box ${id}`,
    rows: 3,
    cols: 3,
  });
  const item = await createItem(app.api, {
    name: `Ball bearing ${id}`,
    spec: "608-2RS",
    placement: { locationId: cell(box, "B2").id, quantity: 6 },
  });

  // Start on the box's own page.
  await app.visit(`/places/${box.box.code}`);
  await page.getByRole("link", { name: "Start stock check" }).click();
  await expect(
    page.getByRole("heading", { name: "Stock check", level: 1 }),
  ).toBeVisible();
  await expect(page.getByText(`Check box ${id}`).first()).toBeVisible();
  await expect(page.getByText("0 of 1 counted")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: `Ball bearing ${id}`, level: 2 }),
  ).toBeVisible();
  await app.hydrated();

  // Count 4 where 6 were expected.
  const counted = page.getByRole("spinbutton", {
    name: `Counted Ball bearing ${id}`,
  });
  await expect(counted).toHaveValue("6");
  await counted.fill("4");
  await expect(page.getByText("2 fewer than expected")).toBeVisible();
  await page.getByRole("button", { name: "Save count" }).click();

  // Review: the one difference, in words and numbers.
  await expect(
    page.getByRole("heading", { name: "Review", level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByText("1 of 1 lines counted. 1 differs from what was expected."),
  ).toBeVisible();
  const differences = page.getByRole("region", { name: "Differences" });
  await expect(
    differences.getByRole("link", { name: new RegExp(`Ball bearing ${id}`) }),
  ).toContainText("2 fewer than expected");
  await expect(differences).toContainText("6 → 4");

  // Confirm: the stock now says what was counted.
  await page.getByRole("button", { name: "Finish and update stock" }).click();
  const confirm = page.getByRole("dialog", {
    name: "Finish and update stock?",
  });
  await expect(confirm).toContainText("1 line will change.");
  await confirm
    .getByRole("button", { name: "Finish and update stock" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Stock updated" }),
  ).toBeVisible();
  await expect(page.getByText("1 line changed: −2 in total.")).toBeVisible();
  await expect(
    page.getByRole("region", { name: "What changed" }),
  ).toContainText("6 → 4");

  await app.visit(`/i/${item.code}`);
  await expect(page.getByRole("spinbutton", { name: "Count" })).toHaveValue(
    "4",
  );

  // The history shows a count.
  await app.visit(`/i/${item.code}/movements`);
  const counts = page
    .getByRole("list", { name: "Movements" })
    .getByRole("listitem")
    .filter({ hasText: "Counted" });
  await expect(counts).toHaveCount(1);
  await expect(counts).toContainText("4");
});

/**
 * A take-out while a check is open: the card says what the stock is now, "Matches"
 * means that number, the result lists the real change, and on a phone the action bar
 * never sits over anything at the end of the page.
 */
test("stock check: stock that moves during the check is shown as it is", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/inventory");
  const box = await createBox(app.api, {
    name: `Moving box ${id}`,
    rows: 2,
    cols: 2,
  });
  const washer = await createItem(app.api, {
    name: `Washer ${id}`,
    spec: "M3",
    placement: { locationId: cell(box, "A1").id, quantity: 150 },
  });
  const nut = await createItem(app.api, {
    name: `Nut ${id}`,
    spec: "M3",
    placement: { locationId: cell(box, "B1").id, quantity: 20 },
  });

  await app.visit(`/places/${box.box.code}`);
  await page.getByRole("link", { name: "Start stock check" }).click();
  await expect(page).toHaveURL(/\/check\/[0-9a-f-]{36}/);
  const checkUrl = page.url();

  // Five washers are taken out while the check is open.
  await app.api.post("/api/v1/stock/adjust", {
    itemId: washer.id,
    locationId: cell(box, "A1").id,
    delta: -5,
    reason: "consume",
  });

  // The in-progress card on /check says everything, in full, at 320 px.
  await page.setViewportSize({ width: 320, height: 700 });
  await app.visit("/check");
  const card = page.getByRole("link", { name: new RegExp(`Moving box ${id}`) });
  await expect(card).toContainText("Resume");
  const clipped = await card.evaluate(
    (el) =>
      [...el.querySelectorAll<HTMLElement>("span")].filter(
        (span) =>
          span.scrollWidth > span.clientWidth + 1 &&
          getComputedStyle(span).display !== "inline",
      ).length,
  );
  expect(clipped).toBe(0);

  // The session: the card says "now 145", and nothing is left under the action bar.
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 700 });
    await app.visit(checkUrl);
    await expect(page.getByText("now 145")).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const bar = page.getByRole("group", { name: "Count actions" });
    const barTop = (await bar.boundingBox())?.y ?? 0;
    const last = page.getByRole("button", { name: "Abandon check" });
    const lastBottom = await last.evaluate(
      (el) => el.getBoundingClientRect().bottom,
    );
    expect(lastBottom, `at ${width}px`).toBeLessThanOrEqual(barTop);
  }
  await page.setViewportSize({ width: 390, height: 844 });

  // Count the washers (140), then say the nuts match.
  await app.visit(checkUrl);
  const counted = page.getByRole("spinbutton", {
    name: `Counted Washer ${id}`,
  });
  await expect(counted).toHaveValue("145");
  await counted.fill("140");
  await page.getByRole("button", { name: "Save count" }).click();
  await page.getByRole("button", { name: "Matches" }).click();
  await expect(
    page.getByRole("heading", { name: "Review", level: 1 }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Finish and update stock" })
    .first()
    .click();
  await page
    .getByRole("dialog", { name: "Finish and update stock?" })
    .getByRole("button", { name: "Finish and update stock" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Stock updated" }),
  ).toBeVisible();
  // The list holds the line the commit wrote, with the real change and the stock it found.
  const changed = page.getByRole("region", { name: "What changed" });
  await expect(changed).toContainText("145 → 140");
  await expect(changed).toContainText("Removed 5");
  await expect(changed).not.toContainText("150 → 140");
  void nut;
});

/**
 * The review says what Finish will do, to the unit. Counted 125 while the stock
 * was 129, then 2 taken out: the review reads 127 -> 123 (not "the count replaces
 * it"), and Finish leaves the item at 123.
 */
test("stock check: the review predicts what Finish writes when stock moved after the count", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/inventory");
  const box = await createBox(app.api, {
    name: `Review box ${id}`,
    rows: 2,
    cols: 2,
  });
  const place = cell(box, "A1");
  const item = await createItem(app.api, {
    name: `Spacer ${id}`,
    spec: "M3",
    placement: { locationId: place.id, quantity: 129 },
  });

  await app.visit(`/places/${box.box.code}`);
  await page.getByRole("link", { name: "Start stock check" }).click();
  await expect(page).toHaveURL(/\/check\/[0-9a-f-]{36}/);
  await app.hydrated();
  const counted = page.getByRole("spinbutton", {
    name: `Counted Spacer ${id}`,
  });
  await expect(counted).toHaveValue("129");
  await counted.fill("125");
  await page.getByRole("button", { name: "Save count" }).click();
  await expect(
    page.getByRole("heading", { name: "Review", level: 1 }),
  ).toBeVisible();
  const reviewUrl = page.url();

  // Two are taken out afterwards (on the item's page the same way: a consume movement).
  await app.api.post("/api/v1/stock/adjust", {
    itemId: item.id,
    locationId: place.id,
    delta: -2,
    reason: "consume",
  });

  await app.visit(reviewUrl);
  const differences = page.getByRole("region", { name: "Differences" });
  await expect(differences).toContainText("4 fewer than expected");
  await expect(differences).toContainText("127 → 123");
  await expect(differences).toContainText("2 taken out since you counted 125");
  await expect(page.getByText("the count replaces it")).toHaveCount(0);

  await page.getByRole("button", { name: "Finish and update stock" }).click();
  const confirm = page.getByRole("dialog", {
    name: "Finish and update stock?",
  });
  await expect(confirm).toContainText("1 line will change.");
  await confirm
    .getByRole("button", { name: "Finish and update stock" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Stock updated" }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", { name: "What changed" }),
  ).toContainText("127 → 123");

  await app.visit(`/i/${item.code}`);
  await expect(page.getByRole("spinbutton", { name: "Count" })).toHaveValue(
    "123",
  );
});

/** Starting a check inside a place that already has one says so, and names both places. */
test("stock check: starting inside a place with an open check says why it cannot", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/inventory");
  const shelf = await createPlace(app.api, {
    kind: "shelf",
    name: `Shelf ${id}`,
  });
  const box = await createBox(app.api, {
    name: `Inner box ${id}`,
    rows: 2,
    cols: 2,
    parentId: shelf.id,
  });
  await createItem(app.api, {
    name: `Clip ${id}`,
    placement: { locationId: cell(box, "A1").id, quantity: 3 },
  });

  // Starting the shelf's own check opens it; asking again resumes it silently.
  await app.visit(`/check/start?place=${shelf.id}`);
  await expect(page).toHaveURL(/\/check\/[0-9a-f-]{36}$/);
  const shelfCheck = page.url();
  await app.visit(`/check/start?place=${shelf.id}`);
  await expect(page).toHaveURL(shelfCheck);

  // The box inside it cannot start its own.
  await app.visit(`/check/start?place=${box.box.id}`);
  await expect(
    page.getByRole("heading", { name: "Another check is open here" }),
  ).toBeVisible();
  await expect(
    page.getByText(
      `Inner box ${id} is inside Shelf ${id}, which already has an open stock check.`,
    ),
  ).toBeVisible();
  await page
    .getByRole("link", { name: `Open the check of Shelf ${id}` })
    .click();
  await expect(page).toHaveURL(shelfCheck);
});

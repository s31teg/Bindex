import { createBox, createPlace, tag } from "./support/data";
import { expect, test } from "./support/test";

/**
 * Flow 62 (Back and links), the archived place on the server: a stock check is
 * not started for a place that is archived or inside an archived place (the
 * page, and REST alike), and the grid and bins pages answer for a place that
 * exists but has no such grid, instead of "No place with that code".
 */

test("opening /check/start for an archived place says so and starts nothing; the place beside it still starts", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/inventory");
  const shelf = await createPlace(app.api, {
    kind: "shelf",
    name: `Old shelf ${id}`,
  });
  const spare = await createPlace(app.api, {
    kind: "box",
    name: `Spare box ${id}`,
    parentId: shelf.id,
  });
  const live = await createPlace(app.api, {
    kind: "shelf",
    name: `Live shelf ${id}`,
  });
  await app.api.post(`/api/v1/locations/${spare.id}/archive`);

  // The archived box itself.
  await app.visit(`/check/start?place=${spare.id}`);
  await expect(
    page.getByRole("heading", { name: "Could not start the check" }),
  ).toBeVisible();
  await expect(
    page.getByText(
      `Spare box ${id} is archived, so its stock cannot be checked. Unarchive it first.`,
    ),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/check\/start\?place=/);
  // The way to the place, where Edit offers Unarchive, and the way back.
  await expect(
    page.getByRole("link", { name: `Open Spare box ${id}`, exact: true }),
  ).toHaveAttribute("href", `/places/${spare.code}`);
  await expect(
    page.getByRole("link", { name: "Back to stock checks" }).first(),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /^Start/ })).toHaveCount(0);

  // A place inside an archived place: the archived one is named.
  await app.api.post(`/api/v1/locations/${shelf.id}/archive`);
  const inner = await createPlace(app.api, {
    kind: "box",
    name: `Inner box ${id}`,
    parentId: live.id,
  });
  await app.visit(`/check/start?place=${spare.id}`);
  await expect(
    page.getByText(
      `Spare box ${id} is archived, so its stock cannot be checked. Unarchive it first.`,
    ),
  ).toBeVisible();

  // Nothing was started by any of it, and a place that is not archived starts.
  // Only this test's own places are counted: other specs leave checks behind.
  const ours = async () =>
    (
      await app.api.get<{ items: { scopePath: string }[] }>(
        "/api/v1/stock-checks?limit=100",
      )
    ).items.filter((check) => check.scopePath.includes(id));
  expect(await ours()).toHaveLength(0);
  await app.visit(`/check/start?place=${inner.id}`);
  await expect(page).toHaveURL(/\/check\/[0-9a-f-]{36}$/);
  expect(await ours()).toHaveLength(1);
});

test("a place inside an archived place names the archived one, and the REST API answers 409 with the reason", async ({
  app,
  page,
  baseURL,
}) => {
  const id = tag();
  await app.signIn("/inventory");
  const shelf = await createPlace(app.api, {
    kind: "shelf",
    name: `Old shelf ${id}`,
  });
  const inside = await createPlace(app.api, {
    kind: "box",
    name: `Inside box ${id}`,
    parentId: shelf.id,
  });
  await app.api.post(`/api/v1/locations/${inside.id}/archive`);
  await app.api.post(`/api/v1/locations/${shelf.id}/archive`);

  await app.visit(`/check/start?place=${inside.id}`);
  await expect(
    page.getByText(
      `Inside box ${id} is archived, so its stock cannot be checked. Unarchive it first.`,
    ),
  ).toBeVisible();

  const answer = await page.request.post("/api/v1/stock-checks", {
    data: { scopeLocationId: inside.id },
    headers: { origin: baseURL as string },
  });
  expect(answer.status()).toBe(409);
  const body = await answer.json();
  expect(body.error.message).toBe(
    `Inside box ${id} is archived, so its stock cannot be checked. Unarchive it first.`,
  );
  expect(body.error.details).toMatchObject({
    reason: "archived",
    id: inside.id,
  });
});

test("the grid page of a place without a grid says what it lacks, and the bins page too; a missing place still says so", async ({
  app,
  page,
}) => {
  const id = tag();
  await app.signIn("/inventory");
  const plain = await createPlace(app.api, {
    kind: "box",
    name: `Plain box ${id}`,
  });
  const shelf = await createPlace(app.api, {
    kind: "shelf",
    name: `Bare shelf ${id}`,
  });
  const grid = await createBox(app.api, {
    name: `Grid box ${id}`,
    rows: 1,
    cols: 2,
  });

  await app.visit(`/places/${plain.code}/grid`);
  await expect(
    page.getByRole("heading", { name: "Merge or split", level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", {
      name: `Plain box ${id} has no compartments to merge or split`,
    }),
  ).toBeVisible();
  await expect(
    page.getByText("Merge and split are for an organiser box with a grid."),
  ).toBeVisible();
  await expect(page.getByText("No place with that code")).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: `Open Plain box ${id}`, exact: true }),
  ).toHaveAttribute("href", `/places/${plain.code}`);

  // A shelf has no compartments either.
  await app.visit(`/places/${shelf.code}/grid`);
  await expect(
    page.getByRole("heading", {
      name: `Bare shelf ${id} has no compartments to merge or split`,
    }),
  ).toBeVisible();

  await app.visit(`/places/${plain.code}/bins`);
  await expect(
    page.getByRole("heading", { name: "Arrange bins", level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", {
      name: `Plain box ${id} has no bins to arrange`,
    }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Arrange bins is for a drawer, shelf or other place with a Gridfinity grid. Add one on its page.",
    ),
  ).toBeVisible();
  await expect(page.getByText("No place with that code")).toHaveCount(0);

  // An organiser box with a grid has no bins page.
  await app.visit(`/places/${grid.box.code}/bins`);
  await expect(
    page.getByRole("heading", {
      name: `Grid box ${id} has no bins to arrange`,
    }),
  ).toBeVisible();
  // ... and its grid page is still the tool.
  await app.visit(`/places/${grid.box.code}/grid`);
  await expect(
    page.getByRole("heading", { name: "Merge or split", level: 1 }),
  ).toBeVisible();
  await expect(page.getByText("has no compartments")).toHaveCount(0);

  // A place that does not exist keeps the not-found screen, on both pages.
  for (const tool of ["grid", "bins"]) {
    await app.visit(`/places/ZZZZZZ/${tool}`);
    await expect(
      page.getByRole("heading", { name: "No place with that code" }),
    ).toBeVisible();
  }
});

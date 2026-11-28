import { expect, test } from "./support/test";

/**
 * Flow 33: browser Back after Discard.
 *
 * The router keeps the draft page while /add is open on top of it, so Back
 * could show the discarded draft again with its confirm dialog stuck on
 * "Discarding…". The page puts that state to rest when it is hidden, and a
 * discarded draft that is shown again sends the owner to /add.
 */

test("Back after Discard leaves the discarded draft: the owner is on /add, and nothing says Discarding", async ({
  app,
  page,
}) => {
  await app.signIn("/add");
  const draft = await app.api.post<{ id: string }>("/api/v1/intakes", {});
  await app.visit(`/add/${draft.id}`);
  await app.hydrated();

  const discardButton = page.getByRole("button", { name: "Discard draft" });
  await discardButton.scrollIntoViewIfNeeded();
  await discardButton.click();
  const dialog = page.getByRole("dialog", { name: "Discard this draft?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Discard" }).click();
  await expect(page).toHaveURL(/\/add$/);
  await expect(
    page.getByRole("button", { name: "Take photo", exact: true }),
  ).toBeVisible();

  await page.goBack();
  // Wherever the browser showed the draft from, the owner ends up on /add.
  await expect(page).toHaveURL(/\/add$/);
  await expect(
    page.getByRole("button", { name: "Take photo", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("dialog", { name: "Discard this draft?" }),
  ).toHaveCount(0);
  await expect(page.getByText("Discarding…")).toHaveCount(0);
});

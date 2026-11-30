import { createItem, createPlace, tag } from "./support/data";
import { expect, test } from "./support/test";

/**
 * Flow 76 on a desktop (1440 x 900): the place tree in the left column says how
 * many bins a drawer has and has no row for a bin, and the drawer's page opens
 * from it with its own map.
 */
test("desktop: the left column says '3 bins' for the drawer and lists no bin", async ({
  app,
  page,
}) => {
  await app.signIn("/places");
  const id = tag();
  const room = await createPlace(app.api, { kind: "room", name: `Shop ${id}` });
  const drawer = await createPlace(app.api, {
    kind: "drawer",
    name: `Drawer ${id}`,
    parentId: room.id,
  });
  await app.api.post(`/api/v1/locations/${drawer.id}/grid`, {
    across: 9,
    deep: 6,
  });
  const made = await app.api.post<{ bins: { id: string; name: string }[] }>(
    `/api/v1/locations/${drawer.id}/bins`,
    {
      changes: [
        { op: "add", rect: { col: 0, row: 0, across: 1, deep: 5 } },
        { op: "add", rect: { col: 1, row: 0, across: 1, deep: 5 } },
        { op: "add", rect: { col: 2, row: 0, across: 1, deep: 5 } },
      ],
    },
  );
  await createItem(app.api, {
    kind: "tool",
    name: `T10 Torx driver ${id}`,
    placement: { locationId: made.bins[0]?.id as string, quantity: 1 },
  });
  await app.visit(`/places/${drawer.code}`);
  const tree = page.getByLabel("Place tree");
  const row = tree
    .getByRole("link", { name: new RegExp(`Drawer ${drawer.name}`) })
    .last();
  await expect(row).toContainText("3 bins · 1 item");
  await expect(row).toHaveAttribute("aria-current", "true");
  await expect(tree.getByRole("link", { name: /^Bin \d/ })).toHaveCount(0);
  await expect(
    page.getByRole("group", { name: `${drawer.name} bins, back at the top` }),
  ).toBeVisible();
});

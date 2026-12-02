import { createPlace, tag } from "./support/data";
import { expect, test } from "./support/test";
import { addHere } from "./support/ui";

/** Flow 11: a tool in a drawer, listed under the drawer and found with the Tools filter. */
test("tools: add a tool to a drawer, find it with the Tools filter", async ({
  app,
  page,
}) => {
  const id = tag();
  const toolName = `Flush cutters ${id}`;
  await app.signIn("/inventory");
  const room = await createPlace(app.api, {
    kind: "room",
    name: `Tool room ${id}`,
  });
  const cabinet = await createPlace(app.api, {
    kind: "cabinet",
    name: `Tool cabinet ${id}`,
    parentId: room.id,
  });
  const drawer = await createPlace(app.api, {
    kind: "drawer",
    name: `Pliers drawer ${id}`,
    parentId: cabinet.id,
  });

  // From the drawer: Add here, then Tool.
  await app.visit(`/places/${drawer.code}`);
  await expect(
    page.getByRole("heading", { name: drawer.name, level: 1 }),
  ).toBeVisible();
  // A place offers both: a part and a tool.
  const sheet = await addHere(page);
  await expect(
    sheet.getByRole("link", { name: "Part", exact: true }),
  ).toBeVisible();
  await sheet.getByRole("link", { name: "Tool", exact: true }).click();
  await expect(page).toHaveURL(/\/inventory\/new\?kind=tool/);
  await app.hydrated();
  // Back goes to the place the form was opened from, not to Inventory.
  await expect(page.getByRole("link", { name: "Back" })).toHaveAttribute(
    "href",
    `/places/${drawer.code}`,
  );
  await expect(
    page.getByRole("button", { name: "Tool", pressed: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /^Place: .*Pliers drawer/ }),
  ).toBeVisible();
  await page.getByLabel("Name", { exact: true }).fill(toolName);
  await page.getByLabel("Category").fill("Cutting");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(
    page.getByRole("heading", { name: toolName, level: 1 }),
  ).toBeVisible();
  await expect(page.getByText(/^Tool · [0-9A-Z]{6}$/)).toBeVisible();
  await expect(
    page.getByRole("navigation", { name: "Location" }).getByText(drawer.name),
  ).toBeVisible();
  // Saved from a place: Back returns there, and the toast offers another one here.
  await expect(page.getByRole("link", { name: "Back" })).toHaveAttribute(
    "href",
    `/places/${drawer.code}`,
  );
  const saved = page.getByRole("status").filter({ hasText: "saved." });
  await expect(saved).toBeVisible();
  await saved.getByRole("button", { name: "Add another here" }).click();
  await expect(page).toHaveURL(
    new RegExp(`/inventory/new\\?kind=tool&place=${drawer.code}`),
  );

  // The drawer lists it.
  await app.visit(`/places/${drawer.code}`);
  const kept = page.getByRole("region", { name: "Kept here" });
  await expect(
    kept.getByRole("link", { name: new RegExp(`^${toolName}`) }),
  ).toBeVisible();

  // The inventory finds it with the Tools filter, and not with the Parts filter.
  await app.visit("/inventory");
  const search = page.getByRole("searchbox", { name: "Search inventory" });
  // Search as you type: no Enter needed, and the caret stays in the box.
  await search.click();
  await search.pressSequentially(toolName.slice(0, 12), { delay: 40 });
  await expect(page).toHaveURL(/q=Flush\+cutter/);
  await expect(search).toBeFocused();
  await search.fill(toolName);
  await search.press("Enter");
  await expect(page).toHaveURL(/q=/);
  await page.getByRole("link", { name: "Tools" }).click();
  await expect(page).toHaveURL(/filter=tools/);
  const list = page.getByRole("list", { name: "Inventory" });
  await expect(
    list.getByRole("link", { name: new RegExp(`^${toolName}`) }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Parts" }).click();
  await expect(page).toHaveURL(/filter=parts/);
  await expect(
    page.getByRole("link", { name: new RegExp(`^${toolName}`) }),
  ).toHaveCount(0);
});

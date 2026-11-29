import { createItem, tag } from "./support/data";
import { expect, test } from "./support/test";

/**
 * Flow 57, desktop: the Inventory table puts the items of one name in the
 * order of their sizes (design-spec amendment 37), as the phone's list does.
 */

const SPECS = [
  "3×40",
  "3×10",
  "M10×20",
  "3×35",
  "3×50",
  "3×16",
  "M2.5×12",
  "3×20",
  "3×25",
  "BT3×8",
  "3×30",
  "3×8",
  "M2×6",
  "3×6",
  "3×12",
];
const COUNTED = [
  "3×6",
  "3×8",
  "3×10",
  "3×12",
  "3×16",
  "3×20",
  "3×25",
  "3×30",
  "3×35",
  "3×40",
  "3×50",
  "BT3×8",
  "M2×6",
  "M2.5×12",
  "M10×20",
];

test("the Inventory table lists one name's items in size order", async ({
  app,
  page,
}) => {
  await app.signIn("/inventory");
  const id = tag();
  for (const spec of SPECS) {
    await createItem(app.api, { name: "D3 Dowel Pin", tags: [id], spec });
  }
  await app.visit(`/inventory?q=${id}`);
  const table = page.getByRole("table");
  await expect(table.locator("tbody tr")).toHaveCount(SPECS.length);
  const shown = await table.evaluate((el) => {
    const heads = [...el.querySelectorAll("thead th")].map(
      (th) => th.textContent?.trim() ?? "",
    );
    const at = heads.indexOf("Spec");
    return [...el.querySelectorAll("tbody tr")].map(
      (row) => row.querySelectorAll("td")[at]?.textContent?.trim() ?? "",
    );
  });
  expect(shown).toEqual(COUNTED);
  await app.check();
});

import { and, eq } from "drizzle-orm";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PlaceEditPanel } from "@/components/places/place-edit";
import { ToastProvider } from "@/components/ui";
import {
  labelPrintJobs,
  locations,
  looseContents,
  stock,
  stockChecks,
} from "@/server/db/schema";
import { addGrid, arrangeBins } from "@/server/services/bins";
import {
  archiveLocation,
  createBox,
  createLocation,
  deleteLocation,
  getRemovalState,
} from "@/server/services/locations";
import { unassignLocation } from "@/server/services/stock";
import { resetData, setupTestDb } from "../../../../test/helpers/db";
import { makeItem, makeMovement } from "../../../../test/helpers/factories";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
}));
vi.mock("@/app/(app)/places/actions", () => ({
  archivePlace: async () => ({ ok: false }),
  deletePlace: async () => ({ ok: false }),
  loadRemovalState: async () => ({ ok: false }),
  movePlace: async () => ({ ok: false }),
  unarchivePlace: async () => ({ ok: false }),
  updatePlace: async () => ({ ok: false }),
}));

const t = setupTestDb();

beforeEach(async () => {
  await resetData(t.db);
});

/** The text of some markup, tags dropped and spaces made single. */
const textOf = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

type Shown = { title: string; text: string; buttons: string[] };

/** A closed dialog's title, its text and the words of its footer's buttons. */
function shown(dialog: string): Shown {
  const title = /<h2[^>]*>(.*?)<\/h2>/.exec(dialog)?.[1] ?? "";
  const text =
    /<p id="[^"]*" class="type-body text-muted">(.*?)<\/p>/.exec(dialog)?.[1] ??
    "";
  const footer = /data-modal-footer=""[^>]*>([\s\S]*)$/.exec(dialog)?.[1] ?? "";
  const buttons = [
    ...footer.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g),
  ].map((m) => textOf(m[1] ?? ""));
  return { title: textOf(title), text: textOf(text), buttons };
}

/**
 * The "Archive or delete" card of a place, rendered from the service's own
 * data: the card's text and buttons, and the dialogs the buttons can open
 * (the warnings, and the confirmation of a delete that can happen).
 */
async function card(id: string) {
  const removal = await getRemovalState(t.db, id);
  const html = renderToStaticMarkup(
    <ToastProvider>
      <PlaceEditPanel
        place={{
          id,
          name: removal.name,
          notes: null,
          parentId: null,
          archived: removal.archived,
          removal,
          afterDeleteHref: "/places",
        }}
        moveOptions={[]}
      />
    </ToastProvider>,
  );
  const from = html.indexOf("Archive or delete");
  const [cardHtml = "", ...dialogs] = html.slice(from).split("<dialog");
  const all = dialogs.map(shown);
  return {
    removal,
    text: textOf(cardHtml),
    buttons: [...cardHtml.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)].map(
      (m) => textOf(m[1] ?? ""),
    ),
    archiveWarning: all.find((d) => /cannot be archived$/.test(d.title)),
    deleteWarning: all.find((d) => /cannot be deleted$/.test(d.title)),
    confirm: all.find((d) => /^Delete .*\?$/.test(d.title)),
  };
}

const PARAGRAPH =
  "Archive hides it from the list and keeps its history. Delete removes it and every place inside it, and cannot be undone.";

async function cell(boxId: string, name: string) {
  const [row] = await t.db
    .select()
    .from(locations)
    .where(and(eq(locations.parentId, boxId), eq(locations.name, name)));
  if (!row) throw new Error(`no compartment ${name}`);
  return row;
}

async function usedAndEmptied(locationId: string) {
  const item = await makeItem(t.db);
  await makeMovement(t.db, item.id, locationId, 5);
  await makeMovement(t.db, item.id, locationId, -5);
  await t.db.delete(stock).where(eq(stock.locationId, locationId));
  return item;
}

const ARCHIVE_ONLY_HERE = (name: string) =>
  `${name} holds stock, so it cannot be archived. Move the stock out first.`;

describe("the Archive or delete card", () => {
  it("a room with a stocked descendant: both buttons; each warning says the stock is inside", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Office" });
    const shelf = await createLocation(t.db, {
      parentId: room.id,
      kind: "shelf",
      name: "Shelf A",
    });
    const item = await makeItem(t.db);
    await makeMovement(t.db, item.id, shelf.id, 3);
    const c = await card(room.id);
    expect(c.buttons).toEqual(["Archive", "Delete"]);
    expect(c.text).toContain(PARAGRAPH);
    expect(c.archiveWarning).toEqual({
      title: "Office cannot be archived",
      text: "Something inside Office holds stock, so it cannot be archived. Move that stock out first.",
      buttons: ["Close"],
    });
    expect(c.deleteWarning).toEqual({
      title: "Office cannot be deleted",
      text: "1 place in it holds stock and has stock history (Office / Shelf A). Move the stock out first, then archive it.",
      buttons: ["Close"],
    });
    // No promise that moving the stock out leaves it deletable.
    expect(c.deleteWarning?.text).not.toMatch(/archive or delete it/i);
    expect(c.deleteWarning?.text).not.toMatch(/then you can .*delete/i);
    await expect(archiveLocation(t.db, room.id)).rejects.toThrow();
    await expect(deleteLocation(t.db, room.id)).rejects.toThrow();
  });

  it("a shelf that holds stock itself: the warnings name the shelf", async () => {
    const shelf = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf A",
    });
    const item = await makeItem(t.db);
    await makeMovement(t.db, item.id, shelf.id, 3);
    const c = await card(shelf.id);
    expect(c.buttons).toEqual(["Archive", "Delete"]);
    expect(c.archiveWarning).toEqual({
      title: "Shelf A cannot be archived",
      text: ARCHIVE_ONLY_HERE("Shelf A"),
      buttons: ["Close"],
    });
    expect(c.deleteWarning).toEqual({
      title: "Shelf A cannot be deleted",
      text: "It holds stock and has stock history. Move the stock out first, then archive it.",
      buttons: ["Close"],
    });
  });

  it("a box that holds stock in itself and in a compartment", async () => {
    const { box } = await createBox(t.db, { name: "Box 06", rows: 1, cols: 2 });
    const item = await makeItem(t.db);
    await makeMovement(t.db, item.id, (await cell(box.id, "A1")).id, 1);
    await makeMovement(t.db, item.id, box.id, 2);
    const c = await card(box.id);
    expect(c.buttons).toEqual(["Archive", "Delete"]);
    expect(c.archiveWarning?.text).toBe(
      "Box 06 and something inside it hold stock, so it cannot be archived. Move that stock out first.",
    );
    expect(c.deleteWarning?.text).toBe(
      "It holds stock and has stock history, and 1 place in it holds stock and has stock history (Box 06 / A1). Move the stock out first, then archive it.",
    );
  });

  it("a box with stock in a compartment: both buttons, no Archive instead", async () => {
    const { box } = await createBox(t.db, { name: "Box 01", rows: 1, cols: 2 });
    const item = await makeItem(t.db);
    await makeMovement(t.db, item.id, (await cell(box.id, "A1")).id, 2);
    const c = await card(box.id);
    expect(c.buttons).toEqual(["Archive", "Delete"]);
    expect(c.archiveWarning).toEqual({
      title: "Box 01 cannot be archived",
      text: "Something inside Box 01 holds stock, so it cannot be archived. Move that stock out first.",
      buttons: ["Close"],
    });
    expect(c.deleteWarning).toEqual({
      title: "Box 01 cannot be deleted",
      text: "1 place in it holds stock and has stock history (Box 01 / A1). Move the stock out first, then archive it.",
      buttons: ["Close"],
    });
  });

  it("a bin whose label was printed: Archive works, Delete says why and offers Archive instead", async () => {
    const drawer = await createLocation(t.db, {
      kind: "drawer",
      name: "Drawer 2",
    });
    await addGrid(t.db, drawer.id, 12, 18);
    const { bins } = await arrangeBins(t.db, drawer.id, [
      { op: "add", rect: { rowIdx: 0, colIdx: 0, rowSpan: 2, colSpan: 2 } },
    ]);
    const bin = bins[0];
    if (!bin) throw new Error("no bin");
    await t.db
      .insert(labelPrintJobs)
      .values({ template: "place", locationId: bin.id, status: "browser" });
    const c = await card(bin.id);
    expect(c.buttons).toEqual(["Archive", "Delete"]);
    expect(c.archiveWarning).toBeUndefined();
    expect(c.deleteWarning).toEqual({
      title: "Bin 1 cannot be deleted",
      text: "It has a printed label. Archive it instead.",
      buttons: ["Close", "Archive instead"],
    });
    expect(c.text).not.toContain("printed label");
    await expect(deleteLocation(t.db, bin.id)).rejects.toThrow();
  });

  it("a box with history only: Archive works, Delete offers Archive instead, and Archive works", async () => {
    const { box } = await createBox(t.db, { name: "Box 02", rows: 1, cols: 2 });
    await usedAndEmptied((await cell(box.id, "A1")).id);
    const c = await card(box.id);
    expect(c.buttons).toEqual(["Archive", "Delete"]);
    expect(c.archiveWarning).toBeUndefined();
    expect(c.deleteWarning).toEqual({
      title: "Box 02 cannot be deleted",
      text: "1 place in it has stock history (Box 02 / A1). Archive it instead.",
      buttons: ["Close", "Archive instead"],
    });
    await expect(deleteLocation(t.db, box.id)).rejects.toThrow();
    await expect(archiveLocation(t.db, box.id)).resolves.toBeDefined();
  });

  it("a compartment with stock: both buttons, each warning says why, it stays in its box", async () => {
    const { box } = await createBox(t.db, { name: "Box 03", rows: 1, cols: 2 });
    const a1 = await cell(box.id, "A1");
    const item = await makeItem(t.db);
    await makeMovement(t.db, item.id, a1.id, 2);
    const c = await card(a1.id);
    expect(c.buttons).toEqual(["Archive", "Delete"]);
    expect(c.archiveWarning).toEqual({
      title: "A1 cannot be archived",
      text: "A compartment is archived with its box, not on its own.",
      buttons: ["Close"],
    });
    expect(c.deleteWarning).toEqual({
      title: "A1 cannot be deleted",
      text: "It holds stock and has stock history. Move the stock out first. A compartment that has been used stays part of its box and can be left empty.",
      buttons: ["Close"],
    });
  });

  it("a compartment with history only: both buttons, no Archive instead, the box can be archived", async () => {
    const { box } = await createBox(t.db, { name: "Box 04", rows: 1, cols: 2 });
    const a1 = await cell(box.id, "A1");
    await usedAndEmptied(a1.id);
    const c = await card(a1.id);
    expect(c.buttons).toEqual(["Archive", "Delete"]);
    expect(c.archiveWarning?.title).toBe("A1 cannot be archived");
    expect(c.deleteWarning).toEqual({
      title: "A1 cannot be deleted",
      text: "It has stock history. A compartment that has been used stays part of its box and can be left empty. The whole box can be archived.",
      buttons: ["Close"],
    });
  });

  it("a shelf with only an assigned item: Delete says to take the item off, with Archive instead", async () => {
    const shelf = await createLocation(t.db, { kind: "shelf", name: "Shelf" });
    const item = await makeItem(t.db);
    await t.db
      .insert(stock)
      .values({ itemId: item.id, locationId: shelf.id, qty: 0 });
    const c = await card(shelf.id);
    expect(c.buttons).toEqual(["Archive", "Delete"]);
    expect(c.deleteWarning).toEqual({
      title: "Shelf cannot be deleted",
      text: "It has an item assigned to it. Move the item assigned to it to another place first, then it can be deleted. Or archive it instead.",
      buttons: ["Close", "Archive instead"],
    });
    expect(c.deleteWarning?.text).not.toMatch(/holds stock|stock history/);
    // Do what it says: Delete then opens the confirmation and no warning.
    await unassignLocation(t.db, item.id, shelf.id);
    const after = await card(shelf.id);
    expect(after.buttons).toEqual(["Archive", "Delete"]);
    expect(after.deleteWarning).toBeUndefined();
    expect(after.archiveWarning).toBeUndefined();
    expect(after.confirm?.title).toBe("Delete Shelf?");
  });

  it("a shelf with only an abandoned stock check: Delete says so, with Archive instead", async () => {
    const shelf = await createLocation(t.db, { kind: "shelf", name: "Shelf" });
    await t.db
      .insert(stockChecks)
      .values({ scopeLocationId: shelf.id, status: "abandoned" });
    const c = await card(shelf.id);
    expect(c.buttons).toEqual(["Archive", "Delete"]);
    expect(c.deleteWarning).toEqual({
      title: "Shelf cannot be deleted",
      text: "It has a stock check. Archive it instead.",
      buttons: ["Close", "Archive instead"],
    });
    await expect(deleteLocation(t.db, shelf.id)).rejects.toThrow(
      /it has a stock check/,
    );
  });

  it("an empty shelf: both buttons and no warning; Delete asks first", async () => {
    const shelf = await createLocation(t.db, { kind: "shelf", name: "Shelf" });
    const c = await card(shelf.id);
    expect(c.buttons).toEqual(["Archive", "Delete"]);
    expect(c.text).toBe(`Archive or delete ${PARAGRAPH} Archive Delete`);
    expect(c.archiveWarning).toBeUndefined();
    expect(c.deleteWarning).toBeUndefined();
    expect(c.confirm?.title).toBe("Delete Shelf?");
  });

  it("an archived place: Unarchive and the old paragraph, and Delete under the divider that behaves as before", async () => {
    const empty = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf 5",
    });
    await archiveLocation(t.db, empty.id);
    const fine = await card(empty.id);
    expect(fine.buttons).toEqual(["Unarchive", "Delete"]);
    expect(fine.text).toBe(
      "Archive or delete Archived places are hidden from the list. Bring it back to use it again. Unarchive Delete removes it and every place inside it, and cannot be undone. Delete",
    );
    expect(fine.archiveWarning).toBeUndefined();
    expect(fine.deleteWarning).toBeUndefined();

    const checked = await createLocation(t.db, {
      kind: "shelf",
      name: "Shelf 4",
    });
    await t.db
      .insert(stockChecks)
      .values({ scopeLocationId: checked.id, status: "abandoned" });
    await archiveLocation(t.db, checked.id);
    const c = await card(checked.id);
    expect(c.buttons).toEqual(["Unarchive", "Delete"]);
    expect(c.archiveWarning).toBeUndefined();
    expect(c.deleteWarning).toEqual({
      title: "Shelf 4 cannot be deleted",
      text: "It has a stock check. It is already archived, so it stays out of the way.",
      buttons: ["Close"],
    });
  });

  it("a place whose photo or list goes with a delete says so in the paragraph", async () => {
    const shelf = await createLocation(t.db, { kind: "shelf", name: "Shelf" });
    await t.db.insert(looseContents).values({
      locationId: shelf.id,
      lines: ["Spare keys"],
    });
    const c = await card(shelf.id);
    expect(c.text).toContain(
      `${PARAGRAPH} Its photos and lists of loose contents go with it.`,
    );
    expect(c.removal.canDelete).toBe(true);
  });
});

import { and, eq } from "drizzle-orm";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PlaceEditPanel } from "@/components/places/place-edit";
import { ToastProvider } from "@/components/ui";
import {
  labelPrintJobs,
  locations,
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
  movePlace: async () => ({ ok: false }),
  unarchivePlace: async () => ({ ok: false }),
  updatePlace: async () => ({ ok: false }),
}));

const t = setupTestDb();

beforeEach(async () => {
  await resetData(t.db);
});

/** The "Archive or delete" card of a place, rendered from the service's own data. */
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
  const text = html
    .slice(from)
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");
  return {
    removal,
    text,
    archiveButton: html.includes("Archive</button>"),
    // The card's Delete button has the trash icon; the confirm dialog's has none.
    deleteButton: html.includes("lucide-trash-2"),
  };
}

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

describe("the Archive or delete card", () => {
  it("a room with a stocked descendant: neither button, and it says the stock is inside", async () => {
    const room = await createLocation(t.db, { kind: "room", name: "Office" });
    const shelf = await createLocation(t.db, {
      parentId: room.id,
      kind: "shelf",
      name: "Shelf A",
    });
    const item = await makeItem(t.db);
    await makeMovement(t.db, item.id, shelf.id, 3);
    const { text, archiveButton, deleteButton } = await card(room.id);
    expect(archiveButton).toBe(false);
    expect(deleteButton).toBe(false);
    expect(text).toContain("Something inside Office holds stock");
    expect(text).toContain("1 place in it holds stock");
    expect(text).not.toContain("Office still holds stock");
    expect(text).not.toMatch(/(^|[.] )Office holds stock/);
    // No promise that moving the stock out leaves it deletable.
    expect(text).not.toMatch(/archive or delete it/i);
    expect(text).not.toMatch(/then you can .*delete/i);
    await expect(archiveLocation(t.db, room.id)).rejects.toThrow();
  });

  it("a box with stock: neither button", async () => {
    const { box } = await createBox(t.db, { name: "Box 01", rows: 1, cols: 2 });
    const item = await makeItem(t.db);
    await makeMovement(t.db, item.id, (await cell(box.id, "A1")).id, 2);
    const { text, archiveButton, deleteButton } = await card(box.id);
    expect(archiveButton).toBe(false);
    expect(deleteButton).toBe(false);
    expect(text).toContain("Move that stock out first");
    expect(text).toContain("Box 01 cannot be deleted because");
  });

  it("a bin whose label was printed: Archive, no Delete, and it says why", async () => {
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
    const { text, archiveButton, deleteButton } = await card(bin.id);
    expect(archiveButton).toBe(true);
    expect(deleteButton).toBe(false);
    expect(text).toContain(
      "Bin 1 cannot be deleted because it has a printed label. Archive it instead.",
    );
    expect(text).not.toContain("This cannot be undone");
    await expect(deleteLocation(t.db, bin.id)).rejects.toThrow();
  });

  it("a box with history only: Archive, no Delete, and Archive works", async () => {
    const { box } = await createBox(t.db, { name: "Box 02", rows: 1, cols: 2 });
    await usedAndEmptied((await cell(box.id, "A1")).id);
    const { text, archiveButton, deleteButton } = await card(box.id);
    expect(archiveButton).toBe(true);
    expect(deleteButton).toBe(false);
    expect(text).toContain("has stock history");
    expect(text).toContain("Archive it instead");
    await expect(deleteLocation(t.db, box.id)).rejects.toThrow();
    await expect(archiveLocation(t.db, box.id)).resolves.toBeDefined();
  });

  it("a compartment with stock: no buttons, move the stock out, it stays in its box", async () => {
    const { box } = await createBox(t.db, { name: "Box 03", rows: 1, cols: 2 });
    const a1 = await cell(box.id, "A1");
    const item = await makeItem(t.db);
    await makeMovement(t.db, item.id, a1.id, 2);
    const { text, archiveButton, deleteButton } = await card(a1.id);
    expect(archiveButton).toBe(false);
    expect(deleteButton).toBe(false);
    expect(text).toContain("A1 cannot be deleted because it holds stock");
    expect(text).toContain("Move the stock out first");
    expect(text).toContain("stays part of its box");
  });

  it("a compartment with history only: no buttons, it stays, the box can be archived", async () => {
    const { box } = await createBox(t.db, { name: "Box 04", rows: 1, cols: 2 });
    const a1 = await cell(box.id, "A1");
    await usedAndEmptied(a1.id);
    const { text, archiveButton, deleteButton } = await card(a1.id);
    expect(archiveButton).toBe(false);
    expect(deleteButton).toBe(false);
    expect(text).toContain("it has stock history");
    expect(text).toContain("The whole box can be archived");
  });

  it("a shelf with only an assigned item: Archive, no Delete, and it says to take the item off", async () => {
    const shelf = await createLocation(t.db, { kind: "shelf", name: "Shelf" });
    const item = await makeItem(t.db);
    await t.db
      .insert(stock)
      .values({ itemId: item.id, locationId: shelf.id, qty: 0 });
    const { text, archiveButton, deleteButton } = await card(shelf.id);
    expect(archiveButton).toBe(true);
    expect(deleteButton).toBe(false);
    expect(text).toContain("it has an item assigned to it");
    expect(text).not.toMatch(/holds stock|stock history/);
    expect(text).toContain("to another place first, then it can be deleted");
    // Do what it says: the card then offers Delete.
    await unassignLocation(t.db, item.id, shelf.id);
    const after = await card(shelf.id);
    expect(after.deleteButton).toBe(true);
    expect(after.archiveButton).toBe(true);
  });

  it("a shelf with only an abandoned stock check: Archive, no Delete offered then refused", async () => {
    const shelf = await createLocation(t.db, { kind: "shelf", name: "Shelf" });
    await t.db
      .insert(stockChecks)
      .values({ scopeLocationId: shelf.id, status: "abandoned" });
    const { text, archiveButton, deleteButton } = await card(shelf.id);
    expect(archiveButton).toBe(true);
    expect(deleteButton).toBe(false);
    expect(text).toContain("it has a stock check");
    expect(text).not.toMatch(/stock history|holds stock/);
    await expect(deleteLocation(t.db, shelf.id)).rejects.toThrow(
      /it has a stock check/,
    );
  });

  it("an empty shelf: Archive and Delete", async () => {
    const shelf = await createLocation(t.db, { kind: "shelf", name: "Shelf" });
    const { text, archiveButton, deleteButton } = await card(shelf.id);
    expect(archiveButton).toBe(true);
    expect(deleteButton).toBe(true);
    expect(text).toContain("Archive hides it from the list");
    expect(text).toContain("Delete removes it and every place inside it");
  });
});

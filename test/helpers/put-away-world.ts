import type { Database } from "@/server/db/types";
import { rememberBarcode } from "@/server/services/barcodes";
import { createItem } from "@/server/services/items";
import { createBox, createLocation } from "@/server/services/locations";
import { addSupplierLink } from "@/server/services/suppliers";

/**
 * The sample data of the Put away contract (section 13.3), with made-up
 * barcodes only. Office / Shelf A / Box 01 (2 x 4 compartments: A1 to D1, then
 * A2 to D2), Box 03 (one row), and:
 *
 * - Heat-set insert M3x5x4: bagged in 20, pack 20, store code AB012, 132 in
 *   Box 01 / B2, remembers 5012345678900 (scan).
 * - Socket cap screw M3x8 (Box 01 / A1, 12): remembers 012345678905 (typed).
 * - Hex nut M3 (Box 01 / D1, 210) and Hex nut M4 (Box 01 / D2, 95): both
 *   remember 5012345678917.
 * - Heat-set insert M2x3.5x4 (Box 01 / C1, 30): store code AB009.
 * - Disc magnet 6x3 (Box 03 / A1, 40): remembers nothing.
 * - Wing nut M6: no place yet.
 */
export async function putAwayWorld(db: Database, actor = "user:test") {
  const office = await createLocation(db, { kind: "room", name: "Office" });
  const shelf = await createLocation(db, {
    kind: "shelf",
    name: "Shelf A",
    parentId: office.id,
  });
  const box1 = await createBox(db, {
    name: "Box 01",
    rows: 2,
    cols: 4,
    parentId: shelf.id,
  });
  const box3 = await createBox(db, {
    name: "Box 03",
    rows: 1,
    cols: 2,
    parentId: shelf.id,
  });
  const cell = (index: number) => {
    const found = box1.compartments[index];
    if (!found) throw new Error("no compartment");
    return found;
  };
  const a1 = cell(0);
  const c1 = cell(2);
  const d1 = cell(3);
  const b2 = cell(5);
  const d2 = cell(7);
  const magnetCell = box3.compartments[0];
  if (!magnetCell) throw new Error("no compartment");

  const insert = await createItem(
    db,
    {
      kind: "part",
      name: "Heat-set insert",
      spec: "M3×5×4",
      minQty: 20,
      labelQty: 20,
      placement: { locationId: b2.id, quantity: 132 },
    },
    actor,
  );
  await addSupplierLink(db, insert.id, {
    supplier: "Example Store",
    productCode: "AB012",
    url: "https://store.example.com/products/insert",
    packQty: 20,
  } as never);
  const socket = await createItem(
    db,
    {
      kind: "part",
      name: "Socket cap screw",
      spec: "M3×8",
      placement: { locationId: a1.id, quantity: 12 },
    },
    actor,
  );
  const nutM3 = await createItem(
    db,
    {
      kind: "part",
      name: "Hex nut",
      spec: "M3",
      placement: { locationId: d1.id, quantity: 210 },
    },
    actor,
  );
  const nutM4 = await createItem(
    db,
    {
      kind: "part",
      name: "Hex nut",
      spec: "M4",
      placement: { locationId: d2.id, quantity: 95 },
    },
    actor,
  );
  const insertSmall = await createItem(
    db,
    {
      kind: "part",
      name: "Heat-set insert",
      spec: "M2×3.5×4",
      placement: { locationId: c1.id, quantity: 30 },
    },
    actor,
  );
  await addSupplierLink(db, insertSmall.id, {
    supplier: "Example Store",
    productCode: "AB009",
    url: "https://store.example.com/products/insert-small",
    packQty: 10,
  } as never);
  const magnet = await createItem(
    db,
    {
      kind: "part",
      name: "Disc magnet",
      spec: "6×3",
      placement: { locationId: magnetCell.id, quantity: 40 },
    },
    actor,
  );
  const wing = await createItem(
    db,
    { kind: "part", name: "Wing nut", spec: "M6" },
    actor,
  );

  await rememberBarcode(db, {
    itemId: insert.id,
    text: "5012345678900",
    source: "scan",
  });
  await rememberBarcode(db, {
    itemId: socket.id,
    text: "012345678905",
    source: "typed",
  });
  for (const nut of [nutM3, nutM4]) {
    await rememberBarcode(db, {
      itemId: nut.id,
      text: "5012345678917",
      source: "scan",
    });
  }
  return {
    office,
    shelf,
    box1: box1.box,
    box3: box3.box,
    a1,
    b2,
    c1,
    d1,
    d2,
    magnetCell,
    insert,
    socket,
    nutM3,
    nutM4,
    insertSmall,
    magnet,
    wing,
  };
}

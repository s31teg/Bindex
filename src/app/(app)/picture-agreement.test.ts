import { beforeAll, describe, expect, it } from "vitest";
import { hasPartPicture } from "@/components/part-picture";
import { toMapCompartments } from "@/components/places/model";
import type { PictureDrawing } from "@/lib/part-picture";
import { partDrawing } from "@/lib/part-picture";
import {
  type ItemPictureInput,
  itemDrawing,
} from "@/lib/picture-choice/choice";
import type { ActionContext } from "@/server/actions";
import { addGrid, arrangeBins, getBinGrid } from "@/server/services/bins";
import { tableMembers } from "@/server/services/categories";
import {
  createItem,
  getItem,
  getItemSummaries,
  searchItems,
} from "@/server/services/items";
import {
  createBox,
  createLocation,
  getBoxGrid,
  getContents,
} from "@/server/services/locations";
import { startCheck } from "@/server/services/stock-checks";
import { resetData, setupTestDb } from "../../../test/helpers/db";
import { loadCheckView } from "./check/view";
import { loadBinView, loadBoxView } from "./places/_data";
import { itemFacts } from "./places/_facts";
import { boxMapHandler } from "./places/handlers";
import { summaryToScanItem, toScanItem } from "./scan/handlers";

/**
 * One part, one picture, on every screen (design-spec amendment 48). Every
 * reader that hands a part to a screen carries the owner's choice, and the
 * picture the screen works out from what the reader gives (`itemDrawing`) is
 * the same everywhere: Bindex's nut for a nut it reads, the chosen nut for a
 * "Coupling nut" it does not, and none for a screw whose owner chose none.
 */

const t = setupTestDb();
const actor = "user:test";
const ctx = (): ActionContext => ({
  db: t.db,
  actor,
  user: { id: "test" } as ActionContext["user"],
});

const CHOSEN_NUT: PictureDrawing = {
  type: "nut",
  thread: "M4",
  length: null,
  outerDiameter: null,
  material: "steel",
};
const chosenNut = { source: "drawing", drawing: CHOSEN_NUT } as const;
const chosenNone = { source: "none" } as const;

/** What Bindex itself draws for the plain nut: the expectation for a part with no choice. */
const BINDEX_NUT = partDrawing({
  name: "Hex nut",
  spec: "M3",
  material: null,
  kind: "part",
});

const NUT = "Hex nut";
const COUPLING = "Coupling nut";
const SCREW = "Socket cap screw";

/** What each part must show, by name. */
const EXPECTED: Record<string, PictureDrawing | null> = {
  [NUT]: BINDEX_NUT,
  [COUPLING]: CHOSEN_NUT,
  [SCREW]: null,
};

const ids: Record<string, string> = {};
let boxId = "";
let drawerId = "";
let binCouplingId = "";

beforeAll(async () => {
  await resetData(t.db);
  const { box, compartments } = await createBox(t.db, {
    name: "Box 01",
    rows: 1,
    cols: 3,
  });
  boxId = box.id;
  const [a1, b1, c1] = compartments;
  if (!a1 || !b1 || !c1) throw new Error("no compartments");
  const make = (
    name: string,
    spec: string,
    locationId: string,
    pictureChoice: unknown,
  ) =>
    createItem(
      t.db,
      {
        kind: "part",
        name,
        spec,
        pictureChoice: pictureChoice as never,
        placement: { locationId, quantity: 5 },
      },
      actor,
    );
  ids[NUT] = (await make(NUT, "M3", a1.id, null)).id;
  ids[COUPLING] = (await make(COUPLING, "M4", b1.id, chosenNut)).id;
  ids[SCREW] = (await make(SCREW, "M3×23", c1.id, chosenNone)).id;

  const room = await createLocation(t.db, { kind: "room", name: "Garage" });
  const drawer = await createLocation(t.db, {
    kind: "drawer",
    name: "Drawer 2",
    parentId: room.id,
  });
  drawerId = drawer.id;
  await addGrid(t.db, drawer.id, 12, 18);
  const made = await arrangeBins(t.db, drawer.id, [
    { op: "add", rect: { rowIdx: 0, colIdx: 0, rowSpan: 4, colSpan: 4 } },
  ]);
  const bin = made.bins[0];
  if (!bin) throw new Error("no bin");
  binCouplingId = (await make(COUPLING, "M4", bin.id, chosenNut)).id;
});

/** The picture a screen works out from what a reader gave it. */
const drawn = (item: ItemPictureInput) => itemDrawing(item);

function expectDrawings(
  reader: string,
  items: readonly (ItemPictureInput & { name: string })[],
  count = 3,
) {
  expect(items.length, `${reader}: parts found`).toBeGreaterThanOrEqual(count);
  for (const item of items) {
    expect(drawn(item), `${reader}: ${item.name}`).toEqual(EXPECTED[item.name]);
    // The photo frame follows the same answer: the screw (a chosen none) keeps it.
    expect(hasPartPicture(item), `${reader}: ${item.name} has a picture`).toBe(
      EXPECTED[item.name] !== null,
    );
  }
}

describe("the expectations themselves", () => {
  it("Bindex draws the plain nut, the owner's choice differs from anything Bindex reads for the coupling nut, and the screw would be drawn but for the choice", () => {
    expect(BINDEX_NUT).not.toBeNull();
    expect(
      partDrawing({ name: COUPLING, spec: "M4", material: null, kind: "part" }),
    ).toBeNull();
    expect(
      partDrawing({ name: SCREW, spec: "M3×23", material: null, kind: "part" }),
    ).not.toBeNull();
  });
});

describe("every reader carries the choice, so every screen draws the same picture", () => {
  it("getItem", async () => {
    const items = await Promise.all(
      [NUT, COUPLING, SCREW].map((name) => getItem(t.db, ids[name] as string)),
    );
    expectDrawings("getItem", items);
  });

  it("searchItems", async () => {
    const found = await searchItems(t.db, {
      within: [ids[NUT], ids[COUPLING], ids[SCREW]] as string[],
    });
    expectDrawings("searchItems", found.items);
  });

  it("getItemSummaries", async () => {
    const found = await getItemSummaries(t.db, Object.values(ids));
    expectDrawings("getItemSummaries", found);
  });

  it("itemFacts", async () => {
    const [nut, coupling, screw] = await Promise.all(
      [NUT, COUPLING, SCREW].map((name) => getItem(t.db, ids[name] as string)),
    );
    if (!nut || !coupling || !screw) throw new Error("missing item");
    const facts = await itemFacts(t.db, Object.values(ids));
    // The facts add what the name, the spec and the kind cannot say.
    for (const item of [nut, coupling, screw]) {
      const fact = facts.get(item.id);
      expect(fact, item.name).toBeDefined();
      expect(
        drawn({
          name: item.name,
          spec: item.spec,
          material: fact?.material ?? null,
          kind: fact?.kind ?? "part",
          pictureChoice: fact?.pictureChoice ?? null,
        }),
        `itemFacts: ${item.name}`,
      ).toEqual(EXPECTED[item.name]);
    }
  });

  it("the box page: loadBoxView, and the map's cells (toMapCompartments)", async () => {
    const view = await loadBoxView(
      t.db,
      await getBoxGrid(t.db, boxId),
      "/places/BOX0001",
    );
    expectDrawings("loadBoxView", view.all);
    const cells = toMapCompartments(view.compartments);
    const withWords = cells.filter((c) => c.words);
    expect(withWords).toHaveLength(3);
    for (const cell of withWords) {
      const words = cell.words;
      if (!words) throw new Error("no words");
      expect(
        drawn({
          name: words.name,
          spec: words.size,
          material: words.material ?? null,
          kind: (words.kind as "part" | "tool") ?? "part",
          pictureChoice: words.pictureChoice ?? null,
        }),
        `map cell ${cell.id}: ${words.name}`,
      ).toEqual(EXPECTED[words.name]);
    }
  });

  it("the drawer page: loadBinView", async () => {
    const view = await loadBinView(
      t.db,
      await getBinGrid(t.db, drawerId),
      "/places/BIN0001",
    );
    expect(view.all).toHaveLength(1);
    expect(view.all[0]?.itemId).toBe(binCouplingId);
    expectDrawings("loadBinView", view.all, 1);
    expect(drawn(view.all[0] as ItemPictureInput)).toEqual(CHOSEN_NUT);
  });

  it("the place's plain list: getContents with itemFacts, as the page combines them", async () => {
    const rows = await getContents(t.db, boxId, { recursive: true });
    const facts = await itemFacts(
      t.db,
      rows.map((r) => r.itemId),
    );
    const combined = rows.map((row) => ({
      name: row.name,
      spec: row.spec,
      kind: row.kind,
      material: facts.get(row.itemId)?.material ?? null,
      pictureChoice: facts.get(row.itemId)?.pictureChoice ?? null,
    }));
    expectDrawings("getContents", combined);
  });

  it("the box map's handler (boxMapHandler)", async () => {
    const map = await boxMapHandler({ boxId }, ctx());
    if (map.gridKind !== "organiser") throw new Error("not an organiser map");
    const cells = map.compartments.filter((c) => c.words);
    expect(cells).toHaveLength(3);
    for (const cell of cells) {
      const words = cell.words;
      if (!words) throw new Error("no words");
      expect(
        drawn({
          name: words.name,
          spec: words.size,
          material: words.material ?? null,
          kind: (words.kind as "part" | "tool") ?? "part",
          pictureChoice: words.pictureChoice ?? null,
        }),
        `boxMapHandler: ${words.name}`,
      ).toEqual(EXPECTED[words.name]);
    }
  });

  it("the scanner: toScanItem and summaryToScanItem", async () => {
    const details = await Promise.all(
      [NUT, COUPLING, SCREW].map((name) => getItem(t.db, ids[name] as string)),
    );
    expectDrawings("toScanItem", details.map(toScanItem));
    const found = await searchItems(t.db, {
      within: [ids[NUT], ids[COUPLING], ids[SCREW]] as string[],
    });
    expectDrawings("summaryToScanItem", found.items.map(summaryToScanItem));
  });

  it("the stock check of the box: loadCheckView", async () => {
    const check = await startCheck(t.db, { scopeLocationId: boxId }, actor);
    const view = await loadCheckView(t.db, check.id);
    expect(view.lines).toHaveLength(3);
    expectDrawings(
      "loadCheckView",
      view.lines.map((line) => ({
        name: line.itemName,
        spec: line.itemSpec,
        material: line.itemMaterial ?? null,
        kind: line.itemKind ?? "part",
        pictureChoice: line.itemPictureChoice,
      })),
    );
  });

  it("the variant table's members: tableMembers", async () => {
    const members = await tableMembers(t.db, Object.values(ids));
    expectDrawings("tableMembers", members);
  });
});

describe("a chosen none is no picture, whichever reader says so", () => {
  it("the screw has no picture in the readers that hand it over", async () => {
    const screw = await getItem(t.db, ids[SCREW] as string);
    expect(screw.pictureChoice).toEqual(chosenNone);
    expect(drawn(screw)).toBeNull();
    const [summary] = await getItemSummaries(t.db, [ids[SCREW] as string]);
    expect(summary && drawn(summary)).toBeNull();
    const [member] = await tableMembers(t.db, [ids[SCREW] as string]);
    expect(member && drawn(member)).toBeNull();
  });
});

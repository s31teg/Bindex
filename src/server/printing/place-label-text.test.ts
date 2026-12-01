import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { fitLabel, fitLargeLabel, type LargeContent } from "@/lib/labels";
import { locations } from "@/server/db/schema";
import { setSetting } from "@/server/services/settings";
import { resetData, setupTestDb } from "../../../test/helpers/db";
import { makeLocation } from "../../../test/helpers/factories";
import { labelDataFor } from "./jobs";

/**
 * The text of every existing place's label does not change. This test builds
 * one place of each kind the app has had so far, in the places an owner keeps
 * them, and records for each, with notes ("Hex & Torx" and a second line) and
 * without: the three lines `labelDataFor` gives the 35 x 15 mm label, the
 * lines `fitLabel` fits from them at glyph ratios 0.56 and 0.60, what the
 * 50 x 40 mm label says (its hero and each piece), and the lines
 * `fitLargeLabel` fits from that at both ratios, without the code line (a
 * code is random). The fixture is test/fixtures/place-label-text.json.
 * Write it again, deliberately, with BINDEX_WRITE_PIN=1 and then
 * `npx biome format --write test/fixtures`; a change that is not
 * meant to touch what an existing place's label says must leave it as it is.
 * A place of another kind than these, such as a storage box or a bag, is not
 * in it: its label is pinned by the tests of its own.
 */

const FIXTURE = fileURLToPath(
  new URL("../../../test/fixtures/place-label-text.json", import.meta.url),
);

const t = setupTestDb();
const BASE = "https://bindex.example.com";
const RATIOS = [0.56, 0.6] as const;
const NOTES = "Hex & Torx\nSecond line";

type Recorded = {
  text35: string[];
  advice: string | null;
  fit35: Record<string, { tier: string; lines: string[] }>;
  large: {
    hero: string;
    pieces: {
      text: string;
      maxLines: number;
      required: boolean;
      path?: readonly string[];
    }[];
  };
  fit50: Record<string, { tier: string; lines: string[] }>;
};

type Pin = Record<string, Recorded>;

beforeEach(async () => {
  await resetData(t.db);
  await setSetting(t.db, "publicBaseUrl", BASE);
});

async function buildPlaces() {
  const room = await makeLocation(t.db, { kind: "room", name: "Workshop" });
  const shelf = await makeLocation(t.db, {
    kind: "shelf",
    name: "Shelf A",
    parentId: room.id,
  });
  const cabinet = await makeLocation(t.db, {
    kind: "cabinet",
    name: "Tool cabinet",
    parentId: room.id,
  });
  const drawer2 = await makeLocation(t.db, {
    kind: "drawer",
    name: "Drawer 2",
    parentId: cabinet.id,
  });
  const crate = await makeLocation(t.db, {
    kind: "other",
    name: "Crate",
    parentId: room.id,
  });
  const plainBox = await makeLocation(t.db, {
    kind: "box",
    name: "Box 9",
    parentId: shelf.id,
  });
  const organiser = await makeLocation(t.db, {
    kind: "box",
    name: "Box 01",
    parentId: shelf.id,
    gridRows: 4,
    gridCols: 6,
  });
  const compartment = await makeLocation(t.db, {
    kind: "compartment",
    name: "A1",
    parentId: organiser.id,
    rowIdx: 0,
    colIdx: 0,
  });
  const gridDrawer = await makeLocation(t.db, {
    kind: "drawer",
    name: "Drawer 5",
    parentId: cabinet.id,
    gridRows: 12,
    gridCols: 18,
  });
  const bin = await makeLocation(t.db, {
    kind: "box",
    name: "Bin 1",
    parentId: gridDrawer.id,
    rowIdx: 0,
    colIdx: 0,
    rowSpan: 10,
    colSpan: 2,
    heightUnits: 6,
  });
  const loft = await makeLocation(t.db, { kind: "other", name: "Loft" });
  return [
    room,
    shelf,
    cabinet,
    drawer2,
    crate,
    plainBox,
    organiser,
    compartment,
    gridDrawer,
    bin,
    loft,
  ];
}

async function recordPlace(id: string): Promise<Recorded> {
  const small = await labelDataFor(t.db, { locationId: id }, { size: "35x15" });
  const large = await labelDataFor(t.db, { locationId: id }, { size: "50x40" });
  const content = large.large as LargeContent;
  const fit35: Recorded["fit35"] = {};
  const fit50: Recorded["fit50"] = {};
  for (const ratio of RATIOS) {
    const options = { glyphWidthRatio: ratio };
    const a = fitLabel({
      template: small.template,
      text: small.text,
      qrPayload: small.qrPayload,
      options,
    });
    fit35[String(ratio)] = { tier: a.tier, lines: [...a.lines] };
    const b = fitLargeLabel({
      template: large.template,
      content,
      qrPayload: large.qrPayload,
      options,
    });
    fit50[String(ratio)] = { tier: b.tier, lines: b.lines.slice(0, -1) };
  }
  return {
    text35: [...small.text.lines],
    advice: small.advice,
    fit35,
    large: {
      hero: content.hero,
      pieces: content.pieces.map((piece) => ({
        text: piece.text,
        maxLines: piece.maxLines,
        required: piece.required,
        ...(piece.path ? { path: piece.path } : {}),
      })),
    },
    fit50,
  };
}

async function record(): Promise<Pin> {
  const places = await buildPlaces();
  const pin: Pin = {};
  for (const withNotes of [false, true]) {
    for (const place of places) {
      if (withNotes) {
        await t.db
          .update(locations)
          .set({ notes: NOTES })
          .where(eq(locations.id, place.id));
      }
      const key = `${place.name} (${place.kind})${withNotes ? " with notes" : ""}`;
      pin[key] = await recordPlace(place.id);
    }
  }
  return pin;
}

describe("the text of an existing place's label", () => {
  it("is the pinned text, at both sizes and both glyph ratios", async () => {
    const pin = await record();
    if (process.env.BINDEX_WRITE_PIN === "1") {
      writeFileSync(FIXTURE, `${JSON.stringify(pin, null, 2)}\n`);
    }
    const fixture = JSON.parse(readFileSync(FIXTURE, "utf8")) as Pin;
    expect(Object.keys(pin)).toHaveLength(22);
    expect(Object.keys(pin)).toEqual(Object.keys(fixture));
    const firstDifferent = Object.keys(pin).find(
      (key) => JSON.stringify(pin[key]) !== JSON.stringify(fixture[key]),
    );
    expect(firstDifferent, "first place whose label text differs").toBe(
      undefined,
    );
    expect(pin).toEqual(fixture);
  });
});

describe("a storage box and a bag with no description", () => {
  it("print the kind word on the third line, as every place prints its kind", async () => {
    const room = await makeLocation(t.db, { kind: "room", name: "Workshop" });
    const box = await makeLocation(t.db, {
      kind: "storage_box",
      name: "Box 07",
      parentId: room.id,
    });
    const bag = await makeLocation(t.db, {
      kind: "bag",
      name: "Bag 1",
      parentId: box.id,
    });
    expect(
      (await labelDataFor(t.db, { locationId: box.id }, { size: "35x15" })).text
        .lines,
    ).toEqual(["BOX 07", "WORKSHOP", "STORAGE BOX"]);
    expect(
      (await labelDataFor(t.db, { locationId: bag.id }, { size: "35x15" })).text
        .lines,
    ).toEqual(["BAG 1", "WORKSHOP / BOX 07", "BAG"]);
  });
});

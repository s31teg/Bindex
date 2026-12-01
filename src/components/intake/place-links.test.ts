import { describe, expect, it } from "vitest";
import {
  addHref,
  backTarget,
  byHandHref,
  carriedBarcodeSentence,
  carryFromParams,
  draftHref,
  SCAN_PUT_AWAY_HREF,
} from "./place-links";

const id = "0b0d6f5e-6c53-4c5e-9a55-7d1b1f1c2a3b";

describe("place links", () => {
  it("carry the place's short code", () => {
    const place = { id, code: "7K2Q9X" };
    expect(addHref(place)).toBe("/add?place=7K2Q9X");
    expect(draftHref("d1", place)).toBe("/add/d1?place=7K2Q9X");
    expect(byHandHref(place)).toBe("/inventory/new?place=7K2Q9X");
  });

  it("fall back to the id for a place with no code", () => {
    const place = { id, code: null };
    expect(addHref(place)).toBe(`/add?place=${id}`);
    expect(draftHref("d1", place)).toBe(`/add/d1?place=${id}`);
  });

  it("are the plain addresses without a place", () => {
    for (const place of [undefined, null]) {
      expect(addHref(place)).toBe("/add");
      expect(draftHref("d1", place)).toBe("/add/d1");
      expect(byHandHref(place)).toBe("/inventory/new");
    }
  });

  it("escape a code that is not plain", () => {
    expect(addHref({ id, code: "A B&C" })).toBe("/add?place=A%20B%26C");
  });
});

describe("place links from Put away", () => {
  const carry = { barcode: "5012345678924", back: "scan" as const };

  it("keep the barcode and back=scan on /add and the by-hand form", () => {
    expect(addHref(null, carry)).toBe("/add?barcode=5012345678924&back=scan");
    expect(byHandHref(null, carry)).toBe(
      "/inventory/new?barcode=5012345678924&back=scan",
    );
    expect(addHref({ id, code: "7K2Q9X" }, carry)).toBe(
      "/add?place=7K2Q9X&barcode=5012345678924&back=scan",
    );
  });

  it("keep back=scan on a draft's page, which holds the barcode itself", () => {
    expect(draftHref("d1", null, carry)).toBe("/add/d1?back=scan");
    expect(draftHref("d1", { id, code: "7K2Q9X" }, carry)).toBe(
      "/add/d1?place=7K2Q9X&back=scan",
    );
  });

  it("escape a barcode that is not plain", () => {
    expect(addHref(null, { barcode: "BX-4417 M3" })).toBe(
      "/add?barcode=BX-4417%20M3",
    );
  });

  it("add nothing when nothing is carried", () => {
    for (const nothing of [
      undefined,
      null,
      {},
      { barcode: null, back: null },
    ]) {
      expect(addHref(null, nothing)).toBe("/add");
      expect(draftHref("d1", null, nothing)).toBe("/add/d1");
      expect(byHandHref(null, nothing)).toBe("/inventory/new");
    }
  });

  it("send Back to the scanner in Put away only when the screens came from it", () => {
    expect(backTarget(carry, "/inventory")).toBe(SCAN_PUT_AWAY_HREF);
    expect(SCAN_PUT_AWAY_HREF).toBe("/scan?mode=put-away");
    expect(backTarget(null, "/inventory")).toBe("/inventory");
    expect(backTarget({ back: null }, "/places/7K2Q9X")).toBe("/places/7K2Q9X");
  });
});

describe("what an address carries", () => {
  it("keeps a barcode as barcodeKey writes it, and back only when it is scan", () => {
    expect(carryFromParams("5 012345 678924", "scan")).toEqual({
      barcode: "5012345678924",
      back: "scan",
    });
    expect(carryFromParams(["BX-4417-M3", "x"], "elsewhere")).toEqual({
      barcode: "BX-4417-M3",
      back: null,
    });
  });

  it("ignores a barcode that is refused, as an unknown place is ignored", () => {
    for (const text of [
      "7K2Q9X",
      "heat insert",
      "https://bindex.example.com/p",
      "ab",
      "",
      undefined,
    ]) {
      expect(carryFromParams(text, undefined)).toEqual({
        barcode: null,
        back: null,
      });
    }
  });

  it("says what the new item will do with it, and what the quantity means", () => {
    expect(carriedBarcodeSentence("5012345678924")).toBe(
      "The new item will remember the barcode 5012345678924. The quantity you save is what arrived, so do not add this packet again in Put away.",
    );
  });
});

import { describe, expect, it } from "vitest";
import type { ContentRow } from "@/server/services/locations";
import { barTitle, contentsText } from "./_view";

const step = (name: string) => ({ id: name, code: null, name, kind: "shelf" });

describe("barTitle", () => {
  it("names the place and where it is", () => {
    expect(
      barTitle({
        name: "Box 01",
        ancestors: [step("Office"), step("Shelf A")] as never,
      }),
    ).toBe("Box 01 · Office / Shelf A");
  });

  it("is the name alone at the top level", () => {
    expect(barTitle({ name: "Garage", ancestors: [] })).toBe("Garage");
  });
});

describe("contentsText", () => {
  const row = (
    itemId: string,
    locationId: string,
    state: ContentRow["state"],
  ) => ({ itemId, locationId, state }) as ContentRow;

  it("counts an item low and kept in two places once", () => {
    const rows = [
      row("nut", "a", "low"),
      row("nut", "b", "low"),
      row("bolt", "a", "ok"),
    ];
    expect(contentsText(rows)).toBe("2 items · 1 low");
  });

  it("counts an item that is out and kept in two places once", () => {
    const rows = [row("washer", "a", "out"), row("washer", "b", "out")];
    expect(contentsText(rows)).toBe("1 item · 1 out");
  });

  it("is Empty without rows and lists low before out", () => {
    expect(contentsText([])).toBe("Empty");
    expect(
      contentsText([
        row("a", "x", "low"),
        row("b", "x", "out"),
        row("c", "x", "ok"),
      ]),
    ).toBe("3 items · 1 low · 1 out");
  });
});

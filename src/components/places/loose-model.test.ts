import { describe, expect, it } from "vitest";
import {
  addTyped,
  controlsFor,
  dataState,
  editorRows,
  foundIndexes,
  hasLoose,
  type LooseCardData,
  type LooseState,
  looseState,
  overLimit,
  photoIsNewer,
  promoteHref,
  showsReadSentence,
  type Transient,
  tickedCount,
  tickedLines,
  toggleRow,
  type VisionState,
  visibleLines,
} from "./loose-model";

const idle: Transient = { kind: "idle" };

const empty: LooseCardData = {
  locationId: "11111111-1111-4111-8111-111111111111",
  lines: [],
  rev: 0,
  linesUpdatedAt: null,
  linesUpdatedOn: null,
  photo: null,
  suggestion: null,
  reading: null,
  editable: true,
};

const photo = (addedAt = "2026-11-03T10:05:00.000Z") => ({
  id: "22222222-2222-4222-8222-222222222222",
  url: "/media/22222222-2222-4222-8222-222222222222/full.jpg",
  thumbUrl: "/media/22222222-2222-4222-8222-222222222222/thumb.webp",
  width: 1200,
  height: 900,
  addedAt,
  addedOn: "3 Nov 2026",
});

const LINES = ["Power bank", "USB sticks", "SD cards"];

const withPhoto: LooseCardData = { ...empty, photo: photo() };
const withList: LooseCardData = {
  ...empty,
  lines: LINES,
  rev: 3,
  linesUpdatedAt: "2026-11-03T10:12:00.000Z",
  linesUpdatedOn: "3 Nov 2026",
};
const both: LooseCardData = { ...withList, photo: photo() };

const suggestion = (names: string[], note: "too_dark" | null = null) => ({
  names,
  note,
  photoId: "22222222-2222-4222-8222-222222222222",
  at: "2026-11-03T10:20:00.000Z",
  on: "3 Nov 2026",
});

describe("which of the twelve states the card is in (design/screens.md M23)", () => {
  const cases: [string, LooseState, LooseCardData, VisionState, Transient][] = [
    ["1 nothing yet", "nothing", empty, "on", idle],
    [
      "2 uploading",
      "uploading",
      empty,
      "on",
      { kind: "uploading", stage: "uploading", fraction: 0.4, preview: null },
    ],
    [
      "3 upload failed",
      "upload-failed",
      withPhoto,
      "on",
      {
        kind: "upload-failed",
        failure: { message: "x", retryable: true, duplicate: false },
      },
    ],
    ["4 photo only, a key", "photo-on", withPhoto, "on", idle],
    ["5 photo only, no key", "photo-off", withPhoto, "off", idle],
    [
      "6 photo only, no credit",
      "photo-no-credit",
      withPhoto,
      "no-credit",
      idle,
    ],
    [
      "7 reading (pressed here)",
      "reading",
      withPhoto,
      "on",
      { kind: "reading" },
    ],
    [
      "7 reading (the server holds a claim)",
      "reading",
      { ...withPhoto, reading: { startedAt: "2026-11-03T10:19:00.000Z" } },
      "on",
      idle,
    ],
    [
      "7 reading (another device, a 409)",
      "reading",
      withPhoto,
      "on",
      { kind: "read-elsewhere" },
    ],
    [
      "8 suggestion waiting",
      "suggestion",
      { ...withPhoto, suggestion: suggestion(["Power bank"]) },
      "on",
      idle,
    ],
    [
      "9 reading failed",
      "read-failed",
      withPhoto,
      "on",
      {
        kind: "read-failed",
        failure: { message: "x", credit: false, refusal: false },
      },
    ],
    ["10 list only", "list-only", withList, "on", idle],
    ["10 list only, no key", "list-only", withList, "off", idle],
    ["11 photo and list", "photo-and-list", both, "on", idle],
    ["11 photo and list, no key", "photo-and-list", both, "off", idle],
    [
      "12 archived with a photo and a list",
      "archived",
      { ...both, editable: false },
      "on",
      idle,
    ],
    [
      "12 archived and empty",
      "archived",
      { ...empty, editable: false },
      "off",
      idle,
    ],
  ];
  for (const [name, state, contents, vision, transient] of cases) {
    it(name, () => {
      expect(looseState(contents, vision, transient)).toBe(state);
    });
  }

  it("what the browser is doing wins over what the server holds, except for an archived place", () => {
    const failed: Transient = {
      kind: "read-failed",
      failure: { message: "x", credit: false, refusal: false },
    };
    expect(
      looseState({ ...both, suggestion: suggestion(["A"]) }, "on", failed),
    ).toBe("read-failed");
    expect(looseState({ ...both, editable: false }, "on", failed)).toBe(
      "archived",
    );
  });

  it("a suggestion waits over a list and a photo, and a running reading over a suggestion", () => {
    const waiting = { ...both, suggestion: suggestion(["A"]) };
    expect(dataState(waiting, "on")).toBe("suggestion");
    expect(
      dataState(
        { ...waiting, reading: { startedAt: "2026-11-03T10:19:00.000Z" } },
        "on",
      ),
    ).toBe("reading");
  });
});

describe("where the card goes: hasLoose", () => {
  it("is false only with no photo, no list, no suggestion and no reading", () => {
    expect(hasLoose(empty)).toBe(false);
    expect(hasLoose(withPhoto)).toBe(true);
    expect(hasLoose(withList)).toBe(true);
    expect(hasLoose({ ...empty, suggestion: suggestion([]) })).toBe(true);
    expect(hasLoose({ ...empty, reading: { startedAt: "x" } })).toBe(true);
  });
});

describe("what each state offers", () => {
  const ids = (state: LooseState, c: LooseCardData, v: VisionState) =>
    controlsFor(state, c, v).buttons.map((b) => `${b.id}:${b.variant}`);

  it("1: Take photo and Type a list, both secondary, and Choose a photo instead", () => {
    const controls = controlsFor("nothing", empty, "on");
    expect(controls.buttons.map((b) => b.id)).toEqual(["take", "type"]);
    expect(controls.buttons.every((b) => b.variant === "secondary")).toBe(true);
    expect(controls.links).toEqual(["choose"]);
  });

  it("4: Read the photo is the primary, Type a list secondary, Retake photo a link", () => {
    expect(ids("photo-on", withPhoto, "on")).toEqual([
      "read:primary",
      "type:secondary",
    ]);
    expect(controlsFor("photo-on", withPhoto, "on").links).toEqual(["retake"]);
  });

  it("5: with no key there is no Read button and Type a list is the primary", () => {
    expect(ids("photo-off", withPhoto, "off")).toEqual(["type:primary"]);
  });

  it("6: Type a list leads and Read the photo is secondary", () => {
    expect(ids("photo-no-credit", withPhoto, "no-credit")).toEqual([
      "type:primary",
      "read:secondary",
    ]);
  });

  it("7: the pressed button is busy and Type a list still works", () => {
    expect(ids("reading", withPhoto, "on")).toEqual([
      "reading:primary",
      "type:secondary",
    ]);
  });

  it("7 on a 409: Check again takes the pressed button's place", () => {
    const controls = controlsFor("reading", withPhoto, "on", {
      transient: { kind: "read-elsewhere" },
    });
    expect(controls.buttons.map((b) => b.id)).toEqual(["check-again", "type"]);
  });

  it("8: Review the suggestion is the primary with Dismiss; with no names Type a list leads", () => {
    const some = { ...withPhoto, suggestion: suggestion(["Power bank"]) };
    expect(ids("suggestion", some, "on")).toEqual([
      "review:primary",
      "dismiss:ghost",
    ]);
    const none = { ...withPhoto, suggestion: suggestion([]) };
    expect(ids("suggestion", none, "on")).toEqual([
      "type:primary",
      "dismiss:ghost",
    ]);
  });

  it("9: Read again and Type a list; a refusal offers only Type a list", () => {
    const failed: Transient = {
      kind: "read-failed",
      failure: { message: "x", credit: false, refusal: false },
    };
    expect(
      controlsFor("read-failed", withPhoto, "on", {
        transient: failed,
      }).buttons.map((b) => `${b.id}:${b.variant}`),
    ).toEqual(["read-again:secondary", "type:primary"]);
    const refused: Transient = {
      kind: "read-failed",
      failure: { message: "x", credit: false, refusal: true },
    };
    expect(
      controlsFor("read-failed", withPhoto, "on", {
        transient: refused,
      }).buttons.map((b) => b.id),
    ).toEqual(["type"]);
  });

  it("10: Edit list and Take photo, with Choose a photo instead", () => {
    const controls = controlsFor("list-only", withList, "on");
    expect(controls.buttons.map((b) => b.id)).toEqual(["edit", "take"]);
    expect(controls.links).toEqual(["choose"]);
  });

  it("11: Read is primary only when the photo is newer than the list and a key works", () => {
    const newer = { ...both, photo: photo("2026-11-04T09:00:00.000Z") };
    expect(ids("photo-and-list", newer, "on")).toEqual([
      "edit:secondary",
      "read:primary",
    ]);
    expect(ids("photo-and-list", both, "on")).toEqual([
      "edit:secondary",
      "read:secondary",
    ]);
    expect(ids("photo-and-list", newer, "no-credit")).toEqual([
      "edit:secondary",
      "read:secondary",
    ]);
  });

  it("11 with no key: no Read button", () => {
    expect(ids("photo-and-list", both, "off")).toEqual(["edit:secondary"]);
  });

  it("12: no buttons and no links", () => {
    expect(controlsFor("archived", { ...both, editable: false }, "on")).toEqual(
      {
        buttons: [],
        links: [],
      },
    );
  });

  it("has at most one primary in any state", () => {
    const states: [LooseState, LooseCardData, VisionState][] = [
      ["nothing", empty, "on"],
      ["photo-on", withPhoto, "on"],
      ["photo-off", withPhoto, "off"],
      ["photo-no-credit", withPhoto, "no-credit"],
      ["reading", withPhoto, "on"],
      ["suggestion", { ...withPhoto, suggestion: suggestion(["A"]) }, "on"],
      ["list-only", withList, "on"],
      [
        "photo-and-list",
        { ...both, photo: photo("2026-11-05T00:00:00.000Z") },
        "on",
      ],
    ];
    for (const [state, contents, vision] of states) {
      const primaries = controlsFor(state, contents, vision).buttons.filter(
        (b) => b.variant === "primary",
      );
      expect(primaries.length, state).toBeLessThanOrEqual(1);
    }
  });

  it("the bin card makes every button secondary", () => {
    const newer = { ...both, photo: photo("2026-11-04T09:00:00.000Z") };
    for (const [state, contents, vision] of [
      ["photo-on", withPhoto, "on"],
      ["photo-off", withPhoto, "off"],
      ["photo-and-list", newer, "on"],
    ] as [LooseState, LooseCardData, VisionState][]) {
      const buttons = controlsFor(state, contents, vision, {
        allSecondary: true,
      }).buttons;
      expect(
        buttons.some((b) => b.variant === "primary"),
        state,
      ).toBe(false);
    }
  });

  it("a card that leads its page makes Take photo the primary in the state nothing, and only there", () => {
    const lead = controlsFor("nothing", empty, "on", { lead: true });
    expect(lead.buttons.map((b) => `${b.id}:${b.variant}`)).toEqual([
      "take:primary",
      "type:secondary",
    ]);
    expect(lead.links).toEqual(["choose"]);
    // Every other state is what it was.
    expect(
      controlsFor("photo-on", withPhoto, "on", { lead: true }).buttons.map(
        (b) => `${b.id}:${b.variant}`,
      ),
    ).toEqual(["read:primary", "type:secondary"]);
    expect(
      controlsFor("list-only", withList, "on", { lead: true }).buttons.map(
        (b) => b.variant,
      ),
    ).toEqual(["secondary", "secondary"]);
  });

  it("allSecondary (what a quiet card passes) wins over lead: no state has a primary", () => {
    const newer = { ...both, photo: photo("2026-11-04T09:00:00.000Z") };
    for (const [state, contents, vision] of [
      ["nothing", empty, "on"],
      ["photo-on", withPhoto, "on"],
      ["photo-off", withPhoto, "off"],
      ["photo-and-list", newer, "on"],
    ] as [LooseState, LooseCardData, VisionState][]) {
      const buttons = controlsFor(state, contents, vision, {
        allSecondary: true,
        lead: true,
      }).buttons;
      expect(
        buttons.some((b) => b.variant === "primary"),
        state,
      ).toBe(false);
    }
  });

  it("an upload in progress shows the buttons of the state underneath", () => {
    expect(
      controlsFor("uploading", withPhoto, "on").buttons.map((b) => b.id),
    ).toEqual(["read", "type"]);
  });

  it("a failed upload offers Try again and Cancel, or only Cancel for a refused photo", () => {
    const retry: Transient = {
      kind: "upload-failed",
      failure: { message: "x", retryable: true, duplicate: false },
    };
    expect(
      controlsFor("upload-failed", empty, "on", {
        transient: retry,
      }).buttons.map((b) => `${b.id}:${b.variant}`),
    ).toEqual(["try-again:secondary", "cancel:ghost"]);
    const duplicate: Transient = {
      kind: "upload-failed",
      failure: { message: "x", retryable: false, duplicate: true },
    };
    expect(
      controlsFor("upload-failed", empty, "on", {
        transient: duplicate,
      }).buttons.map((b) => b.id),
    ).toEqual(["cancel"]);
  });

  it("the sentence about Anthropic goes with the Read buttons and with no others", () => {
    expect(showsReadSentence(controlsFor("photo-on", withPhoto, "on"))).toBe(
      true,
    );
    expect(
      showsReadSentence(controlsFor("photo-no-credit", withPhoto, "no-credit")),
    ).toBe(true);
    expect(showsReadSentence(controlsFor("photo-off", withPhoto, "off"))).toBe(
      false,
    );
    expect(showsReadSentence(controlsFor("list-only", withList, "on"))).toBe(
      false,
    );
  });
});

describe("photoIsNewer", () => {
  it("compares the photo's date to the list's last save", () => {
    expect(photoIsNewer(both)).toBe(false);
    expect(
      photoIsNewer({ ...both, photo: photo("2026-11-04T09:00:00.000Z") }),
    ).toBe(true);
    expect(photoIsNewer(withPhoto)).toBe(true);
    expect(photoIsNewer(withList)).toBe(false);
  });
});

describe("the list's rows", () => {
  const fourteen = Array.from({ length: 14 }, (_, i) => `Thing ${i + 1}`);

  it("shows the first 8 and holds the rest behind Show all", () => {
    expect(visibleLines(fourteen, false)).toEqual({
      shown: fourteen.slice(0, 8),
      hidden: 6,
    });
    expect(visibleLines(fourteen, true).hidden).toBe(0);
    expect(visibleLines(fourteen.slice(0, 8), false).hidden).toBe(0);
  });

  it("marks the lines a search found, and none without a query", () => {
    expect(foundIndexes(LINES, "power bank")).toEqual([true, false, false]);
    expect(foundIndexes(LINES, "powerbank")).toEqual([true, false, false]);
    expect(foundIndexes(LINES, "")).toEqual([false, false, false]);
    expect(foundIndexes(LINES, undefined)).toEqual([false, false, false]);
  });
});

describe("Make it an item: the by-hand form's address", () => {
  it("is a tool of 1 for a line with no count", () => {
    expect(promoteHref("B4K9QX", "Power bank")).toBe(
      "/inventory/new?kind=tool&place=B4K9QX&name=Power%20bank&loose=Power%20bank",
    );
  });

  it("is a part with its count for a trailing count, and keeps the line as it is in `loose`", () => {
    expect(promoteHref("B4K9QX", "USB sticks ×6")).toBe(
      "/inventory/new?kind=part&place=B4K9QX&name=USB%20sticks&qty=6&loose=USB%20sticks%20%C3%976",
    );
  });

  it("does not read a size as a count", () => {
    expect(promoteHref("B4K9QX", "Screws M3 x 8")).toContain("kind=tool");
    expect(promoteHref("B4K9QX", "3D pen")).toContain("kind=tool");
  });
});

describe("the checklist's rows (editorRows)", () => {
  it("with no suggestion: the saved lines in order, all ticked, no caption", () => {
    expect(editorRows(LINES, null)).toEqual([
      { key: "power bank", text: "Power bank", ticked: true, caption: null },
      { key: "usb sticks", text: "USB sticks", ticked: true, caption: null },
      { key: "sd cards", text: "SD cards", ticked: true, caption: null },
    ]);
  });

  it("with a suggestion: saved lines first, then its new names; captions say which is which", () => {
    const rows = editorRows(["Power bank", "Hand cream"], {
      names: ["USB sticks", "power bank", "Card reader"],
    });
    expect(rows.map((r) => [r.text, r.caption, r.ticked])).toEqual([
      ["Power bank", null, true], // named by the suggestion too: no caption
      ["Hand cream", "Not seen in the photo", true],
      ["USB sticks", "New", true],
      ["Card reader", "New", true],
    ]);
  });

  it("compares names by looseKey: a repeated name is one row", () => {
    const rows = editorRows([], {
      names: ["SD card", "sd  CARD", "Card reader"],
    });
    expect(rows.map((r) => r.text)).toEqual(["SD card", "Card reader"]);
  });

  it("a suggestion with no names still marks every saved line 'Not seen in the photo'", () => {
    expect(editorRows(["A"], { names: [] })[0]?.caption).toBe(
      "Not seen in the photo",
    );
  });

  it("toggling a row leaves the others; ticked lines keep the order", () => {
    const rows = toggleRow(editorRows(LINES, null), "usb sticks");
    expect(tickedLines(rows)).toEqual(["Power bank", "SD cards"]);
    expect(tickedCount(rows)).toBe(2);
  });
});

describe("Add a thing (addTyped)", () => {
  it("splits on commas and new lines and adds the names ticked and captioned Typed", () => {
    const result = addTyped([], "Power bank, USB sticks\nSD cards");
    expect(result.rows.map((r) => [r.text, r.caption, r.ticked])).toEqual([
      ["Power bank", "Typed", true],
      ["USB sticks", "Typed", true],
      ["SD cards", "Typed", true],
    ]);
    expect(result.already).toBe(false);
  });

  it("a name equal to a row ticks that row instead of adding it twice", () => {
    const rows = toggleRow(editorRows(["Power bank"], null), "power bank");
    const result = addTyped(rows, "power BANK");
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]?.ticked).toBe(true);
    expect(result.already).toBe(true);
  });

  it("Power bank, USB sticks, usb sticks gives two rows and says Already", () => {
    const result = addTyped([], "Power bank, USB sticks, usb sticks");
    expect(result.rows.map((r) => r.text)).toEqual([
      "Power bank",
      "USB sticks",
    ]);
    expect(result.already).toBe(true);
  });

  it("adds nothing past 50 ticked rows and says so", () => {
    const fifty = Array.from({ length: 50 }, (_, i) => `Thing ${i + 1}`);
    const result = addTyped(editorRows(fifty, null), "One more");
    expect(result.rows).toHaveLength(50);
    expect(result.full).toBe(true);
  });

  it("takes a pasted list longer than 400 characters whole, name by name, up to 50", () => {
    const pasted = Array.from({ length: 60 }, (_, i) => `Thing ${i + 1}`).join(
      ", ",
    );
    expect(pasted.length).toBeGreaterThan(400);
    const result = addTyped([], pasted);
    expect(result.rows).toHaveLength(50);
    expect(result.rows[49]?.text).toBe("Thing 50");
    expect(result.full).toBe(true);
  });

  it("leaves out a name over 80 characters and reports it", () => {
    const long = "x".repeat(81);
    const result = addTyped([], `Short, ${long}`);
    expect(result.rows.map((r) => r.text)).toEqual(["Short"]);
    expect(result.tooLong).toBe(long);
  });
});

describe("the 50 line limit", () => {
  const sixtyFive = Array.from({ length: 65 }, (_, i) => `Thing ${i + 1}`);

  it("counts how many ticked rows are over, so Save list can say 'Untick 15'", () => {
    const rows = editorRows(sixtyFive, null);
    expect(overLimit(rows)).toBe(15);
    expect(overLimit(editorRows(sixtyFive.slice(0, 50), null))).toBe(0);
  });

  it("unticking brings it back under", () => {
    let rows = editorRows(sixtyFive, null);
    for (const row of rows.slice(0, 15)) rows = toggleRow(rows, row.key);
    expect(overLimit(rows)).toBe(0);
    expect(tickedCount(rows)).toBe(50);
  });
});

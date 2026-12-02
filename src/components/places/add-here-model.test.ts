import { describe, expect, it } from "vitest";
import { plainActionKeys } from "@/app/(app)/places/_view";
import {
  ADD_HERE,
  ADD_HERE_GROUP,
  ADD_ROW_ORDER,
  ADD_ROW_WORDS,
  type AddRow,
  type AddRowKey,
  type ArchivedPlace,
  addHereBlock,
  addHerePage,
  addHereRows,
  addHereVariant,
  addKeysOf,
  addRowGroups,
  addSheetTitle,
  afterDialogClose,
  archivedAddWords,
  archivedCheckWords,
  BLOCKED_HINTS,
  BLOCKED_LABEL,
  barShown,
  checkStartHref,
  focusAfterClose,
  nextPlaceActions,
  openArchivedLabel,
  PLACE_ACTIONS_START,
  type PlaceActionsState,
  pressedByTouch,
  SHOW_UNARCHIVE,
  tapTooSoon,
} from "./add-here-model";
import { keepTogether } from "./model";

const plain = (
  kind: string,
  extra: Partial<Parameters<typeof plainActionKeys>[0]> = {},
) =>
  plainActionKeys({
    kind,
    archived: false,
    bin: false,
    canAddGrid: false,
    ...extra,
  });

/** The sheet as the person reads it: caption headings and row names, in order. */
function sheetOf(keys: readonly AddRowKey[], code = "BQQW6D") {
  const rows = addHereRows({ keys, code });
  return addRowGroups(rows).flatMap((group) => [
    ...(group.caption ? [`# ${group.name}`] : []),
    ...group.rows.map((row) => row.label),
  ]);
}

const kinds = {
  room: addKeysOf(plain("room")),
  cabinet: addKeysOf(plain("cabinet")),
  shelf: addKeysOf(plain("shelf", { canAddGrid: true })),
  other: addKeysOf(plain("other", { canAddGrid: true })),
  drawerNoGrid: addKeysOf(plain("drawer", { canAddGrid: true })),
  gridlessBox: addKeysOf(plain("box")),
  shelfArchived: addKeysOf(plain("shelf", { archived: true })),
  roomArchived: addKeysOf(plain("room", { archived: true })),
  bin: addKeysOf(plain("box", { bin: true })),
  binArchived: addKeysOf(plain("box", { bin: true, archived: true })),
  storageBox: addKeysOf(plain("storage_box")),
  storageBoxArchived: addKeysOf(plain("storage_box", { archived: true })),
  bag: addKeysOf(plain("bag")),
  griddedDrawer: ["add-part", "add-tool", "add-place"] as AddRowKey[],
  organiserBox: ["add-run", "put-here"] as AddRowKey[],
};

describe("the Add sheet's rows, by kind of place (design-spec amendment 50, section 4.3)", () => {
  it("a room and a cabinet take Part, Tool, Place inside and Organiser box", () => {
    for (const keys of [kinds.room, kinds.cabinet]) {
      expect(sheetOf(keys)).toEqual([
        "# Items",
        "Part",
        "Tool",
        "# Places",
        "Place inside",
        "Organiser box",
      ]);
    }
  });

  it("a shelf or other place with no grid adds Grid", () => {
    for (const keys of [kinds.shelf, kinds.other]) {
      expect(sheetOf(keys)).toEqual([
        "# Items",
        "Part",
        "Tool",
        "# Places",
        "Place inside",
        "Organiser box",
        "Grid",
      ]);
    }
  });

  it("a drawer with no grid has Place inside and Grid, and no Organiser box", () => {
    expect(sheetOf(kinds.drawerNoGrid)).toEqual([
      "# Items",
      "Part",
      "Tool",
      "# Places",
      "Place inside",
      "Grid",
    ]);
  });

  it("a box with no grid that is not a bin has what a room has", () => {
    expect(sheetOf(kinds.gridlessBox)).toEqual(sheetOf(kinds.room));
  });

  it("an archived shelf has no Grid; an archived room is unchanged (the page, not the rows, says nothing can be added)", () => {
    expect(sheetOf(kinds.shelfArchived)).toEqual(sheetOf(kinds.room));
    expect(sheetOf(kinds.roomArchived)).toEqual(sheetOf(kinds.room));
  });

  it("a drawer, shelf or other place with a grid has Part, Tool and Place inside", () => {
    expect(sheetOf(kinds.griddedDrawer)).toEqual([
      "# Items",
      "Part",
      "Tool",
      "# Places",
      "Place inside",
    ]);
  });

  it("a bin and a bag have Part and Tool, with no captions", () => {
    for (const keys of [kinds.bin, kinds.binArchived, kinds.bag]) {
      expect(sheetOf(keys)).toEqual(["Part", "Tool"]);
    }
  });

  it("a storage box has Part, Tool and Bags; archived, no Bags and no captions", () => {
    expect(sheetOf(kinds.storageBox)).toEqual([
      "# Items",
      "Part",
      "Tool",
      "# Places",
      "Bags",
    ]);
    expect(sheetOf(kinds.storageBoxArchived)).toEqual(["Part", "Tool"]);
  });

  it("an organiser box has Run of sizes and Something in the chosen compartment, with no captions", () => {
    const rows = addHereRows({
      keys: kinds.organiserBox,
      code: "BQQW6D",
      compartment: { name: "B2" },
      compartments: 24,
    });
    expect(rows.map((row) => row.label)).toEqual([
      "Run of sizes",
      "Something in B2",
    ]);
    expect(addRowGroups(rows).map((group) => group.caption)).toEqual([false]);
  });

  it("every key of the sheet comes from plainActionKeys, none from the row of three", () => {
    for (const keys of Object.values(kinds)) {
      for (const key of keys) expect(ADD_ROW_ORDER).toContain(key);
    }
    expect(addKeysOf(["check", "print", "edit"])).toEqual([]);
    expect(addKeysOf(["edit", "add-grid", "check", "add-part"])).toEqual([
      "add-part",
      "add-grid",
    ]);
  });
});

describe("a row's words, icon, group and what a press does", () => {
  const all = addHereRows({
    keys: [...ADD_ROW_ORDER],
    code: "BQQW6D",
    compartment: { name: "B2" },
    compartments: 24,
  });
  const byKey = Object.fromEntries(all.map((row) => [row.key, row]));

  it("lists every row in the sheet's order", () => {
    expect(all.map((row) => row.key)).toEqual([...ADD_ROW_ORDER]);
    expect(
      addHereRows({ keys: ["add-grid", "add-part"], code: "X" }).map(
        (row) => row.key,
      ),
    ).toEqual(["add-part", "add-grid"]);
  });

  it("has the words of the manual: a noun and a few words", () => {
    expect(
      all.map((row) => [row.label, row.hint, row.icon, row.group]),
    ).toEqual([
      ["Part", "Screws, nuts and other parts you count", "package", "items"],
      ["Tool", "A tool that lives here", "wrench", "items"],
      [
        "Run of sizes",
        "Several sizes of one part, one to a compartment",
        "list-plus",
        "items",
      ],
      [
        "Something in B2",
        "Find an item, or add a new one there",
        "package",
        "items",
      ],
      [
        "Place inside",
        "A shelf, drawer or other place in this one",
        "map-pin",
        "places",
      ],
      ["Organiser box", "A box with compartments", "layout-grid", "places"],
      [
        "Grid",
        "A Gridfinity baseplate that bins stand on",
        "layout-grid",
        "places",
      ],
      [
        "Bags",
        "Numbered bags, each with a label of its own",
        "shopping-bag",
        "places",
      ],
    ]);
  });

  it("makes Part, Tool and Run of sizes links, and every other row a sheet", () => {
    expect(byKey["add-part"]?.href).toBe(
      "/inventory/new?kind=part&place=BQQW6D",
    );
    expect(byKey["add-tool"]?.href).toBe(
      "/inventory/new?kind=tool&place=BQQW6D",
    );
    expect(byKey["add-run"]?.href).toBe("/inventory/run?place=BQQW6D");
    expect(all.filter((row) => row.href).map((row) => row.key)).toEqual([
      "add-part",
      "add-tool",
      "add-run",
    ]);
    expect(byKey["put-here"]?.sheet).toBe("put-here");
    expect(byKey["add-place"]?.sheet).toBe("add-place");
    expect(byKey["add-box"]?.sheet).toBe("add-box");
    expect(byKey["add-grid"]?.sheet).toBe("add-grid");
    expect(byKey["add-bags"]?.sheet).toBe("add-bags");
    expect(all.some((row) => row.blocked)).toBe(false);
    for (const row of all) {
      expect(Boolean(row.href) !== Boolean(row.sheet)).toBe(true);
    }
  });

  it("encodes a code that needs it, and an id stands in when a place has no code", () => {
    const [part, tool] = addHereRows({
      keys: ["add-part", "add-tool"],
      code: "7d1f 3a/9",
    });
    expect(part?.href).toBe("/inventory/new?kind=part&place=7d1f%203a%2F9");
    expect(tool?.href).toBe("/inventory/new?kind=tool&place=7d1f%203a%2F9");
    const [run] = addHereRows({ keys: ["add-run"], code: "7d1f 3a/9" });
    expect(run?.href).toBe("/inventory/run?place=7d1f+3a%2F9");
  });

  it("Something in: a chosen compartment, none chosen, and a box with no compartments", () => {
    const keys: AddRowKey[] = ["put-here"];
    expect(
      addHereRows({
        keys,
        code: "X",
        compartment: { name: "B2" },
        compartments: 24,
      }),
    ).toEqual([
      {
        key: "put-here",
        label: "Something in B2",
        hint: "Find an item, or add a new one there",
        icon: "package",
        group: "items",
        sheet: "put-here",
      },
    ]);
    expect(addHereRows({ keys, code: "X", compartments: 24 })).toEqual([
      {
        key: "put-here",
        label: "Something in one compartment",
        hint: "Tap its compartment on the map first",
        icon: "package",
        group: "items",
        blocked: "map",
      },
    ]);
    expect(addHereRows({ keys, code: "X" })[0]?.blocked).toBe("map");
    expect(
      addHereRows({ keys, code: "X", compartment: null, compartments: 0 }),
    ).toEqual([
      {
        key: "put-here",
        label: "Something in one compartment",
        hint: "Add compartments first: Edit the box",
        icon: "package",
        group: "items",
        blocked: "edit",
      },
    ]);
  });

  it("passes a merged compartment's name through as given", () => {
    const name = keepTogether("A3-B4");
    expect(name).toBe("A3‑B4");
    const [row] = addHereRows({
      keys: ["put-here"],
      code: "X",
      compartment: { name },
      compartments: 24,
    });
    expect(row?.label).toBe("Something in A3‑B4");
  });

  it("writes no word of its own: every row has its label and hint from the constants", () => {
    const rows: AddRow[] = [
      ...all,
      ...addHereRows({ keys: ["put-here"], code: "X", compartments: 24 }),
      ...addHereRows({ keys: ["put-here"], code: "X", compartments: 0 }),
    ];
    for (const row of rows) {
      if (row.key === "put-here") {
        if (row.blocked) {
          expect(row.label).toBe(BLOCKED_LABEL);
          expect(row.hint).toBe(BLOCKED_HINTS[row.blocked]);
        } else {
          expect(row.label).toBe(`${ADD_ROW_WORDS["put-here"].label} B2`);
          expect(row.hint).toBe(ADD_ROW_WORDS["put-here"].hint);
        }
      } else {
        expect(row.label).toBe(ADD_ROW_WORDS[row.key].label);
        expect(row.hint).toBe(ADD_ROW_WORDS[row.key].hint);
      }
    }
  });
});

describe("the words", () => {
  it("has a table with exactly the keys of the order, and the manual's words", () => {
    expect(Object.keys(ADD_ROW_WORDS).sort()).toEqual(
      [...ADD_ROW_ORDER].sort(),
    );
    expect(BLOCKED_LABEL).toBe("Something in one compartment");
    expect(BLOCKED_HINTS).toEqual({
      map: "Tap its compartment on the map first",
      edit: "Add compartments first: Edit the box",
    });
    expect(ADD_HERE).toBe("Add here");
    expect(ADD_HERE_GROUP).toBe("Add to this place");
    expect(addSheetTitle("Wall rack")).toBe("Add to Wall rack");
  });

  it("keeps hints in sentence case with no full stop, and no Add verb in a noun (the title says Add to)", () => {
    const hints = [
      ...Object.values(ADD_ROW_WORDS).map((words) => words.hint),
      ...Object.values(BLOCKED_HINTS),
    ];
    for (const hint of hints) {
      expect(hint).toMatch(/^[A-Z]/);
      expect(hint).not.toMatch(/\.$/);
    }
    for (const label of [
      ...Object.values(ADD_ROW_WORDS).map((words) => words.label),
      BLOCKED_LABEL,
    ]) {
      expect(label).not.toMatch(/\bAdd\b/);
    }
  });
});

describe("the sheet's groups", () => {
  const row = (key: AddRowKey) => addHereRows({ keys: [key], code: "X" })[0];

  it("show a caption on each group only when both are there", () => {
    const both = addRowGroups(
      [row("add-part"), row("add-place")].filter(isRow),
    );
    expect(both.map((g) => [g.name, g.caption, g.rows.length])).toEqual([
      ["Items", true, 1],
      ["Places", true, 1],
    ]);
  });

  it("leave an empty group out, and its caption with it", () => {
    expect(
      addRowGroups([row("add-part"), row("add-tool")].filter(isRow)).map(
        (g) => [g.name, g.caption],
      ),
    ).toEqual([["Items", false]]);
    expect(
      addRowGroups([row("add-bags")].filter(isRow)).map((g) => [
        g.name,
        g.caption,
      ]),
    ).toEqual([["Places", false]]);
    expect(addRowGroups([])).toEqual([]);
  });
});

function isRow(row: AddRow | undefined): row is AddRow {
  return row !== undefined;
}

describe("the variant of Add here", () => {
  it("is primary unless the page's own empty state holds the primary", () => {
    expect(
      addHereVariant({ bagCardLeads: false, emptyBoxAddsBags: false }),
    ).toBe("primary");
    expect(
      addHereVariant({ bagCardLeads: true, emptyBoxAddsBags: false }),
    ).toBe("secondary");
    expect(
      addHereVariant({ bagCardLeads: false, emptyBoxAddsBags: true }),
    ).toBe("secondary");
    expect(addHereVariant({ bagCardLeads: true, emptyBoxAddsBags: true })).toBe(
      "secondary",
    );
  });

  it("is secondary on an archived place, whatever else is true (design-spec amendment 50, D24)", () => {
    const page = { bagCardLeads: false, emptyBoxAddsBags: false };
    expect(addHereVariant({ ...page, archivedName: "Crate" })).toBe(
      "secondary",
    );
    expect(addHereVariant({ ...page, archivedName: null })).toBe("primary");
    expect(addHereVariant({ ...page, archivedName: undefined })).toBe(
      "primary",
    );
  });
});

describe("an archived place can take nothing, and says so (D24)", () => {
  const keys = kinds.shelf;
  const own: ArchivedPlace = { name: "Crate", own: true, code: "BQQW6D" };
  const above: ArchivedPlace = { name: "Crate", own: false, code: "CRATE7" };

  it("has no rows at all, so no add address can be linked, and keeps its button", () => {
    const page = addHerePage({ keys, code: "BQQW6D", archived: own });
    expect(page.rows).toEqual([]);
    expect(page.shown).toBe(true);
    expect(page.variant).toBe("secondary");
    expect(page.blocked).toEqual({
      archivedName: "Crate",
      warning:
        "Crate is archived, so nothing can be added here. Unarchive it first.",
      checkWarning:
        "Crate is archived, so its stock cannot be checked. Unarchive it first.",
      show: "Show Unarchive",
      open: null,
    });
  });

  it("names the nearest archived place, which is not always the page's own", () => {
    const page = addHerePage({
      keys: kinds.bag,
      code: "X",
      archived: { name: "Box 07", own: false, code: "BOX07X" },
    });
    expect(page.blocked?.warning).toBe(
      "Box 07 is archived, so nothing can be added here. Unarchive it first.",
    );
  });

  it("on the archived place's own page offers Show Unarchive, and no link (D24a)", () => {
    const block = addHereBlock(own);
    expect(block?.show).toBe("Show Unarchive");
    expect(block?.open).toBeNull();
  });

  it("on a place inside an archived place offers a link to the archived place instead, never both (D24a)", () => {
    const block = addHereBlock(above);
    expect(block?.show).toBeNull();
    expect(block?.open).toEqual({
      href: "/places/CRATE7",
      label: "Open Crate",
    });
    expect(openArchivedLabel("Box 07")).toBe("Open Box 07");
    // The sentence is the same in both cases.
    expect(block?.warning).toBe(addHereBlock(own)?.warning);
    expect(block?.checkWarning).toBe(addHereBlock(own)?.checkWarning);
  });

  it("encodes a code that needs it in the link", () => {
    expect(
      addHereBlock({ name: "A", own: false, code: "a b/c" })?.open?.href,
    ).toBe("/places/a%20b%2Fc");
  });

  it("holds for every kind of place, including an organiser box and a bag whose card leads", () => {
    for (const k of Object.values(kinds)) {
      for (const archived of [own, above]) {
        const page = addHerePage({
          keys: k,
          code: "X",
          compartment: { name: "B2" },
          compartments: 24,
          bagCardLeads: true,
          archived,
        });
        expect(page.rows).toEqual([]);
        expect(page.blocked).not.toBeNull();
        expect(page.variant).toBe("secondary");
      }
    }
  });

  it("is an ordinary page when nothing is archived", () => {
    const page = addHerePage({ keys, code: "BQQW6D" });
    expect(page.blocked).toBeNull();
    expect(page.rows).toHaveLength(keys.length);
    expect(page.variant).toBe("primary");
    expect(page.shown).toBe(true);
    expect(addHerePage({ keys, code: "X", archived: null }).blocked).toBeNull();
    expect(
      addHerePage({ keys, code: "X", archived: { ...own, name: "" } }).blocked,
    ).toBeNull();
  });

  it("draws no button that opens nothing: no keys and nothing archived is not shown", () => {
    const page = addHerePage({ keys: [], code: "X" });
    expect(page.rows).toEqual([]);
    expect(page.shown).toBe(false);
  });

  it("carries the page's variant for a bag whose card leads and a storage box with no bags", () => {
    expect(
      addHerePage({ keys: kinds.bag, code: "X", bagCardLeads: true }).variant,
    ).toBe("secondary");
    expect(
      addHerePage({ keys: kinds.storageBox, code: "X", emptyBoxAddsBags: true })
        .variant,
    ).toBe("secondary");
  });

  it("has the words of the answers file, for the sheet and for the Check dialog", () => {
    expect(archivedAddWords("Crate")).toBe(
      "Crate is archived, so nothing can be added here. Unarchive it first.",
    );
    expect(archivedCheckWords("Crate")).toBe(
      "Crate is archived, so its stock cannot be checked. Unarchive it first.",
    );
    expect(SHOW_UNARCHIVE).toBe("Show Unarchive");
  });
});

describe("the state the page keeps", () => {
  const start = PLACE_ACTIONS_START;

  it("starts with everything closed", () => {
    expect(start).toEqual({ add: false, sheet: null, editing: false });
    expect(barShown(start)).toBe(true);
  });

  it("opens and closes the Add sheet", () => {
    const open = nextPlaceActions(start, { type: "open-add" });
    expect(open).toEqual({ add: true, sheet: null, editing: false });
    expect(nextPlaceActions(open, { type: "close-add" })).toEqual(start);
    expect(nextPlaceActions(start, { type: "close-add" })).toBe(start);
  });

  it("a sub-sheet that opens closes the Add sheet: never two sheets", () => {
    const open: PlaceActionsState = { ...start, add: true };
    expect(
      nextPlaceActions(open, { type: "open-sheet", sheet: "add-grid" }),
    ).toEqual({ add: false, sheet: "add-grid", editing: false });
  });

  it("closing another sheet changes nothing; closing its own clears it", () => {
    const open = nextPlaceActions(start, {
      type: "open-sheet",
      sheet: "add-place",
    });
    expect(
      nextPlaceActions(open, { type: "close-sheet", sheet: "add-box" }),
    ).toBe(open);
    expect(
      nextPlaceActions(open, { type: "close-sheet", sheet: "add-place" }),
    ).toEqual(start);
  });

  it("the Add sheet does not open over a sub-sheet", () => {
    const open = nextPlaceActions(start, {
      type: "open-sheet",
      sheet: "put-here",
    });
    expect(nextPlaceActions(open, { type: "open-add" })).toBe(open);
  });

  it("opening the Edit panel closes both sheets and hides the bar; closing it brings the bar back", () => {
    const busy: PlaceActionsState = {
      add: true,
      sheet: "add-bags",
      editing: false,
    };
    const editing = nextPlaceActions(busy, {
      type: "set-editing",
      editing: true,
    });
    expect(editing).toEqual({ add: false, sheet: null, editing: true });
    expect(barShown(editing)).toBe(false);
    const done = nextPlaceActions(editing, {
      type: "set-editing",
      editing: false,
    });
    expect(done).toEqual(start);
    expect(barShown(done)).toBe(true);
  });
});

describe("handing over from the Add sheet to the next", () => {
  it("runs the next step after the dialog's own close listeners, not before and not twice", () => {
    const dialog = new EventTarget();
    const order: string[] = [];
    // The shell's listener is there from the start: it gives focus back to "Add here".
    dialog.addEventListener("close", () => order.push("shell restores focus"));
    afterDialogClose(
      dialog,
      () => order.push("add sheet closes"),
      () => order.push("next sheet opens"),
    );
    expect(order).toEqual(["add sheet closes"]);
    dialog.dispatchEvent(new Event("close"));
    expect(order).toEqual([
      "add sheet closes",
      "shell restores focus",
      "next sheet opens",
    ]);
    dialog.dispatchEvent(new Event("close"));
    expect(order.filter((step) => step === "next sheet opens")).toHaveLength(1);
  });
});

describe("where focus goes when the Add sheet, or a sheet it handed over to, closes", () => {
  /** An element of the page: whether it is in the document and whether it is drawn. */
  const el = (name: string, isConnected = true, visible = true) => ({
    element: { name, isConnected },
    visible,
  });

  it("is the opener while it is in the document and drawn, even with another Add here in view", () => {
    const opener = el("bar button");
    expect(
      focusAfterClose({
        opener,
        addHere: [opener, el("header button")],
      }),
    ).toBe(opener.element);
    // A card's button that opened the sheet (a blocked place) is the opener as well.
    const card = el("Put something here");
    expect(
      focusAfterClose({ opener: card, addHere: [el("header button")] }),
    ).toBe(card.element);
  });

  it("is the Add here in view when the opener has left the document (the page was drawn again)", () => {
    const bar = el("new bar button");
    // Below 1024 px the header's button is not drawn, and from 1024 px the bar's is not.
    expect(
      focusAfterClose({
        opener: el("old bar button", false),
        addHere: [bar, el("new header button", true, false)],
      }),
    ).toBe(bar.element);
    const header = el("new header button");
    expect(
      focusAfterClose({
        opener: el("old header button", false),
        addHere: [el("new bar button", true, false), header],
      }),
    ).toBe(header.element);
  });

  it("is the Add here in view when the opener is in the document but no longer drawn (the window was resized across 1024 px)", () => {
    const header = el("header button");
    expect(
      focusAfterClose({
        opener: el("bar button", true, false),
        addHere: [el("bar button", true, false), header],
      }),
    ).toBe(header.element);
  });

  it("is the Add here in view where a card's button opened the sheet and is gone", () => {
    const bar = el("bar button");
    expect(
      focusAfterClose({
        opener: el("Put something here", false),
        addHere: [bar],
      }),
    ).toBe(bar.element);
  });

  it("skips an Add here that has left the document", () => {
    const header = el("header button");
    expect(
      focusAfterClose({
        opener: el("old bar button", false),
        addHere: [el("a button that left", false), header],
      }),
    ).toBe(header.element);
  });

  it("is an Add here in view when nothing was remembered as the opener", () => {
    const bar = el("bar button");
    expect(focusAfterClose({ opener: null, addHere: [bar] })).toBe(bar.element);
  });

  it("is nothing when the opener is gone and no Add here is in view: focus is left to the shell", () => {
    const gone = el("old bar button", false);
    expect(
      focusAfterClose({
        opener: gone,
        addHere: [el("hidden button", true, false)],
      }),
    ).toBeNull();
    expect(focusAfterClose({ opener: gone, addHere: [] })).toBeNull();
    expect(focusAfterClose({ opener: null, addHere: [] })).toBeNull();
    // In the document but not drawn, and nothing else: nothing to focus either.
    expect(
      focusAfterClose({ opener: el("bar button", true, false), addHere: [] }),
    ).toBeNull();
  });
});

describe("the address that starts a check (an archived page carries none)", () => {
  it("is the start of a check for this place on a live page, and nothing where the page is blocked", () => {
    expect(checkStartHref("BQQW6D", null)).toBe("/check/start?place=BQQW6D");
    expect(checkStartHref("A B", null)).toBe("/check/start?place=A%20B");
    const own = addHereBlock({ name: "Crate", own: true, code: "BQQW6D" });
    const above = addHereBlock({ name: "Crate", own: false, code: "CRATE7" });
    expect(checkStartHref("BQQW6D", own)).toBeNull();
    expect(checkStartHref("BQQW6D", above)).toBeNull();
  });
});

describe("a second tap on the place where the Add here button was", () => {
  it("is ignored when a finger lands within 350 ms of the sheet opening, and only then", () => {
    const opened = 1000;
    expect(tapTooSoon({ openedAt: opened, at: 1060, touch: true })).toBe(true);
    expect(tapTooSoon({ openedAt: opened, at: 1150, touch: true })).toBe(true);
    expect(tapTooSoon({ openedAt: opened, at: 1300, touch: true })).toBe(true);
    expect(tapTooSoon({ openedAt: opened, at: 1349, touch: true })).toBe(true);
    expect(tapTooSoon({ openedAt: opened, at: 1350, touch: true })).toBe(false);
    expect(tapTooSoon({ openedAt: opened, at: 2000, touch: true })).toBe(false);
  });

  it("never ignores a press that is not a touch (keyboard, mouse) or a sheet that has no opening time", () => {
    expect(tapTooSoon({ openedAt: 1000, at: 1100, touch: false })).toBe(false);
    expect(tapTooSoon({ openedAt: null, at: 1100, touch: true })).toBe(false);
  });
});

describe("whether a press came from a finger", () => {
  const press = (
    downType: string | null,
    clickType: string | undefined,
    detail = 1,
    coarse = false,
  ) => pressedByTouch({ downType, clickType, detail, coarse });

  it("is decided by the pointerdown that began the press, so a click that says mouse after a touch (the installed WebKit) is a touch", () => {
    expect(press("touch", "mouse")).toBe(true);
    expect(press("touch", "touch")).toBe(true);
    expect(press("touch", undefined)).toBe(true);
    expect(press("pen", "mouse")).toBe(true);
  });

  it("is not a touch when the pointerdown was a mouse, whatever the click says", () => {
    expect(press("mouse", "mouse")).toBe(false);
    expect(press("mouse", "touch")).toBe(false);
    expect(press("mouse", undefined, 1, true)).toBe(false);
  });

  it("never holds back a keyboard click (a click count of zero), after any pointerdown", () => {
    expect(press("touch", "mouse", 0)).toBe(false);
    expect(press("touch", "touch", 0)).toBe(false);
    expect(press(null, "touch", 0)).toBe(false);
    expect(press(null, undefined, 0, true)).toBe(false);
  });

  it("uses the click's own type when no pointerdown was seen", () => {
    expect(press(null, "touch")).toBe(true);
    expect(press(null, "pen")).toBe(true);
    expect(press(null, "mouse")).toBe(false);
    expect(press(null, "mouse", 1, true)).toBe(false);
  });

  it("falls back to the coarse-pointer test only when neither pointerdown nor click says", () => {
    expect(press(null, undefined, 1, true)).toBe(true);
    expect(press(null, undefined, 1, false)).toBe(false);
    expect(press(null, "", 1, true)).toBe(true);
  });
});

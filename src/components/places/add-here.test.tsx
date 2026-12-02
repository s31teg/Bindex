import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  AddHereButton,
  AddHereList,
  AddHereSheet,
  PlaceActionsProvider,
  usePlaceEditing,
  usePlaceSheet,
  useSheetOpen,
} from "./add-here";
import {
  type AddRow,
  type AddRowKey,
  addHereBlock,
  addHereRows,
} from "./add-here-model";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }),
  usePathname: () => "/places/BQQW6D",
}));

const noop = () => {};

/** The rows of a shelf with no grid: both groups, links and sheets. */
const shelfKeys: AddRowKey[] = [
  "add-part",
  "add-tool",
  "add-place",
  "add-box",
  "add-grid",
];
const shelfRows = addHereRows({ keys: shelfKeys, code: "BQQW6D" });
const bagRows = addHereRows({ keys: ["add-part", "add-tool"], code: "X" });

const inProvider = (
  node: React.ReactNode,
  initial?: Parameters<typeof PlaceActionsProvider>[0]["initial"],
) =>
  renderToStaticMarkup(
    <PlaceActionsProvider initial={initial}>{node}</PlaceActionsProvider>,
  );

/** The text of the element with this id. */
function textOfId(html: string, id: string): string {
  const match = new RegExp(`id="${id}"[^>]*>([^<]*)<`).exec(html);
  return match?.[1] ?? "";
}

/** The opening tag of every `<a>` and `<button>` in the markup, outside the dialog's own Close. */
function rowTags(html: string): string[] {
  return [...html.matchAll(/<(?:a|button)\b[^>]*aria-labelledby[^>]*>/g)].map(
    (match) => match[0],
  );
}

describe("the Add here bar (below 1024 px)", () => {
  it("is a group named Add to this place holding one 52 px button", () => {
    const html = inProvider(<AddHereButton placement="bar" />);
    expect(html).toContain('role="group"');
    expect(html).toContain('aria-label="Add to this place"');
    expect(html).toContain("data-bar");
    expect(html).toContain("data-action-bar");
    expect(html).toContain("lg:hidden");
    expect(html).toContain('data-size="lg"');
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain("data-add-here");
    expect(html).toContain(">Add here</");
    expect((html.match(/<button/g) ?? []).length).toBe(1);
  });

  it("is the primary by default and when asked, and secondary when asked", () => {
    expect(inProvider(<AddHereButton placement="bar" />)).toContain(
      "bg-accent",
    );
    expect(
      inProvider(<AddHereButton placement="bar" variant="primary" />),
    ).toContain("bg-accent");
    expect(
      inProvider(<AddHereButton placement="bar" variant="secondary" />),
    ).not.toContain("bg-accent");
  });

  it("is not there outside a provider", () => {
    expect(renderToStaticMarkup(<AddHereButton placement="bar" />)).toBe("");
  });

  it("is not there while the Edit panel is open", () => {
    expect(
      inProvider(<AddHereButton placement="bar" />, { editing: true }),
    ).toBe("");
  });
});

describe("the Add here button beside the title (from 1024 px)", () => {
  it("is a 44 px secondary button, never the accent", () => {
    const html = inProvider(<AddHereButton placement="header" />);
    expect(html).toContain('data-size="md"');
    expect(html).toContain(">Add here</");
    expect(html).toContain("data-add-here");
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).not.toContain("bg-accent");
    expect(html).not.toContain("data-bar");
    expect(
      inProvider(<AddHereButton placement="header" variant="primary" />),
    ).not.toContain("bg-accent");
  });

  it("stays while the Edit panel is open", () => {
    expect(
      inProvider(<AddHereButton placement="header" />, { editing: true }),
    ).toContain(">Add here</");
  });

  it("is not there outside a provider", () => {
    expect(renderToStaticMarkup(<AddHereButton placement="header" />)).toBe("");
  });
});

describe("the sheet Add to <place>", () => {
  it("closed, carries its title and Close in the first HTML and no row", () => {
    const html = inProvider(
      <AddHereSheet placeName="Wall rack" rows={shelfRows} />,
    );
    expect(html).toContain("<dialog");
    expect(html).toContain("Add to Wall rack");
    expect(html).toContain('aria-label="Close"');
    expect(html).not.toContain("Screws, nuts and other parts you count");
    expect(html).not.toContain('href="/inventory/new');
  });

  it("open, has every row", () => {
    const html = inProvider(
      <AddHereSheet placeName="Wall rack" rows={shelfRows} />,
      { add: true },
    );
    for (const row of shelfRows) {
      expect(html).toContain(row.label);
      expect(html).toContain(row.hint);
    }
    expect(html).toContain('href="/inventory/new?kind=part&amp;place=BQQW6D"');
  });

  it("has no footer and no description", () => {
    const html = inProvider(
      <AddHereSheet placeName="Wall rack" rows={shelfRows} />,
      { add: true },
    );
    expect(html).not.toContain("data-modal-footer");
    expect(html).not.toMatch(/<p id="[^"]*" class="type-body text-muted">/);
  });

  it("is nothing without rows, and nothing outside a provider", () => {
    expect(inProvider(<AddHereSheet placeName="Wall rack" rows={[]} />)).toBe(
      "",
    );
    expect(
      renderToStaticMarkup(
        <AddHereSheet placeName="Wall rack" rows={shelfRows} />,
      ),
    ).toBe("");
  });
});

describe("the sheet on an archived place (D24, D24a)", () => {
  const own = addHereBlock({ name: "Crate", own: true, code: "BQQW6D" });
  const above = addHereBlock({ name: "Crate", own: false, code: "CRATE7" });

  it("closed, is only its title and Close: no warning and no address", () => {
    const html = inProvider(
      <AddHereSheet placeName="Wall rack" rows={[]} blocked={own} />,
    );
    expect(html).toContain("Add to Wall rack");
    expect(html).not.toContain("is archived");
    expect(html).not.toContain("inventory");
  });

  it("open, has one warning with an icon, one 52 px full-width Show Unarchive, and no row", () => {
    const html = inProvider(
      <AddHereSheet placeName="Wall rack" rows={[]} blocked={own} />,
      { add: true },
    );
    expect(html).toContain(
      "Crate is archived, so nothing can be added here. Unarchive it first.",
    );
    expect(html).toContain("<svg");
    expect(html).toContain("lucide-triangle-alert");
    expect(html).toMatch(
      /<button[^>]*data-size="lg"[^>]*>Show Unarchive<\/button>/,
    );
    expect(html).toContain("w-full");
    expect(html).not.toContain("<h3");
    expect(html).not.toContain("<ul");
    expect(html).not.toContain("<a ");
    expect(html).not.toContain("data-modal-footer");
  });

  it("inside an archived place, has a link of the same size and weight, Open Crate, in place of the button", () => {
    const html = inProvider(
      <AddHereSheet placeName="Wall rack" rows={[]} blocked={above} />,
      { add: true },
    );
    expect(html).toContain(
      "Crate is archived, so nothing can be added here. Unarchive it first.",
    );
    expect(html).toMatch(
      /<a[^>]*data-size="lg"[^>]*href="\/places\/CRATE7"[^>]*>Open Crate<\/a>/,
    );
    expect(html).not.toContain("Show Unarchive");
    expect(html).not.toContain("/inventory");
    // Same weight as the button: the same secondary classes, full width.
    const link = /<a[^>]*>Open Crate<\/a>/.exec(html)?.[0] ?? "";
    expect(link).toContain("w-full");
    expect(link).not.toContain("bg-accent");
  });

  it("says its warning as the dialog's description, so a screen reader hears why before it moves on", () => {
    const html = inProvider(
      <AddHereSheet placeName="Wall rack" rows={[]} blocked={own} />,
      { add: true },
    );
    const dialog = /<dialog\b[^>]*>/.exec(html)?.[0] ?? "";
    const described = /aria-describedby="([^"]+)"/.exec(dialog)?.[1] ?? "";
    expect(described).not.toBe("");
    const start = html.indexOf(`id="${described}"`);
    const paragraph = html
      .slice(start, html.indexOf("</p>", start))
      .replace(/<[^>]*>/g, "");
    expect(paragraph).toContain(
      "Crate is archived, so nothing can be added here. Unarchive it first.",
    );
    // The warning is said once, with its icon, and still is not colour alone.
    expect(
      html.split("Crate is archived, so nothing can be added here").length,
    ).toBe(2);
    expect(html).toContain("lucide-triangle-alert");
  });

  it("lets the one button's words wrap, so a long archived name does not push the sheet sideways", () => {
    for (const block of [own, above]) {
      const html = inProvider(
        <AddHereSheet placeName="Wall rack" rows={[]} blocked={block} />,
        { add: true },
      );
      const tag =
        /<(?:a|button)\b[^>]*data-size="lg"[^>]*>(?:Show Unarchive|Open Crate)<\//.exec(
          html,
        )?.[0] ?? "";
      expect(tag).toContain("whitespace-normal");
      expect(tag).toContain("break-words");
      expect(tag).toContain("min-h-13");
      expect(tag).not.toContain("whitespace-nowrap");
    }
  });

  it("is drawn although it has no rows", () => {
    const html = inProvider(
      <AddHereSheet placeName="Wall rack" rows={[]} blocked={own} />,
    );
    expect(html).toContain("<dialog");
  });
});

describe("the sheet's list", () => {
  const html = renderToStaticMarkup(
    <AddHereList rows={shelfRows} onChoose={noop} />,
  );

  it("has two captions, Items and Places, each naming its list", () => {
    const heads = [...html.matchAll(/<h3 id="([^"]+)"[^>]*>([^<]*)<\/h3>/g)];
    expect(heads.map((m) => m[2])).toEqual(["Items", "Places"]);
    for (const [, id] of heads) {
      expect(html).toContain(`<ul aria-labelledby="${id}"`);
    }
    expect(html).not.toContain("aria-label=");
    expect(html).toContain("type-caps-label");
  });

  it("links Part and Tool to their forms, and makes the other rows pop-up buttons", () => {
    expect(html).toContain('href="/inventory/new?kind=part&amp;place=BQQW6D"');
    expect(html).toContain('href="/inventory/new?kind=tool&amp;place=BQQW6D"');
    expect((html.match(/<a /g) ?? []).length).toBe(2);
    const buttons = [...html.matchAll(/<button\b[^>]*>/g)].map((m) => m[0]);
    expect(buttons).toHaveLength(3);
    for (const tag of buttons) expect(tag).toContain('aria-haspopup="dialog"');
  });

  it("names every row by its noun and describes it by its few words", () => {
    const tags = rowTags(html);
    expect(tags).toHaveLength(shelfRows.length);
    shelfRows.forEach((row, index) => {
      const tag = tags[index] ?? "";
      const labelled = /aria-labelledby="([^"]+)"/.exec(tag)?.[1] ?? "";
      const described = /aria-describedby="([^"]+)"/.exec(tag)?.[1] ?? "";
      expect(textOfId(html, labelled)).toBe(row.label);
      expect(textOfId(html, described)).toBe(row.hint);
    });
  });

  it("is a 72 px row with a 24 px icon and a chevron", () => {
    expect(html).toContain("min-h-18");
    expect(html).toContain('width="24"');
    expect(html).toContain("lucide-chevron-right");
    expect(html).toContain('<li class="m-0 flex">');
  });

  it("draws no caption on one group, and names its list Items", () => {
    const one = renderToStaticMarkup(
      <AddHereList rows={bagRows} onChoose={noop} />,
    );
    expect(one).not.toContain("<h3");
    expect(one).toContain('<ul aria-label="Items"');
  });

  it("names a list of places Places", () => {
    const rows = addHereRows({ keys: ["add-bags"], code: "X" });
    expect(
      renderToStaticMarkup(<AddHereList rows={rows} onChoose={noop} />),
    ).toContain('<ul aria-label="Places"');
  });

  it("gives a blocked row no pop-up, and its hint the ink colour", () => {
    const rows: AddRow[] = addHereRows({
      keys: ["add-run", "put-here"],
      code: "X",
      compartments: 24,
    });
    const blocked = renderToStaticMarkup(
      <AddHereList rows={rows} onChoose={noop} />,
    );
    const button = /<button\b[^>]*>/.exec(blocked)?.[0] ?? "";
    expect(button).not.toBe("");
    expect(button).not.toContain("aria-haspopup");
    expect(blocked).toMatch(
      /<span id="[^"]+" class="type-caption text-ink">Tap its compartment on the map first<\/span>/,
    );
    expect(blocked).toMatch(
      /<span id="[^"]+" class="type-caption text-muted">Several sizes of one part, one to a compartment<\/span>/,
    );
  });
});

function Probe({ keyName }: { keyName?: "add-grid" | "put-here" }) {
  const lifted = usePlaceSheet(keyName);
  const [editing] = usePlaceEditing();
  const own = useSheetOpen(keyName);
  return (
    <p>
      {JSON.stringify({
        lifted: lifted ? { open: lifted.open, opener: lifted.opener } : null,
        editing,
        open: own.open,
      })}
    </p>
  );
}
const probe = (html: string) =>
  JSON.parse(
    /<p>(.*)<\/p>/.exec(html.replaceAll("&quot;", '"'))?.[1] ?? "null",
  );

describe("what a sub-sheet reads from the page", () => {
  it("is nothing without a sheet key, or outside a provider", () => {
    expect(probe(renderToStaticMarkup(<Probe keyName="add-grid" />))).toEqual({
      lifted: null,
      editing: false,
      open: false,
    });
    expect(probe(inProvider(<Probe />, { sheet: "add-grid" }))).toEqual({
      lifted: null,
      editing: false,
      open: false,
    });
  });

  it("is open when the page says this sheet is open, and only then", () => {
    expect(
      probe(inProvider(<Probe keyName="add-grid" />, { sheet: "add-grid" })),
    ).toEqual({
      lifted: { open: true, opener: null },
      editing: false,
      open: true,
    });
    expect(
      probe(inProvider(<Probe keyName="add-grid" />, { sheet: "put-here" })),
    ).toEqual({
      lifted: { open: false, opener: null },
      editing: false,
      open: false,
    });
    expect(
      probe(inProvider(<Probe keyName="add-grid" />, { add: true })),
    ).toEqual({
      lifted: { open: false, opener: null },
      editing: false,
      open: false,
    });
  });

  it("shares whether the Edit panel is open, and keeps a local state alone", () => {
    expect(probe(inProvider(<Probe />, { editing: true })).editing).toBe(true);
    expect(probe(inProvider(<Probe />)).editing).toBe(false);
    expect(probe(renderToStaticMarkup(<Probe />)).editing).toBe(false);
  });
});

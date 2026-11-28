import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  CONDENSE_BELOW_PX,
  CONDENSE_STEPS,
  condenseStepFor,
  DataTable,
  type DataTableColumn,
  FREE_COLUMN_MIN_PX,
  RowLink,
  StatusCell,
  StockCell,
  tableMinWidth,
} from "./data-table";

const render = (node: React.ReactElement) => renderToStaticMarkup(node);

const columns: DataTableColumn[] = [
  { key: "stock", header: "Stock", width: "96px" },
  { key: "name", header: "Name" },
  { key: "status", header: "Status", width: "136px" },
];

const rows = [
  {
    id: "a",
    selected: true,
    cells: {
      stock: <StockCell quantity={132} min={20} />,
      name: <RowLink href="/inventory/a">Heat-set insert</RowLink>,
      status: <StatusCell quantity={132} min={20} />,
    },
  },
  {
    id: "b",
    cells: {
      stock: <StockCell quantity={6} min={10} />,
      name: <RowLink href="/inventory/b">Socket cap screw</RowLink>,
      status: <StatusCell quantity={6} min={10} />,
    },
  },
  {
    id: "c",
    cells: {
      stock: <StockCell quantity={0} min={20} />,
      name: <RowLink href="/inventory/c">Button head screw</RowLink>,
      status: <StatusCell quantity={0} min={20} />,
    },
  },
];

describe("DataTable", () => {
  const html = render(
    <DataTable columns={columns} rows={rows} caption="Inventory" />,
  );

  it("is a real table with a caption and column headers", () => {
    expect(html).toContain("<table");
    expect(html).toContain("<caption");
    expect(html.match(/<th /g)?.length).toBe(4);
    expect(html).toContain('scope="col"');
    expect(html).toContain("bg-surface-2");
    expect(html).toContain("border-wall border-b");
  });

  it("uses a 44 px header and 56 px rows", () => {
    expect(html).toContain('class="h-11 border-wall border-b bg-surface-2"');
    expect(html).not.toContain("h-10");
    expect(html.match(/h-14/g)?.length).toBeGreaterThanOrEqual(3);
  });

  it("marks the selected row with the tint, the 8 px marker and aria-current", () => {
    expect(html.match(/aria-current="true"/g)).toHaveLength(1);
    expect(html).toContain("bg-accent-quiet");
    expect(html).toContain("data-row-marker");
  });

  it("shows LOW and OUT chips in the Status column and nothing for in stock", () => {
    expect(html).toContain("Low · min 10");
    expect(html).toContain(">Out<");
    expect(html.match(/Low · min/g)).toHaveLength(1);
    expect(render(<StatusCell quantity={132} min={20} />)).toBe("");
  });

  it("shows a glyph with every quantity", () => {
    expect(html).toContain('aria-label="In stock"');
    expect(html).toContain('aria-label="Low stock"');
    expect(html).toContain('aria-label="Out of stock"');
  });

  it("makes sortable headers links or buttons, with aria-sort", () => {
    const sortable = render(
      <DataTable
        caption="x"
        rows={[]}
        columns={[
          {
            key: "name",
            header: "Name",
            sort: { direction: "ascending", href: "?sort=-name" },
          },
          {
            key: "qty",
            header: "Quantity",
            sort: { direction: "none", onSort: () => {} },
          },
          { key: "spec", header: "Spec" },
        ]}
      />,
    );
    expect(sortable).toContain('aria-sort="ascending"');
    expect(sortable).toContain('aria-sort="none"');
    expect(sortable).toContain('href="?sort=-name"');
    expect(sortable).toContain('<button type="button"');
    expect(sortable.match(/aria-sort/g)).toHaveLength(2);
  });

  it("names are links that fill the row height", () => {
    expect(html).toContain('href="/inventory/a"');
    expect(html).toContain("flex h-14 items-center");
  });
});

describe("tableMinWidth", () => {
  it("adds the marker column, every fixed column and 200 px for the free one", () => {
    // 24 + 96 + 200 + 136
    expect(tableMinWidth(columns)).toBe(456);
    expect(FREE_COLUMN_MIN_PX).toBe(200);
  });

  it("gives each free column its own 200 px", () => {
    expect(
      tableMinWidth([
        { key: "a", header: "A" },
        { key: "b", header: "B" },
      ]),
    ).toBe(24 + 400);
  });

  it("counts a width that is not in px as 120 px", () => {
    expect(tableMinWidth([{ key: "a", header: "A", width: "20%" }])).toBe(144);
  });

  it("is 1080 px for the 'every column' table", () => {
    expect(
      tableMinWidth([
        { key: "stock", header: "Stock", width: "96px" },
        { key: "name", header: "Name" },
        { key: "spec", header: "Spec", width: "128px" },
        { key: "material", header: "Material", width: "104px" },
        { key: "min", header: "Minimum", width: "104px" },
        { key: "place", header: "Place", width: "136px" },
        { key: "status", header: "Status", width: "136px" },
      ]),
    ).toBe(24 + 96 + 200 + 128 + 104 + 104 + 136 + 136);
  });
});

describe("DataTable narrow containers", () => {
  const html = render(
    <DataTable columns={columns} rows={rows} caption="Inventory" />,
  );

  it("sets a minimum width on the table so its wrapper scrolls instead of squeezing Name", () => {
    expect(html).toContain('style="min-width:456px"');
    expect(html).toContain("overflow-x-auto");
  });

  it("clips and truncates every header cell, so headings never draw over each other", () => {
    const heads = html.match(/<th scope="col" class="[^"]*"/g) ?? [];
    const labelled = heads.filter((th) => th.includes("type-caps-label"));
    expect(labelled).toHaveLength(3);
    for (const th of labelled) {
      expect(th).toContain("overflow-hidden");
      expect(th).toContain("truncate");
    }
  });

  it("makes the sort controls 44 px tall", () => {
    const sortable = render(
      <DataTable
        caption="Sortable"
        columns={[
          {
            key: "stock",
            header: "Stock",
            width: "96px",
            sort: { direction: "none", href: "?sort=stock" },
          },
          {
            key: "name",
            header: "Name",
            sort: { direction: "ascending", onSort() {} },
          },
        ]}
        rows={[]}
      />,
    );
    const controls = sortable.match(/<(a|button) [^>]*type-caps-label[^>]*>/g);
    expect(controls).toHaveLength(2);
    for (const control of controls ?? []) {
      expect(control).toContain("h-11");
      expect(control).not.toContain("h-10");
    }
  });
});

describe("DataTable condense", () => {
  const cols: DataTableColumn[] = [
    {
      key: "state",
      header: "State",
      width: "122px",
      narrow: { width: "64px" },
    },
    { key: "name", header: "Name" },
    {
      key: "material",
      header: "Material",
      width: "80px",
      narrow: { hidden: true },
    },
  ];

  it("spells the threshold in its classes the way CONDENSE_BELOW_PX says", () => {
    const html = render(
      <DataTable columns={cols} rows={rows} caption="x" condense />,
    );
    expect(html).toContain(`@max-[${CONDENSE_BELOW_PX}px]:`);
    expect(html).not.toMatch(/@max-\[(?!860px)/);
  });

  it("takes the threshold the table is told, from a short list, for the table, its columns and the LOW chip alike", () => {
    expect(condenseStepFor(0)).toBe(CONDENSE_STEPS[0]);
    expect(condenseStepFor(860)).toBe(860);
    expect(condenseStepFor(861)).toBe(920);
    expect(condenseStepFor(908)).toBe(920);
    expect(condenseStepFor(99_999)).toBe(CONDENSE_STEPS.at(-1));
    for (const step of CONDENSE_STEPS) {
      const html = render(
        <DataTable
          columns={cols}
          rows={rows}
          caption="x"
          condense
          condenseBelow={step}
        />,
      );
      expect(html).toContain(`@max-[${step}px]:hidden`);
      expect(html).toContain(`@max-[${step}px]:min-w-(--table-min-narrow)`);
      expect(html).toContain(`@max-[${step}px]:w-(--col-narrow-w)`);
      const chip = render(
        <StatusCell quantity={6} min={10} compact condenseBelow={step} />,
      );
      expect(chip).toContain(`@max-[${step}px]:hidden`);
      expect(chip).toContain(`hidden @max-[${step}px]:inline`);
      // No other width appears.
      const others = [...html.matchAll(/@max-\[(\d+)px\]/g)].filter(
        (m) => Number(m[1]) !== step,
      );
      expect(others).toHaveLength(0);
    }
  });

  it("does not use the viewport: the wrapper is the container", () => {
    const html = render(
      <DataTable columns={cols} rows={rows} caption="x" condense />,
    );
    expect(html).toMatch(/<div class="[^"]*@container/);
    expect(html).not.toMatch(/(?:^|\s)(?:sm|md|lg|xl|min-\[[^\]]+\]):hidden/);
  });

  it("says both minimum widths, with and without the dropped columns", () => {
    expect(tableMinWidth(cols)).toBe(24 + 122 + 200 + 80);
    expect(tableMinWidth(cols, 200, true)).toBe(24 + 64 + 200);
    const html = render(
      <DataTable columns={cols} rows={rows} caption="x" condense />,
    );
    expect(html).toContain("--table-min:426px");
    expect(html).toContain("--table-min-narrow:288px");
  });

  it("a table that does not condense is unchanged by `narrow`", () => {
    const html = render(<DataTable columns={cols} rows={rows} caption="x" />);
    expect(html).not.toContain("@container");
    expect(html).not.toContain("@max-");
    expect(html).toContain('style="min-width:426px"');
  });

  it("StatusCell compact shows both chips, the short one only when narrow", () => {
    const html = render(<StatusCell quantity={6} min={10} compact />);
    expect(html).toContain("Low · min 10");
    expect(html).toMatch(/@max-\[860px\]:hidden/);
    expect(html).toMatch(/hidden @max-\[860px\]:inline"><span[^>]*>Low</);
    expect(render(<StatusCell quantity={0} min={10} compact />)).toContain(
      ">Out<",
    );
  });
});

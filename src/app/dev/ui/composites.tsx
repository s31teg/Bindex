import { Plus, Printer, ShoppingCart } from "lucide-react";
import type { ReactNode } from "react";
import { ActionBar } from "@/components/action-bar";
import type { MapCompartment } from "@/components/compartment-map";
import { CompartmentMap } from "@/components/compartment-map";
import { CompartmentMapKey } from "@/components/compartment-map-key";
import {
  DataTable,
  type DataTableColumn,
  RowLink,
  StatusCell,
  StockCell,
} from "@/components/data-table";
import { DetailDock, DetailPanel } from "@/components/detail-panel";
import { DrawerRow } from "@/components/drawer-row";
import { InventoryRow } from "@/components/inventory-row";
import { LabelPreview } from "@/components/label-preview";
import { MovementList, MovementRow } from "@/components/movement-row";
import { PhoneHeader } from "@/components/phone-header";
import { EmptyPhoto, PhotoFrame } from "@/components/photo-frame";
import { type BinData, toBinMap } from "@/components/places/bin-model";
import { PlaceName } from "@/components/places/place-name";
import {
  PrinterChip,
  PrinterStatusStrip,
} from "@/components/printer-status-strip";
import { ReorderBlock } from "@/components/reorder-block";
import { RowList } from "@/components/row-list";
import { ScanResultStatic } from "@/components/scan-result-sheet";
import { SettingsNav } from "@/components/settings-nav";
import { Sidebar } from "@/components/sidebar";
import { TabBar } from "@/components/tab-bar";
import { TopBar } from "@/components/top-bar";
import {
  Breadcrumb,
  Button,
  Chip,
  IconButton,
  InverseBar,
  QuantityStepper,
  QuickAmounts,
  SearchField,
  SegmentedControl,
  StockGlyph,
} from "@/components/ui";
import { binMapAxes } from "@/lib/bin-grid";
import { layoutGrid } from "@/lib/grid";
import { partLabel, placeLabel, toolLabel } from "@/lib/labels/data";
import { fitLabel } from "@/lib/labels/fit";
import { buildLabelUrl } from "@/lib/labels/qr";
import {
  PART_TEMPLATE,
  PLACE_TEMPLATE,
  TOOL_TEMPLATE,
} from "@/lib/labels/templates";
import { SelectableBinMap, SelectableMap } from "./composites-client";

const BASE_URL = "https://bindex.example.com";

const LABEL_PART = fitLabel({
  template: PART_TEMPLATE,
  text: partLabel({
    spec: "M3×5×4",
    name: "Heat-set insert",
    material: "Brass",
  }),
  qrPayload: buildLabelUrl(BASE_URL, "7K2Q9X"),
});
const LABEL_BAGGED = fitLabel({
  template: PART_TEMPLATE,
  text: partLabel({
    spec: "M3×5×4",
    name: "Heat-set insert",
    material: "Brass",
    labelQty: 20,
  }),
  qrPayload: buildLabelUrl(BASE_URL, "7K2Q9X"),
});
const LABEL_TOOL = fitLabel({
  template: TOOL_TEMPLATE,
  text: toolLabel({ name: "2.5 mm hex driver" }),
  qrPayload: buildLabelUrl(BASE_URL, "4M8T2R"),
});
const LABEL_PLACE = fitLabel({
  template: PLACE_TEMPLATE,
  text: placeLabel({
    name: "Box 01",
    pathTail: "Office / Shelf A",
    kindText: "Organiser box",
  }),
  qrPayload: buildLabelUrl(BASE_URL, "5H9W3B"),
});

type Part = {
  id: string;
  name: string;
  spec: string;
  material: string;
  qty: number;
  min: number;
  place: string;
};

/** The parts from design/screens.md, in the order of the desktop table. */
const PARTS: readonly Part[] = [
  {
    id: "insert-m3",
    name: "Heat-set insert",
    spec: "M3×5×4",
    material: "Brass",
    qty: 132,
    min: 20,
    place: "Box 01 / B2",
  },
  {
    id: "insert-m2",
    name: "Heat-set insert",
    spec: "M2×3.5×4",
    material: "Brass",
    qty: 20,
    min: 20,
    place: "Box 01 / B1",
  },
  {
    id: "socket-m3",
    name: "Socket cap screw",
    spec: "M3×23",
    material: "Steel",
    qty: 6,
    min: 10,
    place: "Box 02 / A1",
  },
  {
    id: "button-m3",
    name: "Button head screw",
    spec: "M3×12",
    material: "Steel",
    qty: 0,
    min: 20,
    place: "Box 02 / C2",
  },
  {
    id: "nut-m3",
    name: "Hex nut",
    spec: "M3",
    material: "Steel",
    qty: 210,
    min: 50,
    place: "Box 01 / D1",
  },
  {
    id: "magnet",
    name: "Disc magnet",
    spec: "6×3 mm",
    material: "N52",
    qty: 38,
    min: 10,
    place: "Box 03 / A1",
  },
  {
    id: "bearing",
    name: "Ball bearing",
    spec: "608-2RS",
    material: "Steel",
    qty: 6,
    min: 4,
    place: "Box 03 / C2",
  },
];

const M1_ROWS = [PARTS[0], PARTS[2], PARTS[3], PARTS[4]] as const;

const TOOLS = [
  "2.5 mm hex driver",
  "3 mm hex driver",
  "T10 Torx driver",
] as const;

function Group({
  title,
  children,
  className,
}: {
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className="flex flex-col gap-3">
      <h3 className="type-caps-label text-muted">{title}</h3>
      <div className={className ?? "flex flex-col gap-3"}>{children}</div>
    </section>
  );
}

function PartRow({ part, selected }: { part: Part; selected?: boolean }) {
  return (
    <InventoryRow
      pictureChoice={null}
      href={`#${part.id}`}
      kind="part"
      name={part.name}
      spec={part.spec}
      material={part.material}
      location={part.place}
      quantity={part.qty}
      min={part.min}
      selected={selected}
    />
  );
}

/** A 390 x 844 phone frame whose bars sit inside it, so they can be judged against the content. */
function PhoneFrame({
  children,
  bottom,
  label,
}: {
  children: ReactNode;
  bottom: ReactNode;
  label: string;
}) {
  return (
    <section
      aria-label={label}
      className="relative mx-auto h-[844px] w-[390px] max-w-full overflow-hidden border border-wall bg-bg"
    >
      <div className="h-full overflow-y-auto pb-[calc(64px+77px+16px)]">
        {children}
      </div>
      <div className="absolute inset-x-0 bottom-0 z-30">{bottom}</div>
    </section>
  );
}

/** A real box has a compartment in every cell: add an empty one wherever the sample data names none. */
function fillBox(
  rows: number,
  cols: number,
  defined: MapCompartment[],
): MapCompartment[] {
  const layout = layoutGrid(
    rows,
    cols,
    defined.map((c) => ({
      ...c,
      rowSpan: c.rowSpan ?? 1,
      colSpan: c.colSpan ?? 1,
    })),
  );
  return [
    ...defined,
    ...layout.uncovered.map((u) => ({
      id: `empty-${u.rowIdx}-${u.colIdx}`,
      rowIdx: u.rowIdx,
      colIdx: u.colIdx,
      state: "empty" as const,
    })),
  ];
}

/** Box 01, 6 x 4, as on the place screen: B2 selected, C3 low, E3-F4 merged. */
const BOX_01 = fillBox(4, 6, [
  {
    id: "a1",
    rowIdx: 0,
    colIdx: 0,
    state: "occupied",
    quantity: 500,
    itemName: "Washer M3",
    words: { size: "M3", name: "Washer" },
    itemCount: 1,
  },
  {
    id: "b1",
    rowIdx: 0,
    colIdx: 1,
    state: "occupied",
    quantity: 20,
    itemName: "Heat-set insert M2×3.5×4",
    words: { size: "M2×3.5×4", name: "Heat-set insert" },
    itemCount: 1,
  },
  {
    id: "c1",
    rowIdx: 0,
    colIdx: 2,
    state: "occupied",
    itemName: "2 items: Hex nut M5, Washer M5",
    words: { size: "M5", name: "Hex nut" },
    itemCount: 2,
  },
  {
    id: "d1",
    rowIdx: 0,
    colIdx: 3,
    state: "occupied",
    quantity: 210,
    itemName: "Hex nut M3",
    words: { size: "M3", name: "Hex nut" },
    itemCount: 1,
  },
  {
    id: "b2",
    rowIdx: 1,
    colIdx: 1,
    state: "occupied",
    quantity: 132,
    itemName: "Heat-set insert M3×5×4",
    words: { size: "M3×5×4", name: "Heat-set insert" },
    itemCount: 1,
  },
  {
    id: "c3",
    rowIdx: 2,
    colIdx: 2,
    state: "low",
    quantity: 8,
    itemName: "Socket cap screw M4×10",
    words: { size: "M4×10", name: "Socket cap screw" },
    itemCount: 1,
  },
  {
    id: "a4",
    rowIdx: 3,
    colIdx: 0,
    state: "occupied",
    quantity: 3,
    itemName: "Compression spring",
    words: { size: null, name: "Compression spring" },
    itemCount: 1,
  },
  { id: "e3", rowIdx: 2, colIdx: 4, rowSpan: 2, colSpan: 2, state: "empty" },
]);

/** One tool in a bin of the sample drawer, for the bin-grid map. */
function toolIn(name: string): BinData["items"] {
  return [
    {
      itemId: `item-${name}`,
      name,
      spec: null,
      material: null,
      pictureChoice: null,
      qty: 1,
      minQty: null,
      minQtyInForce: null,
      state: "ok",
      unit: "pcs",
      kind: "tool",
      href: "#",
    },
  ];
}

/** A bin of the sample drawer, in cells (two to a unit): col, row, across and deep are in units. */
function sampleBin(
  id: string,
  name: string,
  col: number,
  row: number,
  across: number,
  deep: number,
  items: BinData["items"] = [],
  heightUnits: number | null = null,
): BinData {
  return {
    id,
    code: null,
    name,
    rowIdx: row * 2,
    colIdx: col * 2,
    rowSpan: deep * 2,
    colSpan: across * 2,
    place: null,
    size: `${across}×${deep}`,
    heightUnits,
    items,
  };
}

/** Drawer 2 of design/screens.md: a 9 × 6 grid with 12 bins, two 0.5 × 1 bins in F3 and 27 units free. */
const DRAWER_2_BINS: BinData[] = [
  sampleBin("b1", "Bin 1", 0, 0, 1, 5, toolIn("2.5 mm hex driver"), 6),
  sampleBin("b2", "Bin 2", 1, 0, 1, 5, toolIn("3 mm hex driver"), 6),
  sampleBin("b3", "Bin 3", 2, 0, 1, 5, toolIn("T10 Torx driver"), 6),
  sampleBin("b4", "Bin 4", 3, 0, 2, 2, [], 6),
  sampleBin("b5", "Bin 5", 5, 0, 1, 1, [], 3),
  sampleBin("b6", "Bin 6", 6, 0, 1, 1, [], 3),
  sampleBin("b9", "Bin 9", 5, 1, 1, 1, [], 3),
  sampleBin("b10", "Bin 10", 6, 1, 1, 1, [], 3),
  {
    ...sampleBin("b13", "Bin 13", 5, 2, 0.5, 1, [], 3),
    colIdx: 10,
  },
  {
    ...sampleBin("b14", "Bin 14", 5.5, 2, 0.5, 1, [], 3),
    colIdx: 11,
  },
];

/** Box 02, with the sample low and out parts. */
const BOX_02 = fillBox(3, 6, [
  {
    id: "a1",
    rowIdx: 0,
    colIdx: 0,
    state: "low",
    quantity: 6,
    itemName: "Socket cap screw M3×23",
    words: { size: "M3×23", name: "Socket cap screw" },
    itemCount: 1,
  },
  {
    id: "c2",
    rowIdx: 1,
    colIdx: 2,
    state: "out",
    itemName: "Button head screw M3×12",
    words: { size: "M3×12", name: "Button head screw" },
    itemCount: 1,
  },
  {
    id: "b3",
    rowIdx: 2,
    colIdx: 1,
    state: "occupied",
    quantity: 40,
    itemName: "Hex nut M4",
    words: { size: "M4", name: "Hex nut" },
    itemCount: 1,
  },
]);

/** A ten-column box: wider than a phone, so it scrolls inside its own frame. */
const WIDE_BOX = fillBox(3, 10, [
  {
    id: "a1",
    rowIdx: 0,
    colIdx: 0,
    state: "occupied",
    quantity: 210,
    itemName: "Hex nut M3",
    words: { size: "M3", name: "Hex nut" },
    itemCount: 1,
  },
  {
    id: "c1",
    rowIdx: 0,
    colIdx: 2,
    state: "occupied",
    quantity: 38,
    itemName: "Disc magnet 6×3 mm",
    words: { size: "6×3 mm", name: "Disc magnet" },
    itemCount: 1,
  },
  {
    id: "e1",
    rowIdx: 0,
    colIdx: 4,
    state: "low",
    quantity: 6,
    itemName: "Socket cap screw M3×23",
    words: { size: "M3×23", name: "Socket cap screw" },
    itemCount: 1,
  },
  {
    id: "g1",
    rowIdx: 0,
    colIdx: 6,
    state: "out",
    itemName: "Button head screw M3×12",
    words: { size: "M3×12", name: "Button head screw" },
    itemCount: 1,
  },
  {
    id: "i2",
    rowIdx: 1,
    colIdx: 8,
    state: "occupied",
    quantity: 132,
    itemName: "Heat-set insert M3×5×4",
    words: { size: "M3×5×4", name: "Heat-set insert" },
    itemCount: 1,
  },
  {
    id: "j1",
    rowIdx: 0,
    colIdx: 9,
    state: "occupied",
    quantity: 6,
    itemName: "Ball bearing 608-2RS",
    words: { size: "608-2RS", name: "Ball bearing" },
    itemCount: 1,
  },
  { id: "b3", rowIdx: 2, colIdx: 1, rowSpan: 1, colSpan: 3, state: "empty" },
]);

const STATE_STRIP: MapCompartment[] = [
  { id: "s1", rowIdx: 0, colIdx: 0, state: "empty" },
  {
    id: "s2",
    rowIdx: 0,
    colIdx: 1,
    state: "occupied",
    quantity: 38,
    itemName: "Disc magnet",
    words: { size: null, name: "Disc magnet" },
    itemCount: 1,
  },
  {
    id: "s3",
    rowIdx: 0,
    colIdx: 2,
    state: "low",
    quantity: 8,
    itemName: "Hex nut M3",
    words: { size: "M3", name: "Hex nut" },
    itemCount: 1,
  },
  {
    id: "s4",
    rowIdx: 0,
    colIdx: 3,
    state: "out",
    itemName: "Washer M3",
    words: { size: "M3", name: "Washer" },
    itemCount: 1,
  },
];

export function PhoneComposites() {
  return (
    <div className="flex flex-col gap-8">
      <Group
        title="Inventory rows · in stock, low, out, tool · 80 px"
        className="block"
      >
        <RowList label="Inventory rows">
          <PartRow part={PARTS[0]} />
          <PartRow part={PARTS[2]} />
          <PartRow part={PARTS[3]} />
          <InventoryRow
            pictureChoice={null}
            href="#hex-driver"
            kind="tool"
            name="2.5 mm hex driver"
            location="Garage / Tool cabinet / Drawer 2"
            quantity={1}
          />
        </RowList>
      </Group>

      <Group
        title="Inventory row · selected (tint, 8 px marker, aria-current) · with photo"
        className="block"
      >
        <RowList label="Selected row">
          <PartRow part={PARTS[0]} selected />
          <InventoryRow
            pictureChoice={null}
            href="#bearing"
            kind="part"
            name="Ball bearing"
            spec="608-2RS"
            material="Steel"
            location="Box 03 / C2"
            quantity={6}
            min={4}
            photo={{ src: null }}
          />
        </RowList>
      </Group>

      <Group title="Drawer rows · link, current, expandable" className="block">
        <RowList label="Drawers">
          <DrawerRow code="D1" name="Drivers" summary="Empty" href="#d1" />
          <DrawerRow
            code="D2"
            name="Hex & Torx"
            summary="3 tools · hex and Torx drivers"
            defaultOpen
          >
            <RowList className="rounded-none border-0">
              {TOOLS.map((tool) => (
                <InventoryRow
                  pictureChoice={null}
                  key={tool}
                  href={`#${tool}`}
                  kind="tool"
                  name={tool}
                  location="Tool cabinet / Drawer 2"
                  quantity={1}
                />
              ))}
            </RowList>
          </DrawerRow>
          <DrawerRow
            code="D3"
            name="Pliers & cutters"
            summary="1 tool · flush cutters"
            href="#d3"
            current
          />
          <DrawerRow
            code="D4"
            name="Measuring"
            summary="1 tool · calipers"
            href="#d4"
          />
        </RowList>
      </Group>

      <Group title="Movement rows · recent movements" className="block">
        <MovementList showAllHref="#all">
          <MovementRow
            delta={-4}
            reason="consume"
            when="Today 14:02"
            dateTime="2026-11-27T14:02"
          />
          <MovementRow
            delta={20}
            reason="receive"
            when="12 Nov"
            dateTime="2026-11-12"
          />
          <MovementRow
            reason="count"
            counted={116}
            when="2 Nov"
            dateTime="2026-11-02"
          />
        </MovementList>
      </Group>

      <Group
        title="Reorder block · and as the primary when low"
        className="flex flex-col gap-4"
      >
        <ReorderBlock
          supplier="Bambu Lab"
          productName="Round Threaded Brass Heat-Insert Nut"
          code="AB012"
          packSize={20}
          minimum={20}
          storeUrl="https://store.example.com/products/round-threaded-brass-heat-insert-nut"
        />
        <ReorderBlock
          supplier="Bambu Lab"
          productName="Socket cap screw M3×23"
          code="AA003"
          packSize={10}
          minimum={10}
          primary
          storeUrl="https://store.example.com/products/socket-cap-screw"
        />
        <ReorderBlock
          supplier="Bambu Lab"
          productName="Heat-insert nut"
          addLinkHref="#add-link"
        />
      </Group>

      <Group
        title="Scan result sheet · in stock, low (LOW chip, Reorder), out (OUT chip, Reorder)"
        className="flex flex-col gap-4"
      >
        <ScanResultStatic
          pictureChoice={null}
          name="Heat-set insert"
          spec="M3×5×4"
          photo={{ src: null }}
          quantity={132}
          min={20}
          location="Box 01 / B2"
          openHref="#open-insert"
        />
        <ScanResultStatic
          pictureChoice={null}
          name="Socket cap screw"
          spec="M3×23"
          photo={{ src: null }}
          quantity={6}
          min={10}
          location="Box 02 / A1"
          openHref="#open-socket"
          reorderHref="#reorder-socket"
        />
        <ScanResultStatic
          pictureChoice={null}
          name="Button head screw"
          spec="M3×12"
          photo={{ src: null }}
          quantity={0}
          min={20}
          location="Box 02 / C2"
          openHref="#open-button"
          reorderHref="#reorder-button"
        />
      </Group>

      <Group title="Photo frame · empty photo">
        <div className="flex flex-wrap items-start gap-4">
          <PhotoFrame src={null} alt="No photo yet" size={48} />
          <PhotoFrame src={null} alt="No photo yet" size={96} />
          <EmptyPhoto href="#photo" />
        </div>
        <PhotoFrame
          src={null}
          alt="No packaging photo yet"
          size="wide"
          caption="Packaging photo"
        />
      </Group>

      <Group title="Printer status strip · ready, offline, out of labels, not set up">
        <PrinterStatusStrip
          state="ready"
          detail="ZD420-203dpi · 35×15 mm"
          action={<Button variant="ghost">Test</Button>}
        />
        <PrinterStatusStrip
          state="offline"
          detail="192.0.2.10:9100"
          action={<Button>Retry</Button>}
        />
        <PrinterStatusStrip
          state="out-of-labels"
          detail="Load a 35×15 mm roll"
          action={<Button>Calibrate</Button>}
        />
        <PrinterStatusStrip
          state="not-set-up"
          action={<Button href="#setup">Set up</Button>}
        />
        <div className="flex flex-wrap gap-2">
          <PrinterChip state="ready" name="ZD420-203dpi" href="#p" />
          <PrinterChip state="offline" name="ZD420-203dpi" href="#p" />
          <PrinterChip state="out-of-labels" href="#p" />
          <PrinterChip state="not-set-up" href="#p" />
        </div>
      </Group>

      <Group title="Label preview · loose part, bagged part, tool, box">
        <LabelPreview template={PART_TEMPLATE} data={LABEL_PART} copies={1} />
        <LabelPreview template={PART_TEMPLATE} data={LABEL_BAGGED} copies={1} />
        <LabelPreview template={TOOL_TEMPLATE} data={LABEL_TOOL} copies={1} />
        <LabelPreview template={PLACE_TEMPLATE} data={LABEL_PLACE} copies={2} />
        <LabelPreview
          template={PART_TEMPLATE}
          data={LABEL_PART}
          caption="Sending to ZD420-203dpi…"
        />
      </Group>

      <Group title="Compartment map · Box 01, 6 × 4, merged E3-F4, B2 selected">
        <InverseBar meta="24 cells">Box 01 · Inserts &amp; nuts</InverseBar>
        <SelectableMap
          rows={4}
          cols={6}
          compartments={BOX_01}
          initial="b2"
          label="Box 01 compartments"
        />
        <CompartmentMapKey />
      </Group>

      <Group
        title="Place name · with its description, dropping under the name when 6rem is not left"
        className="block"
      >
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {[
            ["Box 01", "Screws & Nuts"],
            ["Drawer 2", "Hex & Torx"],
            ["Organiser box for small parts", "Socket head cap screws"],
            ["Bench", null],
          ].map(([name, description]) => (
            <li
              key={name}
              className="w-60 max-w-full rounded-md bg-surface p-2"
            >
              <PlaceName
                kind="box"
                name={name ?? ""}
                description={description}
              />
            </li>
          ))}
        </ul>
      </Group>

      <Group title="Bin grid · Drawer 2, 9 × 6 units, a split unit (F) and free units dashed">
        <InverseBar meta="9×6">Drawer 2 · Garage / Tool cabinet</InverseBar>
        <SelectableBinMap
          rows={12}
          cols={18}
          bins={toBinMap(DRAWER_2_BINS)}
          axes={binMapAxes(
            12,
            18,
            DRAWER_2_BINS.flatMap((b) =>
              b.rowIdx === null || b.colIdx === null
                ? []
                : [
                    {
                      rowIdx: b.rowIdx,
                      colIdx: b.colIdx,
                      rowSpan: b.rowSpan,
                      colSpan: b.colSpan,
                    },
                  ],
            ),
          )}
          label="Drawer 2 bins, back at the top"
        />
        <CompartmentMapKey free />
      </Group>

      <Group title="Compartment map · Box 02, selected + low and selected + out">
        <SelectableMap
          rows={3}
          cols={6}
          compartments={BOX_02}
          initial="a1"
          label="Box 02 compartments"
        />
        <SelectableMap
          rows={3}
          cols={6}
          compartments={BOX_02}
          initial="c2"
          label="Box 02 compartments, out selected"
        />
      </Group>

      <Group title="Compartment map · cell states, not selected / selected variants">
        <CompartmentMap
          rows={1}
          cols={4}
          compartments={STATE_STRIP}
          label="States, none selected"
        />
        <SelectableMap
          rows={1}
          cols={4}
          compartments={STATE_STRIP}
          initial="s2"
          label="Occupied selected"
        />
        <SelectableMap
          rows={1}
          cols={4}
          compartments={STATE_STRIP}
          initial="s3"
          label="Low selected"
        />
        <SelectableMap
          rows={1}
          cols={4}
          compartments={STATE_STRIP}
          initial="s4"
          label="Out selected"
        />
      </Group>

      <Group title="Compartment map · 10 columns, scrolls inside its box, I2 scrolled into view">
        <SelectableMap
          rows={3}
          cols={10}
          compartments={WIDE_BOX}
          initial="i2"
          label="Ten-column box"
        />
      </Group>

      <Group title="Phone header · top level and pushed">
        <div className="border border-line">
          <PhoneHeader
            phoneOnly={false}
            title="Inventory"
            actions={<IconButton icon={Plus} label="Add part" />}
          />
        </div>
        <div className="border border-line">
          <PhoneHeader
            phoneOnly={false}
            title="Box 01"
            subtitle="Inserts & nuts"
            back={{ href: "#back", to: "Inventory" }}
            actions={<IconButton icon={Printer} label="Print box label" />}
          />
        </div>
      </Group>

      <Group title="Tab bar · each tab active (Scan outlined when inactive)">
        <div className="flex flex-col gap-3">
          <TabBar active="inventory" />
          <TabBar active="places" />
          <TabBar active="scan" />
          <TabBar active="more" />
        </div>
      </Group>

      <Group title="Action bar · above tabs (in flow here), primary only">
        <ActionBar placement="inline">
          <Button size="lg" icon={ShoppingCart}>
            Reorder
          </Button>
          <Button size="lg" variant="primary" icon={Printer} className="flex-1">
            Print label
          </Button>
        </ActionBar>
        <ActionBar placement="inline">
          <Button size="lg" variant="primary" className="flex-1">
            Save and print label
          </Button>
        </ActionBar>
      </Group>

      <Group title="Settings nav" className="block">
        <SettingsNav active="printer" />
      </Group>

      <Group
        title="Phone frame · inventory list, action bar, tab bar"
        className="block"
      >
        <PhoneFrame
          label="Phone frame, inventory"
          bottom={
            <>
              <ActionBar placement="inline">
                <Button size="lg" icon={ShoppingCart}>
                  Reorder
                </Button>
                <Button
                  size="lg"
                  variant="primary"
                  icon={Printer}
                  className="flex-1"
                >
                  Print label
                </Button>
              </ActionBar>
              <TabBar active="inventory" />
            </>
          }
        >
          <PhoneHeader
            phoneOnly={false}
            title="Inventory"
            actions={<IconButton icon={Plus} label="Add part" />}
          />
          <div className="flex flex-col gap-3 px-4 pb-4">
            <SearchField
              label="Search inventory"
              defaultValue="m3"
              resultCount="4 results"
            />
            <SegmentedControl
              label="Filter inventory"
              value="all"
              items={[
                { value: "all", label: "All" },
                { value: "parts", label: "Parts" },
                { value: "tools", label: "Tools" },
                { value: "low", label: "Low 2" },
              ]}
            />
            <RowList label="Results">
              {M1_ROWS.map((part, index) => (
                <PartRow key={part.id} part={part} selected={index === 0} />
              ))}
            </RowList>
          </div>
        </PhoneFrame>
      </Group>

      <Group
        title="Phone frame · place, box with map, tab bar"
        className="block"
      >
        <PhoneFrame
          label="Phone frame, place"
          bottom={<TabBar active="places" />}
        >
          <PhoneHeader
            phoneOnly={false}
            title="Box 01"
            subtitle="Inserts & nuts"
            back={{ href: "#back", to: "Inventory" }}
          />
          <div className="flex flex-col gap-3 px-4 pb-4">
            <Breadcrumb
              items={[
                { label: "Office", href: "#office" },
                { label: "Shelf A", href: "#shelf" },
                { label: "Box 01" },
              ]}
            />
            <SelectableMap
              rows={4}
              cols={6}
              compartments={BOX_01}
              initial="b2"
              label="Box 01 map in a phone frame"
            />
            <div className="flex flex-col gap-2 border border-wall bg-surface p-4">
              <div className="flex items-center gap-2">
                <StockGlyph state="ok" />
                <span className="type-body-strong">B2 · Heat-set insert</span>
              </div>
              <p className="type-spec m-0 text-muted">M3×5×4 · 132 pcs</p>
              <div className="flex gap-2">
                <Button href="#open">Open</Button>
                <Button>Take out</Button>
              </div>
            </div>
            <p className="type-small m-0 text-muted">9 parts · 1 low</p>
          </div>
        </PhoneFrame>
      </Group>
    </div>
  );
}

const TABLE_COLUMNS: DataTableColumn[] = [
  {
    key: "stock",
    header: "Stock",
    width: "96px",
    sort: { direction: "none", href: "#sort-stock" },
  },
  {
    key: "name",
    header: "Name",
    sort: { direction: "ascending", href: "#sort-name" },
  },
  { key: "spec", header: "Spec", width: "104px" },
  { key: "place", header: "Place", width: "112px" },
  {
    key: "status",
    header: "Status",
    width: "128px",
    sort: { direction: "none", href: "#sort-status" },
  },
];

const FULL_COLUMNS: DataTableColumn[] = [
  { key: "stock", header: "Stock", width: "96px" },
  { key: "name", header: "Name" },
  { key: "spec", header: "Spec", width: "128px" },
  { key: "material", header: "Material", width: "104px" },
  { key: "min", header: "Minimum", width: "104px", align: "right" },
  { key: "place", header: "Place", width: "136px" },
  { key: "status", header: "Status", width: "136px" },
];

function tableRows(selectedId: string, full: boolean) {
  return PARTS.map((p) => ({
    id: p.id,
    selected: p.id === selectedId,
    cells: {
      stock: <StockCell quantity={p.qty} min={p.min} />,
      name: <RowLink href={`#${p.id}`}>{p.name}</RowLink>,
      spec: <span className="type-spec text-muted">{p.spec}</span>,
      material: <span className="type-small">{p.material}</span>,
      min: <span className="type-qty-sm">{p.min}</span>,
      place: <Chip kind="location">{p.place}</Chip>,
      status: <StatusCell quantity={p.qty} min={p.min} />,
    },
  })).concat(
    full
      ? [
          {
            id: "hex-driver",
            selected: false,
            cells: {
              stock: <StockCell quantity={1} />,
              name: <RowLink href="#hex-driver">2.5 mm hex driver</RowLink>,
              spec: <span />,
              material: <span />,
              min: <span className="type-small text-muted">none</span>,
              place: <Chip kind="location">Drawer 2</Chip>,
              status: <StatusCell quantity={1} />,
            },
          },
        ]
      : [],
  );
}

export function WideComposites() {
  return (
    <div className="flex flex-col gap-8">
      <Group
        title="Desktop shell · sidebar, top bar, table, detail panel (docked from 1440, overlay below)"
        className="block"
      >
        <div className="overflow-x-auto border border-wall">
          <div className="relative flex h-[960px] w-full min-w-[1024px] bg-bg text-ink">
            <div className="h-full">
              <Sidebar active="inventory" />
            </div>
            <div className="flex min-w-0 flex-1 flex-col">
              <TopBar
                printer={
                  <PrinterChip
                    state="ready"
                    name="ZD420-203dpi"
                    href="#printer"
                  />
                }
                addHref="#add"
                addVariant="primary"
              />
              <div className="flex items-center justify-between gap-4 px-6 pt-6 pb-4">
                <h2 className="type-h1 m-0">Inventory</h2>
                <div className="w-80">
                  <SegmentedControl
                    label="Filter inventory"
                    value="all"
                    items={[
                      { value: "all", label: "All" },
                      { value: "parts", label: "Parts" },
                      { value: "tools", label: "Tools" },
                      { value: "low", label: "Low 3" },
                    ]}
                  />
                </div>
              </div>
              <div className="px-6">
                <DataTable
                  caption="Inventory"
                  columns={TABLE_COLUMNS}
                  rows={tableRows("insert-m3", false)}
                />
              </div>
            </div>
            <DetailDock>
              <DetailPanel
                eyebrow="Part · 7K2Q9X"
                title="Heat-set insert"
                closeHref="#close"
              >
                <div className="flex items-center gap-3">
                  <PhotoFrame src={null} alt="No photo yet" size={72} />
                  <div className="flex min-w-0 flex-col gap-1">
                    <span className="type-spec text-muted">M3×5×4 · Brass</span>
                    <span className="flex items-center gap-2">
                      <StockGlyph state="ok" />
                      <span className="type-qty">132</span>
                      <span className="type-small text-muted">min 20</span>
                      <Chip kind="location">Box 01 / B2</Chip>
                    </span>
                  </div>
                </div>
                <QuantityStepper defaultValue={132} />
                <QuickAmounts amounts={[-5, -1, 1, 10, 50]} current={132} />
                <Breadcrumb
                  items={[
                    { label: "Office", href: "#o" },
                    { label: "Shelf A", href: "#s" },
                    { label: "Box 01", href: "#b" },
                    { label: "B2" },
                  ]}
                />
                <ReorderBlock
                  supplier="Bambu Lab"
                  productName="Round Threaded Brass Heat-Insert Nut"
                  code="AB012"
                  packSize={20}
                  storeUrl="https://store.example.com/products/round-threaded-brass-heat-insert-nut"
                />
                <LabelPreview
                  template={PART_TEMPLATE}
                  data={LABEL_PART}
                  copies={1}
                />
                <Button icon={Printer} block>
                  Print label
                </Button>
              </DetailPanel>
            </DetailDock>
          </div>
        </div>
      </Group>

      <Group
        title="Desktop table · every column, tool row, no selection"
        className="block"
      >
        <DataTable
          caption="All items"
          columns={FULL_COLUMNS}
          rows={tableRows("", true)}
        />
      </Group>

      <Group
        title="Settings nav, top bar and chips beside each other"
        className="block"
      >
        <div className="flex flex-wrap items-start gap-8">
          <div className="w-56">
            <SettingsNav active="api" />
          </div>
          <div className="relative min-w-0 flex-1 overflow-hidden border border-line">
            <TopBar
              printer={
                <PrinterChip
                  state="offline"
                  name="ZD420-203dpi"
                  href="#printer"
                />
              }
              addHref="#add"
            />
          </div>
        </div>
      </Group>

      <Group
        title="Wide compartment map · 12 columns fit at 1440 with 64 px rows (scrolls below that)"
        className="block"
      >
        <SelectableMap
          rows={3}
          cols={12}
          compartments={[
            {
              id: "a1",
              rowIdx: 0,
              colIdx: 0,
              state: "occupied",
              quantity: 210,
              itemName: "Hex nut M3",
              words: { size: "M3", name: "Hex nut" },
              itemCount: 1,
            },
            {
              id: "b2",
              rowIdx: 1,
              colIdx: 1,
              state: "occupied",
              quantity: 132,
              itemName: "Heat-set insert M3×5×4",
              words: { size: "M3×5×4", name: "Heat-set insert" },
              itemCount: 1,
            },
            {
              id: "e1",
              rowIdx: 0,
              colIdx: 4,
              state: "low",
              quantity: 6,
              itemName: "Socket cap screw M3×23",
              words: { size: "M3×23", name: "Socket cap screw" },
              itemCount: 1,
            },
            {
              id: "g2",
              rowIdx: 1,
              colIdx: 6,
              state: "out",
              itemName: "Button head screw M3×12",
              words: { size: "M3×12", name: "Button head screw" },
              itemCount: 1,
            },
            {
              id: "k1",
              rowIdx: 0,
              colIdx: 10,
              rowSpan: 2,
              colSpan: 2,
              state: "empty",
            },
          ]}
          initial="b2"
          label="Twelve-column box"
        />
      </Group>
    </div>
  );
}

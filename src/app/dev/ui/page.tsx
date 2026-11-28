import {
  ChevronLeft,
  Ellipsis,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import {
  Breadcrumb,
  Button,
  Card,
  Checkbox,
  Chip,
  CodeBlock,
  EmptyState,
  Icon,
  IconButton,
  InverseBar,
  KeyValue,
  KeyValueList,
  Lockup,
  Mark,
  Progress,
  Qty,
  QuantityStepper,
  QuickAmounts,
  SearchField,
  SegmentedControl,
  Select,
  Skeleton,
  StockGlyph,
  TextArea,
  TextField,
  ToastProvider,
  Toggle,
} from "@/components/ui";
import { PhoneComposites, WideComposites } from "./composites";
import {
  ChoiceDemos,
  OverlayDemos,
  QuantityDemo,
  SearchDemo,
  StaticToasts,
  ToastDemos,
} from "./interactive";

export const metadata: Metadata = {
  title: "UI check",
  robots: { index: false },
};

const KINDS = [
  { value: "all", label: "All" },
  { value: "parts", label: "Parts" },
  { value: "tools", label: "Tools" },
  { value: "low", label: "Low 3" },
];

const MCP_SNIPPET = `claude mcp add --transport http bindex \\
  https://bindex.example.com/mcp \\
  --header "Authorization: Bearer bdx_7Q2k…"`;

/** Temporary check page: every primitive in every state. The next builder extends it. */
export default function UiCheckPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <ToastProvider>
      <main className="min-h-screen bg-bg pb-24 text-ink">
        <div className="mx-auto flex max-w-[1440px] flex-col gap-12 px-4 py-6 lg:px-8">
          <header className="flex flex-col gap-1">
            <h1 className="type-h1">UI check</h1>
            <p className="type-small text-muted">
              Every primitive in every state. Phone column first (390 px), then
              the wide layout. Development only.
            </p>
          </header>

          <section aria-label="Phone column" className="flex flex-col gap-4">
            <h2 className="type-caps-label text-muted">Phone column · 390</h2>
            <div className="mx-auto w-full max-w-[390px] lg:border lg:border-line lg:p-4">
              <PhoneColumn />
            </div>
          </section>

          <section aria-label="Wide layout" className="flex flex-col gap-4">
            <h2 className="type-caps-label text-muted">Wide layout · 1440</h2>
            <WideLayout />
          </section>

          <section
            aria-label="Composites, phone column"
            className="flex flex-col gap-4"
          >
            <h2 className="type-caps-label text-muted">
              Composites · phone column · 390
            </h2>
            <div className="mx-auto w-full max-w-[390px] lg:border lg:border-line lg:p-4">
              <PhoneComposites />
            </div>
          </section>

          <section
            aria-label="Composites, wide layout"
            className="flex flex-col gap-4"
          >
            <h2 className="type-caps-label text-muted">
              Composites · wide layout · 1440
            </h2>
            <WideComposites />
          </section>
        </div>
      </main>
    </ToastProvider>
  );
}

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

function Row({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2">{children}</div>;
}

/** An inventory row composed from primitives, to check rhythm and the glyph column. */
function InventoryRow({
  name,
  spec,
  place,
  qty,
  state,
  min,
  selected,
  first,
}: {
  name: string;
  spec: string;
  place: string;
  qty: number;
  state: "ok" | "low" | "out";
  min?: number;
  selected?: boolean;
  first?: boolean;
}) {
  return (
    <li
      aria-current={selected ? "true" : undefined}
      className={`relative flex min-h-20 items-start gap-3 px-4 pb-3 ${
        first ? "pt-3" : "border-line border-t pt-[11px]"
      } ${selected ? "bg-accent-quiet" : "bg-surface"}`}
    >
      {selected && (
        <span
          aria-hidden="true"
          className="absolute top-1/2 left-1 size-2 -translate-y-1/2 bg-accent"
        />
      )}
      <span className="block size-12 flex-none rounded-md border border-line bg-surface-2" />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="type-body-strong truncate">{name}</span>
        <div className="flex min-w-0 items-center gap-2">
          <span className="type-spec min-w-0 truncate text-muted">{spec}</span>
          <Chip kind="location">{place}</Chip>
        </div>
      </div>
      <div className="flex flex-none flex-col items-end gap-1">
        <div className="flex items-center gap-2">
          <StockGlyph state={state} />
          <Qty value={qty} minChars={3} />
        </div>
        {state === "low" && <Chip kind="low" min={min} />}
        {state === "out" && <Chip kind="out" />}
      </div>
    </li>
  );
}

function PhoneColumn() {
  return (
    <div className="flex flex-col gap-8">
      <Group title="Brand">
        <Row>
          <Mark size={16} />
          <Mark size={24} />
          <Mark size={32} />
          <Mark size={48} />
        </Row>
        <Lockup height={32} />
        <Lockup height={24} />
      </Group>

      <Group title="Icons · 24 / 20 / 16 · 2 px stroke">
        <Row>
          <Icon icon={Printer} size={24} />
          <Icon icon={Printer} size={20} />
          <Icon icon={Printer} size={16} />
          <Icon icon={Plus} label="Add" />
        </Row>
      </Group>

      <Group title="Buttons · 52">
        <Row>
          <Button size="lg" variant="primary" icon={Printer}>
            Print label
          </Button>
          <Button size="lg">Reorder</Button>
          <Button size="lg" variant="ghost">
            Skip
          </Button>
        </Row>
        <Row>
          <Button size="lg" variant="primary" busy busyLabel="Printing…">
            Print label
          </Button>
          <Button size="lg" variant="primary" disabled>
            Save
          </Button>
        </Row>
      </Group>

      <Group title="Buttons · 44">
        <Row>
          <Button variant="primary">Save</Button>
          <Button>Cancel</Button>
          <Button variant="ghost">Skip</Button>
          <Button variant="danger" icon={Trash2}>
            Delete
          </Button>
          <Button variant="danger-ghost" icon={Trash2}>
            Revoke
          </Button>
        </Row>
        <Row>
          <Button disabled>Disabled</Button>
          <Button variant="ghost" disabled>
            Ghost off
          </Button>
          <Button variant="danger-ghost" disabled>
            Revoke
          </Button>
          <Button icon={RefreshCw} busy busyLabel="Testing…">
            Test
          </Button>
        </Row>
        <Row>
          <Button href="/dev/ui" variant="primary">
            Link button
          </Button>
          <Button
            href="https://example.com/product"
            target="_blank"
            rel="noreferrer"
          >
            Open store page
          </Button>
          <Button href="/dev/ui" disabled>
            Link off
          </Button>
        </Row>
        <Button block>Block button</Button>
        <Button variant="primary" block>
          Block primary
        </Button>
      </Group>

      <Group title="Icon buttons · 44 x 44">
        <Row>
          <IconButton icon={ChevronLeft} label="Back" />
          <IconButton icon={Pencil} label="Edit" />
          <IconButton icon={Plus} label="Add part" />
          <IconButton icon={Ellipsis} label="More actions" />
          <IconButton icon={Plus} label="Add (disabled)" disabled />
        </Row>
      </Group>

      <Group title="Chips · status">
        <Row>
          <Chip kind="low" min={50} />
          <Chip kind="low" />
          <Chip kind="out" />
          <Chip kind="counted" />
          <Chip kind="printed" />
        </Row>
      </Group>
      <Group title="Chips · location and source">
        <Row>
          <Chip kind="location">03 / A3-C4</Chip>
          <Chip kind="location">Box 01 / B2</Chip>
          <Chip kind="location">04 / C1</Chip>
        </Row>
        <Row>
          <Chip kind="source" source="photo" />
          <Chip kind="source" source="store" />
          <Chip kind="source" source="edited" />
        </Row>
      </Group>

      <Group title="Stock glyph · 20 / 24">
        <Row>
          <StockGlyph state="ok" size={20} />
          <StockGlyph state="low" size={20} />
          <StockGlyph state="out" size={20} />
          <StockGlyph state="ok" size={24} />
          <StockGlyph state="low" size={24} />
          <StockGlyph state="out" size={24} />
        </Row>
        <Row>
          <Qty value={120} size="sm" />
          <Qty value={46} size="md" />
          <Qty value={132} size="xl" unit="pcs" />
        </Row>
      </Group>

      <Group title="Rows (composition)" className="block">
        <ul className="m-0 list-none overflow-hidden rounded-lg border border-wall p-0">
          <InventoryRow
            first
            name="Heat-set insert"
            spec="M3×5×4"
            place="01 / B2"
            qty={132}
            state="ok"
            selected
          />
          <InventoryRow
            name="Socket cap screw"
            spec="M3×23"
            place="02 / A1"
            qty={6}
            state="low"
            min={10}
          />
          <InventoryRow
            name="Button head screw"
            spec="M3×12"
            place="02 / C2"
            qty={0}
            state="out"
          />
        </ul>
      </Group>

      <Group title="Quantity stepper · 52">
        <QuantityStepper defaultValue={46} />
        <QuantityStepper defaultValue={0} />
        <QuantityStepper defaultValue={5} disabled label="Locked quantity" />
        <QuantityDemo />
      </Group>

      <Group title="Quick amounts · 44">
        <QuickAmounts amounts={[-5, -1, 1, 10, 50]} />
        <QuickAmounts amounts={[-1, 1]} />
        <QuickAmounts amounts={[-5, -1, 1, 10, 50]} current={3} />
      </Group>

      <Group title="Text field">
        <TextField
          label="Name"
          defaultValue="Heat-set insert, brass"
          help="Printed on the label. Up to 24 characters."
        />
        <TextField
          label="Pack size"
          mono
          defaultValue="50 pcs"
          error="Enter a whole number, like 50."
        />
        <TextField
          label="Product code"
          mono
          defaultValue="AB012"
          disabled
          help="Locked while the store link is set."
        />
        <TextField label="Spec" mono placeholder="M3×5×4" />
        <TextArea
          label="Notes"
          help="Optional."
          placeholder="Where it came from"
        />
      </Group>

      <Group title="Select">
        <Select label="Location" defaultValue="b2">
          <option value="a3">Box 03 / A3-C4</option>
          <option value="b2">Box 01 / B2</option>
          <option value="d2">Tool cabinet / Drawer 2</option>
        </Select>
        <Select
          label="Compartment"
          disabled
          help="Pick a box first to list its compartments."
        >
          <option>Choose a box first</option>
        </Select>
        <Select label="Kind" error="Choose a kind.">
          <option>Part</option>
        </Select>
      </Group>

      <Group title="Toggle and checkbox">
        <Toggle label="Auto-print" defaultChecked />
        <Toggle label="Ask first" />
        <Toggle label="In a bag: print quantity on label" disabled />
        <Toggle label="Auto-print (on, locked)" disabled defaultChecked />
        <div className="flex flex-col">
          <Checkbox defaultChecked>Include tools</Checkbox>
          <Checkbox>Has link</Checkbox>
          <Checkbox disabled>Disabled</Checkbox>
          <Checkbox disabled defaultChecked>
            Disabled, checked
          </Checkbox>
        </div>
      </Group>

      <Group title="Segmented control and filter chips">
        <SegmentedControl
          items={KINDS}
          value="all"
          label="Filter inventory (static)"
        />
        <SegmentedControl
          items={KINDS.map((item) => ({
            ...item,
            href: `/dev/ui?kind=${item.value}`,
          }))}
          value="tools"
          label="Filter inventory (links)"
        />
        <ChoiceDemos />
      </Group>

      <Group title="Search field">
        <SearchDemo />
      </Group>

      <Group
        title="Card, ink bar, key-value list"
        className="flex flex-col gap-4"
      >
        <InverseBar meta="24 cells">Box 03 · Garage shelf 2</InverseBar>
        <Card eyebrow="Reorder">
          <KeyValueList>
            <KeyValue label="Supplier">Bambu Lab</KeyValue>
            <KeyValue label="Product code" mono>
              AB012
            </KeyValue>
            <KeyValue label="Pack size" mono>
              20 pcs
            </KeyValue>
          </KeyValueList>
          <Button block icon={Plus}>
            Open store page
          </Button>
        </Card>
        <Breadcrumb
          items={[
            { label: "Office", href: "/dev/ui" },
            { label: "Shelf A", href: "/dev/ui" },
            { label: "Box 01", href: "/dev/ui" },
            { label: "B2" },
          ]}
        />
      </Group>

      <Group title="Code block">
        <CodeBlock code={MCP_SNIPPET} title="Claude Code · terminal" />
      </Group>

      <Group title="Empty state">
        <EmptyState
          title="Nothing is low"
          action={<Button>Show all items</Button>}
        >
          Every part is above its minimum. Set a minimum on an item to see it
          here.
        </EmptyState>
      </Group>

      <Group title="Progress">
        <Progress
          value={18}
          max={24}
          label="Stock check progress"
          title="Box 03 · stock check"
        />
        <Progress
          value={24}
          max={24}
          label="Stock check progress"
          title="Box 03 · stock check"
        />
        <Progress
          value={112}
          max={240}
          label="Garage full check"
          title="Garage · full check"
        />
      </Group>

      <Group title="Toast">
        <StaticToasts />
        <ToastDemos />
      </Group>

      <Group title="Dialog and bottom sheet">
        <OverlayDemos />
      </Group>

      <Group title="Skeleton">
        <Card>
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-2/3" />
        </Card>
      </Group>
    </div>
  );
}

function WideLayout() {
  return (
    <div className="flex flex-col gap-8">
      <div className="grid grid-cols-[minmax(0,1fr)] items-center gap-4 lg:grid-cols-[minmax(0,480px)_minmax(0,1fr)_auto]">
        <SearchField label="Search inventory" defaultValue="" />
        <div className="max-w-[480px] lg:max-w-none">
          <SegmentedControl
            items={KINDS}
            value="all"
            label="Filter inventory (wide)"
          />
        </div>
        <Button variant="primary" icon={Plus} className="h-12">
          Add part
        </Button>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,1fr)_400px]">
        <Card flush as="div" className="hidden lg:flex">
          <div className="grid grid-cols-[88px_minmax(0,1.2fr)_minmax(0,1fr)_120px_160px] items-center border-line border-b bg-surface-2 px-4 type-caps-label text-muted h-10 rounded-t-[9px]">
            <span>Stock</span>
            <span>Name</span>
            <span>Spec</span>
            <span>Location</span>
            <span>Status</span>
          </div>
          {[
            {
              n: "Ball bearing",
              s: "608-2RS",
              l: "03 / C2",
              q: 6,
              st: "low" as const,
              m: 4,
            },
            {
              n: "Heat-set insert, brass",
              s: "M3×5×4",
              l: "01 / B2",
              q: 132,
              st: "ok" as const,
              sel: true,
            },
            {
              n: "Button head screw",
              s: "M3×12",
              l: "02 / C2",
              q: 0,
              st: "out" as const,
            },
            { n: "Hex nut", s: "M3", l: "01 / D1", q: 210, st: "ok" as const },
          ].map((row, index) => (
            <div
              key={row.n}
              aria-current={row.sel ? "true" : undefined}
              className={`relative grid h-14 grid-cols-[88px_minmax(0,1.2fr)_minmax(0,1fr)_120px_160px] items-center px-4 ${
                index > 0 ? "border-line border-t" : ""
              } ${row.sel ? "bg-accent-quiet" : ""}`}
            >
              {row.sel && (
                <span
                  aria-hidden="true"
                  className="absolute top-1/2 left-1 size-2 -translate-y-1/2 bg-accent"
                />
              )}
              <span className="flex items-center gap-2">
                <StockGlyph state={row.st} />
                <Qty value={row.q} size="sm" minChars={3} />
              </span>
              <span className="type-body-strong truncate">{row.n}</span>
              <span className="type-spec truncate text-muted">{row.s}</span>
              <span>
                <Chip kind="location">{row.l}</Chip>
              </span>
              <span>
                {row.st === "low" && <Chip kind="low" min={row.m} />}
                {row.st === "out" && <Chip kind="out" />}
              </span>
            </div>
          ))}
        </Card>

        <Card as="section">
          <div className="flex items-start justify-between gap-3">
            <div className="flex min-w-0 flex-col gap-1">
              <span className="type-caps-label text-muted">
                Part · HSI-M3-5-4
              </span>
              <h3 className="type-h2">Heat-set insert, brass</h3>
              <span className="type-spec text-muted">M3×5×4 · 20 pcs pack</span>
            </div>
            <IconButton icon={X} label="Close detail" />
          </div>
          <div className="flex items-center gap-2">
            <StockGlyph state="ok" size={24} />
            <Qty value={132} size="xl" />
            <span className="type-small text-muted">min 20</span>
            <Chip kind="location">Box 01 / B2</Chip>
          </div>
          <QuantityStepper defaultValue={132} />
          <QuickAmounts amounts={[-5, -1, 1, 10, 50]} />
          <KeyValueList>
            <KeyValue label="Supplier">Bambu Lab</KeyValue>
            <KeyValue label="Product code" mono>
              AB012
            </KeyValue>
          </KeyValueList>
          <Breadcrumb
            items={[
              { label: "Office", href: "/dev/ui" },
              { label: "Shelf A", href: "/dev/ui" },
              { label: "Box 01", href: "/dev/ui" },
              { label: "B2" },
            ]}
          />
          <Button icon={Printer} block>
            Print label
          </Button>
        </Card>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 md:grid-cols-2">
        <Card eyebrow="Printer">
          <TextField label="Printer name" defaultValue="ZD420-203dpi" />
          <TextField
            label="Address"
            mono
            defaultValue="192.0.2.10:9100"
            help="Host and port."
          />
          <Select label="Label size" defaultValue="35">
            <option value="35">35×15 mm</option>
            <option value="50">50×25 mm</option>
          </Select>
          <Toggle label="Print label after saving" defaultChecked />
          <Checkbox defaultChecked>Include tools</Checkbox>
          <div className="flex justify-end gap-2">
            <Button>Cancel</Button>
            <Button variant="primary">Save</Button>
          </div>
        </Card>
        <div className="flex flex-col gap-4">
          <InverseBar meta="24 cells">Box 01 · Inserts &amp; nuts</InverseBar>
          <Progress
            value={112}
            max={240}
            label="Garage full check"
            title="Garage · full check"
          />
          <Progress
            value={31}
            max={40}
            label="Box 01 stock check"
            title="Box 01 · stock check"
          />
          <CodeBlock code={MCP_SNIPPET} title="Claude Code · terminal" />
          <EmptyState title="No results" action={<Button>Clear search</Button>}>
            Nothing matches that. Try a spec like M3 or a code.
          </EmptyState>
          <div className="max-w-md">
            <StaticToasts only="success" />
          </div>
        </div>
      </div>
    </div>
  );
}

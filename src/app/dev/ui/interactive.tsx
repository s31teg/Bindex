"use client";

import { RefreshCw, Trash2 } from "lucide-react";
import { useState } from "react";
import { ScanResultSheet } from "@/components/scan-result-sheet";
import {
  BottomSheet,
  Button,
  Chip,
  ChoiceChips,
  Dialog,
  FilterChips,
  Qty,
  QuantityStepper,
  QuickAmounts,
  SearchField,
  SegmentedControl,
  StockGlyph,
  ToastView,
  useToast,
} from "@/components/ui";

const KINDS = [
  { value: "all", label: "All" },
  { value: "parts", label: "Parts" },
  { value: "tools", label: "Tools" },
  { value: "low", label: "Low 3" },
];

const SIZES = [
  { value: "all", label: "All sizes" },
  ...["M2", "M2.5", "M3", "M4", "M5", "M6", "M8", "M10", "M12"].map(
    (size, n) => ({
      value: size,
      label: size,
      detail: String(18 - n * 2),
      detailLabel: `${18 - n * 2} items`,
    }),
  ),
];

/** A busy button ignores the press, so it carries a handler: it has to be drawn from a client module. */
export function BusyPrintButton() {
  return (
    <Button size="lg" variant="primary" busy busyLabel="Printing…">
      Print label
    </Button>
  );
}

export function BusyTestButton() {
  return (
    <Button icon={RefreshCw} busy busyLabel="Testing…">
      Test
    </Button>
  );
}

/** Button-mode segmented control and filter chips with local state. */
export function ChoiceDemos() {
  const [segment, setSegment] = useState("all");
  const [chip, setChip] = useState("parts");
  const [size, setSize] = useState("M3");
  return (
    <div className="flex flex-col gap-4">
      <SegmentedControl
        items={KINDS}
        value={segment}
        onChange={setSegment}
        label="Filter inventory"
      />
      <FilterChips
        items={KINDS}
        value={chip}
        onChange={setChip}
        label="Filter by kind"
      />
      <ChoiceChips items={SIZES} value={size} onChange={setSize} label="Size" />
    </div>
  );
}

export function SearchDemo() {
  const [value, setValue] = useState("M3");
  return (
    <div className="flex flex-col gap-4">
      <SearchField label="Search inventory" resultCount="" />
      <SearchField
        label="Search inventory"
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onClear={() => setValue("")}
        resultCount={value ? "3 parts" : undefined}
      />
    </div>
  );
}

/** A stepper and quick amounts sharing one quantity, with an Undo toast on each change. */
export function QuantityDemo() {
  const toast = useToast();
  const [qty, setQty] = useState(46);
  function change(delta: number) {
    const before = qty;
    const next = Math.max(0, before + delta);
    setQty(next);
    toast.show({
      message: `${delta < 0 ? "Removed" : "Added"} ${Math.abs(delta)}. ${next} left.`,
      action: { label: "Undo", onAction: () => setQty(before) },
    });
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <StockGlyph
          state={qty === 0 ? "out" : qty <= 20 ? "low" : "ok"}
          size={24}
        />
        <Qty value={qty} size="xl" />
        <span className="type-small text-muted">left in</span>
        <Chip kind="location">Box 01 / B2</Chip>
      </div>
      <QuantityStepper value={qty} onChange={setQty} />
      <QuickAmounts
        amounts={[-5, -1, 1, 10, 50]}
        current={qty}
        onSelect={change}
      />
    </div>
  );
}

export function ToastDemos() {
  const toast = useToast();
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        onClick={() =>
          toast.show({
            message: "Removed 5. 41 left.",
            action: { label: "Undo", onAction: () => {} },
          })
        }
      >
        Success toast
      </Button>
      <Button
        onClick={() =>
          toast.show({
            kind: "error",
            message: "Printer offline. Not printed.",
            action: { label: "Retry", onAction: () => {} },
          })
        }
      >
        Error toast
      </Button>
    </div>
  );
}

const SCAN_DEMOS = {
  ok: {
    name: "Heat-set insert",
    spec: "M3×5×4",
    quantity: 132,
    min: 20,
    location: "Box 01 / B2",
  },
  low: {
    name: "Socket cap screw",
    spec: "M3×23",
    quantity: 6,
    min: 10,
    location: "Box 02 / A1",
  },
  out: {
    name: "Button head screw",
    spec: "M3×12",
    quantity: 0,
    min: 20,
    location: "Box 02 / C2",
  },
} as const;

export function OverlayDemos() {
  const [dialog, setDialog] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [scan, setScan] = useState<keyof typeof SCAN_DEMOS | null>(null);
  return (
    <div className="flex flex-wrap gap-2">
      <Button onClick={() => setDialog(true)} data-demo="open-dialog">
        Open dialog
      </Button>
      <Button onClick={() => setSheet(true)} data-demo="open-sheet">
        Open sheet
      </Button>
      {(["ok", "low", "out"] as const).map((variant) => (
        <Button
          key={variant}
          onClick={() => setScan(variant)}
          data-demo={`open-scan-${variant}`}
        >
          Scan result: {variant}
        </Button>
      ))}
      <ScanResultSheet
        open={scan !== null}
        onClose={() => setScan(null)}
        {...SCAN_DEMOS[scan ?? "ok"]}
        pictureChoice={null}
        photo={{ src: null }}
        openHref="#open-item"
        onReorder={() => setScan(null)}
      />
      <Dialog
        open={dialog}
        onClose={() => setDialog(false)}
        title="Delete Heat-set insert?"
        description="Removes the part, its 132 in stock and its history. Its printed labels stop working."
        footer={
          <>
            <Button onClick={() => setDialog(false)}>Cancel</Button>
            <Button
              variant="danger"
              icon={Trash2}
              onClick={() => setDialog(false)}
            >
              Delete part
            </Button>
          </>
        }
      />
      <BottomSheet
        open={sheet}
        onClose={() => setSheet(false)}
        title="Found it"
        footer={
          <>
            <Button size="lg" onClick={() => setSheet(false)}>
              Close
            </Button>
            <Button size="lg" variant="primary" onClick={() => setSheet(false)}>
              Open item
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-0.5">
          <p className="type-small text-ink">Heat-set insert</p>
          <p className="type-spec text-muted">M3×5×4</p>
        </div>
        <div className="flex items-center gap-2">
          <StockGlyph state="ok" size={24} />
          <Qty value={132} size="xl" />
          <Chip kind="location">Box 01 / B2</Chip>
        </div>
      </BottomSheet>
    </div>
  );
}

/** The toast strip drawn in place (the provider's own toast is fixed to the screen). */
export function StaticToasts({ only }: { only?: "success" }) {
  const noop = () => {};
  return (
    <div className="flex flex-col gap-3">
      <ToastView
        message="Removed 5. 41 left."
        action={{ label: "Undo", onAction: noop }}
      />
      {only !== "success" && (
        <>
          <ToastView
            kind="error"
            message="Printer offline. Not printed."
            action={{ label: "Retry", onAction: noop }}
            onDismiss={noop}
          />
          <ToastView kind="info" message="Label sent to ZD420-203dpi." />
        </>
      )}
    </div>
  );
}

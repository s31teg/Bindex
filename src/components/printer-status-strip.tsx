import { Printer, TriangleAlert, WifiOff } from "lucide-react";
import type { ReactNode } from "react";
import { Icon } from "@/components/ui";
import { cx } from "@/components/ui/cx";
import { Pressable } from "@/components/ui/pressable";

export type PrinterState = "ready" | "offline" | "out-of-labels" | "not-set-up";

const TITLES: Record<PrinterState, string> = {
  ready: "Printer ready",
  offline: "Printer offline",
  "out-of-labels": "Out of labels",
  "not-set-up": "Printer not set up",
};

/** The state in one or two words, for the compact chip. */
const SHORT: Record<PrinterState, string> = {
  ready: "Ready",
  offline: "Offline",
  "out-of-labels": "Out of labels",
  "not-set-up": "Not set up",
};

function Lead({ state }: { state: PrinterState }) {
  switch (state) {
    case "ready":
      // The ready square: the one place the in-stock green is used outside the glyph.
      return (
        <span
          aria-hidden="true"
          className="block size-3 flex-none bg-ok-glyph"
        />
      );
    case "offline":
      return <Icon icon={WifiOff} size={24} className="text-danger-text" />;
    case "out-of-labels":
      return <Icon icon={TriangleAlert} size={24} />;
    case "not-set-up":
      return <Icon icon={Printer} size={24} className="text-muted" />;
  }
}

export type PrinterStatusStripProps = {
  state: PrinterState;
  /** Mono detail line: "ZD420-203dpi · 35×15 mm", "192.0.2.10:9100". */
  detail?: string;
  /** One action: Test, Retry, Calibrate, Set up. A 44 px Button. */
  action?: ReactNode;
  className?: string;
};

/**
 * A 56 px printer status row: lead symbol, title, mono detail and one action.
 * role="status", so a change is announced. The state is always in words.
 */
export function PrinterStatusStrip({
  state,
  detail,
  action,
  className,
}: PrinterStatusStripProps) {
  const warn = state === "out-of-labels";
  return (
    <output
      data-printer-state={state}
      className={cx(
        "box-border flex min-h-14 w-full items-center gap-3 rounded-md border px-4 py-2",
        warn
          ? "border-warn-fill bg-warn-fill text-on-warn-fill"
          : "border-wall bg-surface text-ink",
        className,
      )}
    >
      <span className="flex w-6 flex-none items-center justify-center">
        <Lead state={state} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="type-body-strong truncate">{TITLES[state]}</span>
        {detail && (
          <span
            className={cx(
              "type-code truncate",
              warn ? "text-on-warn-fill" : "text-muted",
            )}
          >
            {detail}
          </span>
        )}
      </span>
      {action && <span className="flex-none">{action}</span>}
    </output>
  );
}

export type PrinterChipProps = {
  state: PrinterState;
  /** The printer's name, for example "ZD420-203dpi". */
  name?: string;
  /** The page it opens; a 44 px link. */
  href?: string;
  className?: string;
};

/** The compact printer status chip of the desktop top bar: "ZD420-203dpi · Ready". */
export function PrinterChip({
  state,
  name,
  href = "/settings/printer",
  className,
}: PrinterChipProps) {
  const text = name ? `${name} · ${SHORT[state]}` : SHORT[state];
  const warn = state === "out-of-labels";
  return (
    <Pressable
      href={href}
      data-printer-state={state}
      className={cx(
        "type-code box-border inline-flex h-11 flex-none items-center gap-2 whitespace-nowrap rounded-md border px-3 no-underline active:bg-surface-2",
        warn
          ? "border-warn-fill bg-warn-fill text-on-warn-fill"
          : "border-wall bg-surface text-ink",
        className,
      )}
    >
      {state === "ready" && (
        <span aria-hidden="true" className="block size-2 bg-ok-glyph" />
      )}
      {state === "offline" && (
        <Icon icon={WifiOff} size={16} className="text-danger-text" />
      )}
      {state === "out-of-labels" && <Icon icon={TriangleAlert} size={16} />}
      {state === "not-set-up" && (
        <Icon icon={Printer} size={16} className="text-muted" />
      )}
      <span>
        <span className="sr-only">Printer: </span>
        {text}
      </span>
    </Pressable>
  );
}

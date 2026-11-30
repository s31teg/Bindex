import {
  CircleHelp,
  Pause,
  Printer,
  TriangleAlert,
  WifiOff,
} from "lucide-react";
import type { ReactNode } from "react";
import { Icon } from "@/components/ui";
import { cx } from "@/components/ui/cx";
import { Ago } from "./ago";
import type { PrinterStateKind, PrinterStateView } from "./printer-state";

/** The states that need a person at the printer: drawn on the amber fill with dark ink. */
const NEEDS_PERSON: ReadonlySet<PrinterStateKind> = new Set([
  "paused",
  "out-of-labels",
  "head-open",
  "needs-attention",
]);

export function needsPerson(kind: PrinterStateKind): boolean {
  return NEEDS_PERSON.has(kind);
}

/** The symbol for a state. The words always sit beside it: colour is never the signal. */
export function StateLead({
  kind,
  size = 24,
}: {
  kind: PrinterStateKind;
  size?: 16 | 24;
}) {
  switch (kind) {
    case "ready":
      return (
        <span
          aria-hidden="true"
          className={cx(
            "block flex-none bg-ok-glyph",
            size === 24 ? "size-3" : "size-2",
          )}
        />
      );
    case "paused":
      return <Icon icon={Pause} size={size} />;
    case "not-answering":
      return <Icon icon={WifiOff} size={size} className="text-danger-text" />;
    case "not-checked":
      return <Icon icon={CircleHelp} size={size} className="text-muted" />;
    case "not-set-up":
      return <Icon icon={Printer} size={size} className="text-muted" />;
    default:
      return <Icon icon={TriangleAlert} size={size} />;
  }
}

export type PrinterStateStripProps = {
  view: PrinterStateView;
  /** Mono detail line: "Workshop Zebra · 35×15 mm". */
  detail?: string;
  /** A sentence under the title, in running type (the detail line is a mono value, not for sentences). */
  note?: string;
  /** One action, a 44 px control. */
  action?: ReactNode;
  className?: string;
};

/**
 * The printer's state as a strip: lead symbol, the state in words, a mono
 * detail line and when it was checked. role="status" so a change is announced.
 * Problems are listed in full sentences under the title.
 */
export function PrinterStateStrip({
  view,
  detail,
  note,
  action,
  className,
}: PrinterStateStripProps) {
  const warn = needsPerson(view.kind);
  return (
    <output
      data-printer-state={view.kind}
      className={cx(
        "box-border flex min-h-14 w-full flex-wrap items-start gap-3 rounded-md border px-4 py-3",
        warn
          ? "border-warn-fill bg-warn-fill text-on-warn-fill"
          : "border-wall bg-surface text-ink",
        className,
      )}
    >
      <span className="flex h-6 w-6 flex-none items-center justify-center">
        <StateLead kind={view.kind} />
      </span>
      <span className="flex min-w-0 flex-1 basis-32 flex-col gap-1">
        <span className="type-body-strong">{view.title}</span>
        {detail && (
          <span
            className={cx(
              "type-code break-words",
              warn ? "text-on-warn-fill" : "text-muted",
            )}
          >
            {detail}
          </span>
        )}
        {note && <span className="type-small">{note}</span>}
        {view.lines.map((line) => (
          <span key={line} className="type-small">
            {line}
          </span>
        ))}
        {view.warnings.map((line) => (
          <span key={line} className="type-small">
            {line}
          </span>
        ))}
        {view.checkedAt && (
          <span
            className={cx(
              "type-caption",
              warn ? "text-on-warn-fill" : "text-muted",
            )}
          >
            Checked <Ago iso={view.checkedAt} renderedAt={view.renderedAt} />
          </span>
        )}
      </span>
      {action && <span className="flex-none">{action}</span>}
    </output>
  );
}

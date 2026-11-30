import { cx } from "@/components/ui/cx";
import { Pressable } from "@/components/ui/pressable";
import {
  ageWords,
  isStale,
  type PrinterStateKind,
  STATE_TITLES,
} from "./printer-state";
import { needsPerson, StateLead } from "./printer-state-strip";

export type PrinterStateChipProps = {
  /** The printer's name; left out when there is no printer. */
  name?: string;
  kind: PrinterStateKind;
  /** ISO time of the stored check. A check older than an hour is dated, since it is not live. */
  checkedAt?: string | null;
  href?: string;
  className?: string;
  /** The page's clock: the chip is a server component, so the page reads it and passes it on. */
  now: Date;
};

/**
 * The desktop top-bar chip: "Workshop Zebra · Ready". Reads what the database
 * last stored, never the printer, so the age is shown once it is stale. With no
 * printer it reads "Set up printer".
 */
export function PrinterStateChip({
  name,
  kind,
  checkedAt = null,
  href = "/settings/printer",
  className,
  now,
}: PrinterStateChipProps) {
  const warn = needsPerson(kind);
  const stale =
    kind !== "not-set-up" && kind !== "not-checked" && isStale(checkedAt, now);
  const text =
    kind === "not-set-up"
      ? "Set up printer"
      : `${name ? `${name} · ` : ""}${STATE_TITLES[kind]}${stale ? ` · ${ageWords(checkedAt, now)}` : ""}`;
  return (
    <Pressable
      href={href}
      data-printer-state={kind}
      className={cx(
        "type-code box-border inline-flex h-11 max-w-72 flex-none items-center gap-2 rounded-md border px-3 no-underline active:bg-surface-2",
        warn
          ? "border-warn-fill bg-warn-fill text-on-warn-fill"
          : "border-wall bg-surface text-ink",
        className,
      )}
    >
      <StateLead kind={kind} size={16} />
      <span className="min-w-0 truncate">
        {kind !== "not-set-up" && <span className="sr-only">Printer: </span>}
        {text}
      </span>
    </Pressable>
  );
}

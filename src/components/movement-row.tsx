import type { ReactNode } from "react";
import { Button, Card } from "@/components/ui";
import { cx } from "@/components/ui/cx";
import type { MovementReason } from "@/lib/domain";
import { MONTHS_SHORT } from "@/lib/months";

export type MovementRowProps = {
  /** The signed change. Leave out for a count that records no change. */
  delta?: number;
  reason: MovementReason;
  /** The counted quantity, for a stock check: it takes the amount column ("116 Counted"). */
  counted?: number;
  /** A second line, for example "New pack from Bambu Lab". */
  detail?: string;
  /** When, already formatted ("Today 14:02", "12 Nov"); see formatMovementWhen. */
  when: string;
  /** The machine-readable time for the <time> element. */
  dateTime?: string;
  className?: string;
};

const REASON_WORDS: Record<MovementReason, string> = {
  initial: "Starting stock",
  receive: "Received",
  consume: "Used",
  adjust: "Adjusted",
  count: "Counted",
  move: "Moved",
};

/** What happened, in words: "Used", "Received", "Counted". The numbers sit in the amount column. */
export function movementTitle(reason: MovementReason): string {
  return REASON_WORDS[reason];
}

/**
 * The amount column: the counted quantity for a count ("116", unsigned: it is
 * what was found, not a change), otherwise the signed change ("−4", "+20"),
 * otherwise nothing.
 */
export function movementAmount(
  reason: MovementReason,
  delta?: number,
  counted?: number,
): string | null {
  if (reason === "count" && counted !== undefined) return String(counted);
  return delta === undefined ? null : signedAmount(delta);
}

/** Formats a signed amount with a true minus sign: -4 becomes "−4", 20 becomes "+20". */
export function signedAmount(delta: number): string {
  return delta < 0 ? `−${Math.abs(delta)}` : `+${delta}`;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

const two = (n: number): string => String(n).padStart(2, "0");

/**
 * When a movement happened: today shows the time ("Today 14:02"), the last
 * six days the weekday ("Mon 18:40"), anything older the date ("12 Nov").
 * Uses the local time zone of wherever it runs, so a client component writes it
 * only once hydrated (test/hydration-boundary.test.ts). `now` is the caller's
 * clock, never the function's own.
 */
export function formatMovementWhen(date: Date, now: Date): string {
  const startOfDay = (d: Date) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  const time = `${two(date.getHours())}:${two(date.getMinutes())}`;
  if (days === 0) return `Today ${time}`;
  if (days > 0 && days < 7) return `${WEEKDAYS[date.getDay()]} ${time}`;
  return `${date.getDate()} ${MONTHS_SHORT[date.getMonth()]}`;
}

/**
 * A static 48 px row in a "Recent movements" card: the signed amount in the
 * mono face (never coloured; the sign carries the direction; a count shows the
 * counted quantity instead, titled "Counted"), what happened over its detail,
 * and the time. Render it inside RowList as an `li`.
 */
export function MovementRow({
  delta,
  reason,
  counted,
  detail,
  when,
  dateTime,
  className,
}: MovementRowProps) {
  const title = movementTitle(reason);
  const amount = movementAmount(reason, delta, counted);
  const isCount = reason === "count" && counted !== undefined;
  return (
    <li
      className={cx(
        "m-0 box-border flex min-h-12 items-center gap-3 px-4 py-2 text-ink",
        className,
      )}
    >
      <span className="type-qty-sm w-12 flex-none text-right">
        {amount === null ? <span aria-hidden="true">{"–"}</span> : amount}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="type-small-strong truncate">
          {!isCount && delta !== undefined && (
            <span className="sr-only">
              {delta < 0 ? "Removed " : "Added "}
              {Math.abs(delta)}.{" "}
            </span>
          )}
          {title}
        </span>
        {detail && (
          <span className="type-caption truncate text-muted">{detail}</span>
        )}
      </span>
      <time
        dateTime={dateTime}
        className="type-code flex-none text-right text-muted"
      >
        {when}
      </time>
    </li>
  );
}

export type MovementListProps = {
  /** MovementRow elements. */
  children: ReactNode;
  /** Where "Show all" goes; shown when there are more movements than rows. */
  showAllHref?: string;
  className?: string;
};

/**
 * The "Recent movements" label card: a caps eyebrow, the rows with hairlines
 * between them, and a ghost "Show all" button when there are more.
 */
export function MovementList({
  children,
  showAllHref,
  className,
}: MovementListProps) {
  return (
    <Card eyebrow="Recent movements" className={className}>
      <ul className="m-0 flex list-none flex-col divide-y divide-line p-0 [&>li]:px-0">
        {children}
      </ul>
      {showAllHref && (
        <Button href={showAllHref} variant="ghost" block>
          Show all<span className="sr-only"> movements</span>
        </Button>
      )}
    </Card>
  );
}

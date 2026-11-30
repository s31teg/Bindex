import { ChevronRight } from "lucide-react";
import { Button, EmptyState, Icon, Progress } from "@/components/ui";
import { cx } from "@/components/ui/cx";
import { Pressable } from "@/components/ui/pressable";
import { formatWhen, linesText } from "./format";

export type CheckListEntry = {
  id: string;
  /** "Box 01". */
  name: string;
  /** "Office / Shelf A / Box 01". */
  path: string;
  status: "open" | "committed" | "abandoned";
  startedAt: string;
  total: number;
  counted: number;
  /** Open: counted lines Finish would change. Committed: the lines the commit changed. */
  differences: number;
  /** What a finished check wrote. */
  adjusted: number;
  totalAdded: number;
  totalRemoved: number;
};

/** A check in progress: the whole card is the link that resumes it. */
export function OpenCheckCard({
  check,
  now,
}: {
  check: CheckListEntry;
  /** The page's clock. */
  now: Date;
}) {
  return (
    <li className="m-0">
      <Pressable
        href={`/check/${check.id}`}
        className="box-border flex min-h-20 w-full flex-col gap-3 rounded-lg border border-wall bg-surface p-4 text-ink no-underline active:bg-surface-2"
      >
        {/* Stacked, so the progress has the whole width and the path is read in full, at 320 px too. */}
        <Progress
          value={check.counted}
          max={check.total}
          label={`${check.name} stock check progress`}
          title={check.name}
        />
        <span className="type-small break-words text-muted">
          {check.path === check.name ? "" : `${check.path} · `}
          started {formatWhen(check.startedAt, now)}
        </span>
        <span className="type-button flex min-h-11 items-center justify-end gap-1">
          Resume
          <Icon icon={ChevronRight} size={20} />
        </span>
      </Pressable>
    </li>
  );
}

/** What a finished or abandoned check came to, in words. */
export function resultText(check: CheckListEntry): string {
  if (check.status === "abandoned") return "Abandoned. No stock changed.";
  if (check.adjusted === 0) return "No stock changed.";
  const parts = [];
  if (check.totalAdded > 0) parts.push(`+${check.totalAdded}`);
  if (check.totalRemoved > 0) parts.push(`−${check.totalRemoved}`);
  const lines = `${linesText(check.adjusted)} changed`;
  return parts.length > 0 ? `${lines}: ${parts.join(" and ")} in total` : lines;
}

/** A past check: its place, when, and what it changed. A link to the summary. */
export function PastCheckRow({
  check,
  now,
  className,
}: {
  check: CheckListEntry;
  /** The page's clock. */
  now: Date;
  className?: string;
}) {
  return (
    <li className="m-0 flex">
      <Pressable
        href={`/check/${check.id}`}
        className={cx(
          "box-border flex min-h-18 min-w-0 flex-1 items-center gap-3 bg-surface px-4 py-3 text-ink no-underline active:bg-surface-2",
          className,
        )}
      >
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="type-body-strong truncate">{check.name}</span>
          <span className="type-small truncate text-muted">
            {formatWhen(check.startedAt, now)} · {linesText(check.counted)}{" "}
            counted
          </span>
          <span className="type-small truncate">{resultText(check)}</span>
        </span>
        <Icon icon={ChevronRight} size={20} className="flex-none text-muted" />
      </Pressable>
    </li>
  );
}

/** The start section on an empty database: nothing is stored anywhere, so there is nothing to count. */
export function NothingToCount() {
  return (
    <EmptyState
      title="Nothing to count yet"
      headingLevel={3}
      action={
        <Button variant="secondary" href="/places">
          Add a place
        </Button>
      }
    >
      Nothing is stored anywhere yet. Add a place and put parts in it, then
      count it here.
    </EmptyState>
  );
}

/** Past checks, before the first one is finished. */
export function NoPastChecks() {
  return (
    <EmptyState title="No past checks" headingLevel={3}>
      A finished check lists what it changed here.
    </EmptyState>
  );
}

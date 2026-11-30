import { Check, CircleAlert, X } from "lucide-react";
import { Icon } from "@/components/ui";
import { cx } from "@/components/ui/cx";
import { Ago } from "./ago";
import type { FormatRow, FormatState } from "./types";

const KIND_WORDS: Record<FormatRow["kind"], string> = {
  part: "Part label",
  place: "Place label",
  tool: "Tool label",
};

/**
 * What a format is for. The three 50 × 40 mm formats (BXW) serve every kind of
 * label, so they say the size, not a kind.
 */
export function formatDescription(
  format: Pick<FormatRow, "name" | "kind" | "tier">,
): string {
  if (format.name.startsWith("BXW")) {
    return `Label 50 × 40 mm, size ${format.tier}`;
  }
  return `${KIND_WORDS[format.kind]}${format.kind === "tool" ? "" : `, size ${format.tier}`}`;
}

const STATE_WORDS: Record<FormatState, string> = {
  installed: "Installed",
  outdated: "Out of date",
  missing: "Missing",
};

/** Installed, out of date or missing: a symbol and the word, never colour alone. */
export function FormatStateMark({ state }: { state: FormatState }) {
  return (
    <span
      data-format-state={state}
      className={cx(
        "type-chip inline-flex h-6 flex-none items-center gap-1 whitespace-nowrap rounded-sm px-2",
        state === "installed" && "bg-surface-2 text-ink",
        state === "outdated" && "bg-warn-fill text-on-warn-fill",
        state === "missing" && "border border-muted text-ink",
      )}
    >
      <Icon
        icon={
          state === "installed" ? Check : state === "outdated" ? CircleAlert : X
        }
        size={16}
      />
      {STATE_WORDS[state]}
    </span>
  );
}

export type FormatListProps = {
  formats: readonly FormatRow[];
  /** ISO time the server rendered at: the "now" the first render counts ages from (see Ago). */
  renderedAt: string;
  className?: string;
};

/**
 * The formats this printer should hold. The state is what Bindex last
 * recorded; "Install or verify" asks the printer and updates it.
 */
export function FormatList({
  formats,
  renderedAt,
  className,
}: FormatListProps) {
  return (
    <ul
      className={cx(
        "m-0 flex list-none flex-col rounded-md border border-wall p-0",
        className,
      )}
    >
      {formats.map((format) => (
        <li
          key={format.name}
          className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 border-line border-t px-3 py-2 first:border-t-0 min-[360px]:flex-nowrap"
        >
          <span className="type-code w-16 flex-none text-ink">
            {format.name}
          </span>
          <span className="order-last flex min-w-0 basis-full flex-col min-[360px]:order-none min-[360px]:flex-1 min-[360px]:basis-0">
            <span className="type-small text-ink">
              {formatDescription(format)}
            </span>
            <span className="type-caption text-muted">
              {format.verifiedAt ? (
                <>
                  Seen on the printer{" "}
                  <Ago iso={format.verifiedAt} renderedAt={renderedAt} />
                </>
              ) : (
                "Not seen on the printer yet"
              )}
            </span>
          </span>
          <span className="ml-auto flex-none min-[360px]:ml-0">
            <FormatStateMark state={format.state} />
          </span>
        </li>
      ))}
    </ul>
  );
}

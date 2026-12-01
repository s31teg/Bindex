import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { cx } from "./cx";
import { Icon } from "./icon";

type ChipBase = { className?: string };

export type ChipProps = ChipBase &
  (
    | {
        /**
         * LOW chip: "LOW · MIN 50", or "LOW · DEFAULT 10" when the minimum is
         * the default minimum. Amber fill, so it is a fill only, never text.
         */
        kind: "low";
        /** The minimum quantity (in force); leave out when none is known. */
        min?: number;
        /** The minimum is the default minimum: the chip says "default" in place of "min". */
        byDefault?: boolean;
      }
    | { kind: "out" }
    | { kind: "counted" }
    | { kind: "printed" }
    | {
        /** Location chip: the canonical code, a merged compartment by its range ("03 / A3-C4"). */
        kind: "location";
        children: ReactNode;
      }
    | {
        /** Where a field value came from. */
        kind: "source";
        source: "photo" | "store" | "edited";
      }
  );

const BASE =
  "type-chip inline-flex h-6 flex-none items-center gap-1 whitespace-nowrap rounded-sm px-2";

const SOURCE_TEXT = {
  photo: "from photo",
  store: "from store",
  edited: "edited",
} as const;

/**
 * A 24 px status chip. Chips are static labels, never buttons. Every chip
 * carries its meaning in words ("LOW · MIN 50", "LOW · DEFAULT 10", "OUT",
 * "COUNTED", "PRINTED"),
 * so state never relies on colour alone.
 */
export function Chip(props: ChipProps) {
  const { className } = props;
  switch (props.kind) {
    case "low":
      return (
        <span className={cx(BASE, "bg-warn-fill text-on-warn-fill", className)}>
          {props.min === undefined
            ? "Low"
            : props.byDefault
              ? `Low · default ${props.min}`
              : `Low · min ${props.min}`}
        </span>
      );
    case "out":
      return (
        <span
          className={cx(BASE, "bg-danger-fill text-on-danger-fill", className)}
        >
          Out
        </span>
      );
    case "counted":
    case "printed":
      return (
        <span className={cx(BASE, "bg-surface-2 text-ink", className)}>
          <Icon icon={Check} size={16} />
          {props.kind === "counted" ? "Counted" : "Printed"}
        </span>
      );
    case "location":
      return (
        <span
          className={cx(
            "type-code inline-flex h-6 flex-none items-center whitespace-nowrap rounded-sm bg-surface-2 px-2 text-ink",
            className,
          )}
        >
          {props.children}
        </span>
      );
    case "source":
      return (
        <span
          className={cx(
            BASE,
            "border border-muted px-[7px] text-muted",
            className,
          )}
        >
          {SOURCE_TEXT[props.source]}
        </span>
      );
  }
}

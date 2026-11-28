import type { ReactNode } from "react";
import { cx } from "./cx";

export type InverseBarProps = {
  /** The caps title, for example "Box 03 · Garage shelf 2". */
  children: ReactNode;
  /** A small count or note at the right, for example "24 cells". */
  meta?: ReactNode;
  className?: string;
};

/** A solid ink strip like the header of a printed label: box headers, the active place. */
export function InverseBar({ children, meta, className }: InverseBarProps) {
  return (
    <div
      className={cx(
        "box-border flex min-h-10 w-full items-center justify-between gap-3 rounded-md bg-inverse px-3 text-on-inverse",
        className,
      )}
    >
      <span className="type-caps-title">{children}</span>
      {meta && <span className="type-code text-muted-on-inverse">{meta}</span>}
    </div>
  );
}

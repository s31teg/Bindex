import type { ReactNode } from "react";
import { cx } from "./cx";

export type KeyValueListProps = {
  /** KeyValue rows. */
  children: ReactNode;
  className?: string;
};

/** A definition list of KeyValue rows, separated by hairlines. */
export function KeyValueList({ children, className }: KeyValueListProps) {
  return <dl className={cx("m-0 flex flex-col", className)}>{children}</dl>;
}

export type KeyValueProps = {
  label: string;
  children: ReactNode;
  /** Set specs, codes and counts in the mono spec role; words stay in body. */
  mono?: boolean;
};

/** One row of a KeyValueList: a muted key and a right-aligned value. */
export function KeyValue({ label, children, mono = false }: KeyValueProps) {
  return (
    <div className="grid grid-cols-[auto_1fr] border-line border-t first:border-t-0">
      <dt className="type-small py-2 pr-4 text-muted">{label}</dt>
      <dd
        className={cx(
          "m-0 py-2 text-right text-ink",
          mono ? "type-spec" : "type-body leading-5",
        )}
      >
        {children}
      </dd>
    </div>
  );
}

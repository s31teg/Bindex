import { type ReactNode, useId } from "react";
import { cx } from "@/components/ui/cx";

/**
 * A page section named by its small-caps h2. The heading's id comes from
 * useId (amendment 13: never a fixed id), so two sections, or the same section
 * twice, never share one.
 */
export function LabelledSection({
  heading,
  className,
  children,
}: {
  heading: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className={cx("flex flex-col gap-2", className)}
    >
      <h2 id={id} className="type-caps-label m-0 text-muted">
        {heading}
      </h2>
      {children}
    </section>
  );
}

import type { ReactNode } from "react";

export type VisuallyHiddenProps = {
  children: ReactNode;
  as?: "span" | "div";
};

/** Text for screen readers only. */
export function VisuallyHidden({
  children,
  as: Tag = "span",
}: VisuallyHiddenProps) {
  return <Tag className="sr-only">{children}</Tag>;
}

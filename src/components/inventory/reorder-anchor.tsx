"use client";

import { ShoppingCart } from "lucide-react";
import {
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useRef,
} from "react";
import { Button } from "@/components/ui";
import { cx } from "@/components/ui/cx";

/**
 * Lets the item page's action bar jump to the reorder card. The scope holds a
 * ref to the card; the Reorder button scrolls to it. A link ending in
 * `#reorder` (the reorder list uses them) lands on the card two ways: the
 * scope looks for that hash once the script has run, and, inside a scope
 * (the item page only; the desktop panel has none), the card carries
 * `id="reorder"`, so the address lands on it with the script off too. A page
 * the router keeps hidden may hold a second `#reorder`; then the script, not
 * the id, does the work.
 */
const TargetRef = createContext<RefObject<HTMLDivElement | null> | null>(null);

export const REORDER_HASH = "#reorder";

export function ReorderScope({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (window.location.hash === REORDER_HASH) {
      ref.current?.scrollIntoView({ block: "start" });
    }
  }, []);
  return <TargetRef value={ref}>{children}</TargetRef>;
}

/** The reorder card: where the Reorder button scrolls to. */
export function ReorderTarget({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const ref = useContext(TargetRef);
  return (
    <div
      ref={ref}
      id={ref ? REORDER_HASH.slice(1) : undefined}
      className={cx("scroll-mt-4", className)}
    >
      {children}
    </div>
  );
}

/** The action bar's secondary Reorder button: scrolls to the reorder card. */
export function ReorderJump() {
  const ref = useContext(TargetRef);
  return (
    <Button
      variant="secondary"
      size="lg"
      icon={ShoppingCart}
      onClick={() => ref?.current?.scrollIntoView({ block: "start" })}
    >
      Reorder
    </Button>
  );
}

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
 * Lets the item page's action bar jump to the reorder card without an element
 * id (ids come from useId, never a fixed name, so the page and its desktop
 * panel can never carry two of one). The scope holds a ref to the card;
 * the Reorder button scrolls to it. A link ending in `#reorder` (the reorder
 * list uses them) still lands on the card: the scope looks for that hash.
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
    <div ref={ref} className={cx("scroll-mt-4", className)}>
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

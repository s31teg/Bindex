import type { ReactNode } from "react";
import AppLayout from "@/app/(app)/layout";

/**
 * The page a printed label opens. It sits outside the (app) group so the
 * address stays short (/i/<code>), and wears the same shell: sidebar, top bar
 * with the printer chip, the tab bar with Inventory active and the one toast
 * host. It is the signed-in layout itself, so the two cannot drift apart.
 */
export default function ItemLayout({ children }: { children: ReactNode }) {
  return <AppLayout>{children}</AppLayout>;
}

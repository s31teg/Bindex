import type { Metadata } from "next";
import { StatusScreen } from "@/components/status/status-screen";
import { Button } from "@/components/ui";

export const metadata: Metadata = { title: "Page not found" };

/** An address that is no page of Bindex: the lockup, one sentence, the way back. */
export default function NotFound() {
  return (
    <StatusScreen
      title="Page not found"
      action={
        <Button variant="secondary" href="/inventory">
          Go to Inventory
        </Button>
      }
    >
      There is no page at this address. It may have moved, or the link may be
      mistyped.
    </StatusScreen>
  );
}

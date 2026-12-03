import { connection } from "next/server";
import type { ReactNode } from "react";
import { LabelBlockNotice } from "@/components/printing/label-block-notice";
import { LabelControls } from "@/components/printing/label-controls";
import { Card } from "@/components/ui";
import { getDb } from "@/server/db/client";
import {
  calibrateForRollAction,
  printLabelAction,
  saveLabelQtyAction,
  setRollAction,
} from "../labels/actions";
import { loadLabelBlock } from "../labels/block";

export { previewGlyphRatio } from "../labels/block";

export type LabelTarget = { itemId: string } | { locationId: string };

/**
 * The label block shown on an item or place page: the preview of its label
 * (and of its 50 × 40 mm label, when that size is on) with any warnings, the bag quantity for a part, the copies, and
 * Print label (on the default printer) or Print in browser. Pages render
 * `<LabelPanel target={...} />` under their own <Suspense>. The data comes
 * from `loadLabelBlock`, the same function the part-label sheet's server
 * action calls.
 *
 * With no label address set printing is refused, so the block says so and
 * links to where to set it.
 */
export async function LabelPanel({
  target,
  primary = false,
  barLead,
  from,
}: {
  target: LabelTarget;
  /**
   * Whether Print label is the screen's one primary button. Off by default
   * (secondary): the item page and the inventory detail panel pass it.
   */
  primary?: boolean;
  /**
   * With `primary`, on a phone: the secondary button that goes beside Print
   * label in an ActionBar above the tab bar (item detail: Reorder). Leave it
   * out for Print label to stay in the card.
   */
  barLead?: ReactNode;
  /**
   * The page the block is drawn on when it is not the label's own page (the
   * Inventory panel): Print in browser and Label settings return there.
   */
  from?: string;
}) {
  await connection();
  const block = await loadLabelBlock(getDb(), target);

  if (block.status === "not-found") return null;
  if (block.status !== "ready") {
    return (
      <Card eyebrow="Label">
        <LabelBlockNotice block={block} from={from} />
      </Card>
    );
  }
  return (
    <Card eyebrow="Label">
      <LabelControls
        {...block.controls}
        primary={primary}
        barLead={barLead}
        from={from}
        printAction={printLabelAction}
        saveQtyAction={saveLabelQtyAction}
        rollActions={{
          calibrate: calibrateForRollAction,
          setRoll: setRollAction,
        }}
      />
    </Card>
  );
}

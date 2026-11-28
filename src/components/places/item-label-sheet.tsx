"use client";

import { Printer } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  loadLabelBlockAction,
  printLabelAction,
  saveLabelQtyAction,
} from "@/app/(app)/labels/actions";
import type { LabelBlockData } from "@/components/printing/label-block";
import { LabelBlockNotice } from "@/components/printing/label-block-notice";
import { LabelControls } from "@/components/printing/label-controls";
import { BottomSheet, Button, Skeleton } from "@/components/ui";
import {
  itemLabelTitle,
  printLabelName,
  reloadingAfterSave,
} from "./item-label-logic";
import type { CompartmentItem } from "./model";

type Loaded =
  | { phase: "loading" }
  | { phase: "failed" }
  | { phase: "loaded"; block: LabelBlockData };

/**
 * Loads the label block of an item when it mounts. `reload` fetches it again
 * without going back to the skeleton and says whether it worked.
 */
function useLabelBlock(itemId: string) {
  const [state, setState] = useState<Loaded>({ phase: "loading" });
  const [attempt, setAttempt] = useState(0);

  const fetchBlock = useCallback(async (): Promise<LabelBlockData | null> => {
    try {
      const result = await loadLabelBlockAction({ itemId });
      return result.ok ? result.data : null;
    } catch {
      return null;
    }
  }, [itemId]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` is how Try again starts another load
  useEffect(() => {
    let live = true;
    setState({ phase: "loading" });
    void fetchBlock().then((block) => {
      if (live)
        setState(block ? { phase: "loaded", block } : { phase: "failed" });
    });
    return () => {
      live = false;
    };
  }, [fetchBlock, attempt]);

  const reload = useCallback(async (): Promise<boolean> => {
    const block = await fetchBlock();
    if (block) setState({ phase: "loaded", block });
    return block !== null;
  }, [fetchBlock]);

  return { state, reload, tryAgain: () => setAttempt((n) => n + 1) };
}

/** The sheet's content. Mounted only while the sheet is open, so each opening loads current data. */
function LabelSheetBody({ itemId }: { itemId: string }) {
  const { state, reload, tryAgain } = useLabelBlock(itemId);
  // A save in the sheet loads the block again, so the preview is what will print.
  const saveQtyAction = useMemo(
    () => reloadingAfterSave(saveLabelQtyAction, reload),
    [reload],
  );

  if (state.phase === "loading") {
    return <Skeleton className="h-40 w-full" />;
  }
  if (state.phase === "failed") {
    return (
      <div className="flex flex-col gap-3" role="alert">
        <p className="type-body m-0">The label could not be loaded.</p>
        <Button onClick={tryAgain}>Try again</Button>
      </div>
    );
  }
  const { block } = state;
  if (block.status === "ready") {
    return (
      <LabelControls
        {...block.controls}
        primary
        printAction={printLabelAction}
        saveQtyAction={saveQtyAction}
      />
    );
  }
  if (block.status === "not-found") {
    return <p className="type-body m-0">This item is no longer in the app.</p>;
  }
  return (
    <div className="flex flex-col gap-3">
      <LabelBlockNotice block={block} />
    </div>
  );
}

/**
 * "Print label" on an item of a compartment: opens that item's label block
 * (the one its page shows in its Label card) in a sheet titled "Part label" or
 * "Tool label". The block is loaded when the sheet opens.
 */
export function ItemLabelSheet({ item }: { item: CompartmentItem }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        icon={Printer}
        block
        aria-label={printLabelName(item)}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        Print label
      </Button>
      <BottomSheet
        open={open}
        onClose={() => setOpen(false)}
        title={itemLabelTitle(item.kind)}
      >
        {open && <LabelSheetBody itemId={item.itemId} />}
      </BottomSheet>
    </>
  );
}

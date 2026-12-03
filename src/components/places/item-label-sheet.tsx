"use client";

import { Printer } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  calibrateForRollAction,
  loadLabelBlockAction,
  printLabelAction,
  saveLabelQtyAction,
  setRollAction,
} from "@/app/(app)/labels/actions";
import type { LabelBlockData } from "@/components/printing/label-block";
import { LabelBlockNotice } from "@/components/printing/label-block-notice";
import { LabelControls } from "@/components/printing/label-controls";
import { LabelSheetContext } from "@/components/printing/label-sheet-context";
import { ResultNote } from "@/components/printing/note";
import {
  BottomSheet,
  Button,
  Skeleton,
  useToast,
  VisuallyHidden,
} from "@/components/ui";
import { fromOfHref } from "@/lib/navigation/from";
import {
  asSentence,
  itemLabelTitle,
  type LoadFailure,
  loadFailure,
  printLabelName,
  reloadingAfterSave,
  STALE_PREVIEW,
  UNREACHABLE_LOAD,
} from "./item-label-logic";
import type { CompartmentItem } from "./model";

/** What a label sheet loads the block of: an item, or a place (a bin). */
type LabelSheetTarget = { itemId: string } | { locationId: string };

type Loaded =
  | { phase: "loading" }
  | { phase: "failed"; failure: LoadFailure }
  | { phase: "loaded"; block: LabelBlockData };

type Fetched = { block: LabelBlockData } | { failure: LoadFailure };

/** The page the person is on, as a path and query, for the sign-in link to come back to. */
function currentPage(): string {
  return `${window.location.pathname}${window.location.search}`;
}

/**
 * Loads the label block of an item when it mounts. `reload` fetches it again
 * without going back to the skeleton and says whether it worked. Every load
 * is numbered, and only the newest one may change what is shown: an older
 * answer that arrives late is dropped, not shown over a newer one.
 */
function useLabelBlock(target: LabelSheetTarget) {
  const [state, setState] = useState<Loaded>({ phase: "loading" });
  const [attempt, setAttempt] = useState(0);
  const newest = useRef(0);
  const closed = useRef(false);

  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
    };
  }, []);

  const fetchBlock = useCallback(async (): Promise<Fetched> => {
    try {
      const result = await loadLabelBlockAction(target);
      return result.ok
        ? { block: result.data }
        : { failure: loadFailure(result, currentPage()) };
    } catch {
      return { failure: { message: UNREACHABLE_LOAD, signInHref: null } };
    }
  }, [target]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` is how Try again starts another load
  useEffect(() => {
    const mine = ++newest.current;
    setState({ phase: "loading" });
    void fetchBlock().then((fetched) => {
      if (mine !== newest.current || closed.current) return;
      setState(
        "block" in fetched
          ? { phase: "loaded", block: fetched.block }
          : { phase: "failed", failure: fetched.failure },
      );
    });
  }, [fetchBlock, attempt]);

  /** True when the preview is current: the load worked, or a newer one took over. */
  const reload = useCallback(async (): Promise<boolean> => {
    const mine = ++newest.current;
    const fetched = await fetchBlock();
    if (closed.current || mine !== newest.current) return true;
    if (!("block" in fetched)) return false;
    setState({ phase: "loaded", block: fetched.block });
    return true;
  }, [fetchBlock]);

  return { state, reload, tryAgain: () => setAttempt((n) => n + 1) };
}

/** What shows while the block loads: a placeholder, and the same in words for a screen reader. */
export function LabelSheetLoading() {
  return (
    <output className="block">
      <Skeleton className="h-40 w-full" />
      <VisuallyHidden>Loading the label…</VisuallyHidden>
    </output>
  );
}

/**
 * Why the block could not be loaded, in the action's own words. With the
 * session gone, Try again could never work: there is a link to sign in that
 * comes back to this page instead.
 */
export function LabelSheetFailure({
  failure,
  onTryAgain,
}: {
  failure: LoadFailure;
  onTryAgain: () => void;
}) {
  return (
    <div className="flex flex-col gap-3" role="alert">
      <p className="type-body m-0">
        The label could not be loaded. {asSentence(failure.message)}
      </p>
      {failure.signInHref ? (
        <a
          href={failure.signInHref}
          className="inline-flex min-h-11 items-center text-accent underline underline-offset-2"
        >
          Sign in
        </a>
      ) : (
        <Button onClick={onTryAgain}>Try again</Button>
      )}
    </div>
  );
}

/** The sheet's content. Mounted only while the sheet is open, so each opening loads current data. */
function LabelSheetBody({
  target,
  from,
}: {
  target: LabelSheetTarget;
  /** The page the sheet is drawn on: Print in browser and Label settings come back to it. */
  from: string | null;
}) {
  const { state, reload, tryAgain } = useLabelBlock(target);
  const [stale, setStale] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  // A save in the sheet loads the block again, so the preview is what will print.
  const saveQtyAction = useMemo(
    () =>
      reloadingAfterSave(saveLabelQtyAction, reload, (fresh) =>
        setStale(!fresh),
      ),
    [reload],
  );
  // "The 50 × 40 mm roll is in" changes what the block says (the roll line and
  // which button is the primary), so the block is loaded again after it.
  const rollActions = useMemo(
    () => ({
      calibrate: calibrateForRollAction,
      setRoll: reloadingAfterSave(setRollAction, reload, (fresh) =>
        setStale(!fresh),
      ),
    }),
    [reload],
  );

  function retry() {
    // The button goes while it loads: keep focus in the sheet, on its content.
    body.current?.focus();
    setStale(false);
    tryAgain();
  }

  return (
    <div ref={body} tabIndex={-1} className="outline-none">
      <LabelSheetContent
        state={state}
        onTryAgain={retry}
        saveQtyAction={saveQtyAction}
        rollActions={rollActions}
        stale={stale}
        from={from}
      />
    </div>
  );
}

function LabelSheetContent({
  state,
  onTryAgain,
  saveQtyAction,
  rollActions,
  stale,
  from,
}: {
  state: Loaded;
  onTryAgain: () => void;
  saveQtyAction: Parameters<typeof LabelControls>[0]["saveQtyAction"];
  rollActions: Parameters<typeof LabelControls>[0]["rollActions"];
  stale: boolean;
  from: string | null;
}) {
  if (state.phase === "loading") return <LabelSheetLoading />;
  if (state.phase === "failed") {
    return (
      <LabelSheetFailure failure={state.failure} onTryAgain={onTryAgain} />
    );
  }
  const { block } = state;
  if (block.status === "ready") {
    return (
      <div className="flex flex-col gap-3">
        <LabelControls
          {...block.controls}
          primary
          printAction={printLabelAction}
          saveQtyAction={saveQtyAction}
          rollActions={rollActions}
          from={from}
        />
        {stale && <ResultNote note={{ tone: "warn", text: STALE_PREVIEW }} />}
      </div>
    );
  }
  if (block.status === "not-found") {
    return <p className="type-body m-0">This item is no longer in the app.</p>;
  }
  return (
    <div className="flex flex-col gap-3">
      <LabelBlockNotice block={block} from={from} />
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
  const toast = useToast();
  const itemTarget = useMemo(() => ({ itemId: item.itemId }), [item.itemId]);
  // After a label is sent the block asks the sheet to close; the sentence it
  // was told stays as a toast that is not announced again.
  const sheet = useMemo(
    () => ({
      close: (toastText: string) => {
        setOpen(false);
        toast.show({ message: toastText, kind: "success", announce: false });
      },
    }),
    [toast],
  );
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
        {open && (
          <LabelSheetContext.Provider value={sheet}>
            <LabelSheetBody
              target={itemTarget}
              // The item's link names the page this card is drawn on.
              from={fromOfHref(item.href)}
            />
          </LabelSheetContext.Provider>
        )}
      </BottomSheet>
    </>
  );
}

/**
 * "Print bin label" on the selected bin of a drawer: opens that bin's label
 * block (the one its own page shows) in a sheet titled "Bin label". The block
 * is loaded when the sheet opens.
 */
export function BinLabelSheet({
  binId,
  binName,
  from,
}: {
  binId: string;
  binName: string;
  /** The drawer's own address with this bin chosen: Print in browser comes back to it. */
  from: string;
}) {
  const [open, setOpen] = useState(false);
  const toast = useToast();
  const target = useMemo(() => ({ locationId: binId }), [binId]);
  const sheet = useMemo(
    () => ({
      close: (toastText: string) => {
        setOpen(false);
        toast.show({ message: toastText, kind: "success", announce: false });
      },
    }),
    [toast],
  );
  return (
    <>
      <Button
        icon={Printer}
        block
        aria-label={`Print bin label for ${binName}`}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        Print bin label
      </Button>
      <BottomSheet open={open} onClose={() => setOpen(false)} title="Bin label">
        {open && (
          <LabelSheetContext.Provider value={sheet}>
            <LabelSheetBody target={target} from={from} />
          </LabelSheetContext.Provider>
        )}
      </BottomSheet>
    </>
  );
}

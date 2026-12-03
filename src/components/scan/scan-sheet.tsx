"use client";

import { Button } from "@/components/ui";
import { BottomSheet } from "@/components/ui/bottom-sheet";
import { withFrom } from "@/lib/navigation/from";
import { InventoryRow } from "../inventory-row";
import { RowList } from "../row-list";
import { ScanResultPanel } from "../scan-result-sheet";
import { DONE_REGION, DoneNote } from "./done-note";
import type { ScanItem, ScanLookup } from "./types";

/**
 * What the sheet says about the last quick amount. `ok` is a change that has just been made (or taken back): the
 * green note. `error` is a refusal or no answer and keeps its look.
 */
export type SheetStatus = {
  kind: "ok" | "error";
  message: string;
  /** Present for a change that can be taken back. */
  undo?: () => void;
};

/** A result that needs the sheet (a place or a check line navigates instead). */
export type SheetResult = Extract<
  ScanLookup,
  { kind: "item" | "matches" | "unknown-label" | "no-check" }
>;

export function isSheetResult(lookup: ScanLookup): lookup is SheetResult {
  return (
    lookup.kind === "item" ||
    lookup.kind === "matches" ||
    lookup.kind === "unknown-label" ||
    lookup.kind === "no-check"
  );
}

export type ScanSheetProps = {
  result: SheetResult | null;
  onClose: () => void;
  onAmount: (item: ScanItem, amount: number) => void;
  onStartCheck: (placeCode: string) => void;
  status: SheetStatus | null;
};

/** The place as the chip shows it: "Box 01 / B2", plus how many other places hold some. */
function placeText(item: ScanItem): string {
  return item.otherPlaces > 0
    ? `${item.location} +${item.otherPlaces}`
    : item.location;
}

function titleFor(result: SheetResult | null): string {
  switch (result?.kind) {
    case "matches":
      return "Not a Bindex label";
    case "unknown-label":
      return "Label not found";
    case "no-check":
      return "No stock check open";
    default:
      return "Found it";
  }
}

/**
 * The dark scan-result sheet. An item shows the shared result panel with quick
 * amounts; a search for a shop barcode lists what matched; an unknown label and
 * a Count scan with no open check say so in a sentence. Feedback for a quick
 * amount sits inside the sheet, because a modal sheet covers the toasts.
 */
export function ScanSheet({
  result,
  onClose,
  onAmount,
  onStartCheck,
  status,
}: ScanSheetProps) {
  return (
    <BottomSheet
      open={result !== null}
      onClose={onClose}
      title={titleFor(result)}
    >
      {result?.kind === "item" && (
        <>
          <ScanResultPanel
            name={result.item.name}
            spec={result.item.spec}
            material={result.item.material}
            pictureChoice={result.item.pictureChoice}
            kind={result.item.kind}
            photo={{ src: result.item.photoSrc }}
            quantity={result.item.quantity}
            min={result.item.min}
            minByDefault={result.item.minByDefault}
            state={result.item.state}
            location={placeText(result.item)}
            amounts={result.item.amounts}
            onAmount={(amount) => onAmount(result.item, amount)}
            openHref={result.item.href}
            reorderHref={withFrom("/reorder", "/scan")}
          />
          {status && (
            <div
              role={status.kind === "error" ? "alert" : "status"}
              aria-atomic="true"
              data-scan="status"
              className={
                status.kind === "ok"
                  ? DONE_REGION
                  : "type-small flex min-h-11 items-center justify-between gap-3 text-ink"
              }
            >
              {status.kind === "ok" ? (
                <DoneNote
                  text={status.message}
                  undo={status.undo}
                  place="line"
                />
              ) : (
                <>
                  <span className="font-semibold">{status.message}</span>
                  {status.undo && (
                    <Button variant="ghost" onClick={status.undo}>
                      Undo
                    </Button>
                  )}
                </>
              )}
            </div>
          )}
        </>
      )}
      {result?.kind === "matches" && (
        <>
          {result.items.length > 0 ? (
            <>
              <p className="type-body m-0 text-muted">
                {result.total === 1
                  ? "1 part matches"
                  : `${result.total} parts match`}{" "}
                <span className="type-code text-ink">{result.query}</span>
              </p>
              <RowList label="Matches">
                {result.items.map((item) => (
                  <InventoryRow
                    key={item.id}
                    href={item.href}
                    name={item.name}
                    kind={item.kind}
                    spec={item.spec}
                    material={item.material}
                    pictureChoice={item.pictureChoice}
                    location={item.location}
                    quantity={item.quantity}
                    min={item.min}
                    minByDefault={item.minByDefault}
                    state={item.state}
                    photo={{ src: item.photoSrc }}
                  />
                ))}
              </RowList>
            </>
          ) : (
            <p className="type-body m-0 text-muted">
              Nothing in the inventory matches{" "}
              <span className="type-code text-ink">{result.query}</span>.
            </p>
          )}
          <Button
            href={`/inventory?q=${encodeURIComponent(result.query)}`}
            size="lg"
            block
          >
            Search the inventory
          </Button>
        </>
      )}
      {result?.kind === "unknown-label" && (
        <>
          <p className="type-body m-0 text-muted">
            No part or place has the code{" "}
            <span className="type-code text-ink">{result.code}</span>.
          </p>
          <Button size="lg" block onClick={onClose}>
            Scan again
          </Button>
        </>
      )}
      {result?.kind === "no-check" && (
        <>
          <p className="type-body m-0 text-muted">
            No open stock check covers {result.subject}.
          </p>
          {result.start ? (
            <Button
              size="lg"
              block
              variant="primary"
              onClick={() => {
                if (result.start) onStartCheck(result.start.code);
              }}
            >
              Start a check for {result.start.name}
            </Button>
          ) : (
            <Button size="lg" block onClick={onClose}>
              Scan again
            </Button>
          )}
        </>
      )}
    </BottomSheet>
  );
}

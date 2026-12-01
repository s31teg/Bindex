"use client";

import { Button } from "@/components/ui";
import type { PutWait } from "./markers";
import { waitCaption } from "./markers";

/** The name of a wait's Cancel button. */
export function cancelName(wait: PutWait): string {
  return wait.kind === "place"
    ? "Cancel scanning a place"
    : "Cancel scanning a label";
}

/**
 * Cancel for a wait of Put away, on the scrim above the caption (the caption
 * itself says what is waited for). Its name says which wait it ends. It is
 * drawn inside the caption's own column (`ScanCaption`'s `above`), so a caption
 * of three lines pushes it up instead of lying over it.
 */
export function ScanWaitButton({
  wait,
  onCancel,
}: {
  wait: PutWait;
  onCancel: () => void;
}) {
  return (
    <div data-scan-wait="" className="flex justify-center">
      <span className="pointer-events-auto rounded-md bg-scrim">
        <Button aria-label={cancelName(wait)} onClick={onCancel}>
          Cancel
        </Button>
      </span>
    </div>
  );
}

/** The wait without a camera (no caption there): its sentence and Cancel stand above the typed field. */
export function ScanWaitNotice({
  wait,
  onCancel,
}: {
  wait: PutWait;
  onCancel: () => void;
}) {
  return (
    <div data-scan-wait="" className="flex flex-col gap-2">
      <p className="type-body m-0 text-ink">{waitCaption(wait)}</p>
      <div>
        <Button aria-label={cancelName(wait)} onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

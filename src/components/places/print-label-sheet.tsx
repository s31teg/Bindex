"use client";

import { Printer } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { LabelSheetContext } from "@/components/printing/label-sheet-context";
import { BottomSheet, Button, useToast } from "@/components/ui";

/**
 * "Print label" (secondary): opens the label block (preview, copies,
 * Print label) in a sheet, so a place page is not a screen of label controls.
 * The block is rendered by the page; this only shows it when asked.
 */
export function PrintLabelSheet({
  label,
  name,
  title,
  children,
  className,
}: {
  /** The button's content, for example "Print label"; the row of a place page passes its `RowLabel`. */
  label: ReactNode;
  /**
   * The button's accessible name, when its visible words are shorter than it
   * ("Print place label" for "Print"). Given, the button draws no icon of its
   * own: the `RowLabel` in `label` brings it.
   */
  name?: string;
  /** The sheet's title. */
  title: string;
  children: ReactNode;
  /** Layout classes for the button, for example from the place actions block. */
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const toast = useToast();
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
        {...(name === undefined ? { icon: Printer } : { "aria-label": name })}
        className={className}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        {label}
      </Button>
      <BottomSheet open={open} onClose={() => setOpen(false)} title={title}>
        {open && (
          <LabelSheetContext.Provider value={sheet}>
            {children}
          </LabelSheetContext.Provider>
        )}
      </BottomSheet>
    </>
  );
}

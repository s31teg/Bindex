"use client";

import { Printer } from "lucide-react";
import { type ReactNode, useState } from "react";
import { BottomSheet, Button } from "@/components/ui";

/**
 * "Print label" (secondary): opens the label block (preview, copies,
 * Print label) in a sheet, so a place page is not a screen of label controls.
 * The block is rendered by the page; this only shows it when asked.
 */
export function PrintLabelSheet({
  label,
  title,
  children,
  className,
}: {
  /** The button, for example "Print label". */
  label: string;
  /** The sheet's title. */
  title: string;
  children: ReactNode;
  /** Layout classes for the button, for example from the place actions block. */
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        icon={Printer}
        className={className}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        {label}
      </Button>
      <BottomSheet open={open} onClose={() => setOpen(false)} title={title}>
        {open && children}
      </BottomSheet>
    </>
  );
}

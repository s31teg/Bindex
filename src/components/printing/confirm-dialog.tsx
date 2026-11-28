"use client";

import type { ReactNode } from "react";
import { Button, Dialog } from "@/components/ui";

export type ConfirmDialogProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  /** What will happen, in a sentence or two. */
  description: ReactNode;
  /** A verb: "Apply to printer", "Calibrate", "Delete printer". */
  confirmLabel: string;
  onConfirm: () => void;
  /** Danger for something that cannot be undone. */
  tone?: "primary" | "danger";
  /** Extra content between the description and the buttons, such as a choice. */
  children?: ReactNode;
};

/** A confirmation: Cancel, then the verb. Used before anything that changes the printer or deletes. */
export function ConfirmDialog({
  open,
  onClose,
  title,
  description,
  confirmLabel,
  onConfirm,
  tone = "primary",
  children,
}: ConfirmDialogProps) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant={tone} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      {children}
    </Dialog>
  );
}

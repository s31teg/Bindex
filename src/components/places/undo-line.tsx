"use client";

import { Undo2 } from "lucide-react";
import { Icon } from "@/components/ui";

/**
 * The line that keeps the last change one tap from being undone, on the pages
 * that change a grid: "Undo: merged A3-B4". Link style (Index Blue, underlined,
 * Undo2 icon), 44 px tall. It stays until the page is left or a newer change
 * replaces it, and does what the toast's Undo does. Busy while the undo runs.
 */
export function UndoLine({
  text,
  onUndo,
  busy = false,
}: {
  /** "Undo: merged A3-B4". */
  text: string;
  onUndo: () => void;
  busy?: boolean;
}) {
  return (
    <button
      type="button"
      data-undo-line=""
      aria-disabled={busy || undefined}
      aria-busy={busy || undefined}
      onClick={() => {
        if (!busy) onUndo();
      }}
      className="type-button inline-flex min-h-11 items-center gap-2 self-start border-0 bg-transparent p-0 text-left text-accent underline underline-offset-4"
    >
      <Icon icon={Undo2} size={20} />
      {text}
    </button>
  );
}

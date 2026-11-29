import type { ToastInput } from "@/components/ui/toast-controller";
import type { Note } from "./note";

/**
 * The toast for a retried or cancelled label, which leaves the waiting list
 * (and its inline note) when the page refreshes. A toast is one sentence, so
 * labels left waiting because of their size are added to it, and it stays
 * longer: that is the part the owner has to act on. A refusal is not green.
 */
export function reportToast(note: Note): ToastInput {
  const left = note.left ?? [];
  return {
    message: [note.text, ...left].join(" "),
    kind:
      note.tone === "fail"
        ? "error"
        : note.tone === "warn"
          ? "info"
          : "success",
    ...(left.length > 0 && note.tone !== "fail" && { durationMs: 10_000 }),
  };
}

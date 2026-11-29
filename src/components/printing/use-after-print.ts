"use client";

import { type RefObject, useContext, useEffect, useRef, useState } from "react";
import { type AfterPrint, createAfterPrint, revealMargin } from "./after-print";
import { LabelSheetContext } from "./label-sheet-context";
import type { Note } from "./note";

/**
 * Wires `createAfterPrint` to a label block. `region` is the result area: a
 * new note is scrolled into view there, and while the popup is about to
 * close, a click or a key press anywhere in the dialog around it (seen in the
 * capture phase, so "Keep open" and every other control count) cancels the
 * close. Returns whether a close is scheduled, `keepOpen` for the button, and
 * whether the block sits in a popup.
 */
export function useAfterPrint(
  note: Note | null,
  mode: AfterPrint,
  region: RefObject<HTMLElement | null>,
) {
  const sheet = useContext(LabelSheetContext);
  const [closing, setClosing] = useState(false);
  const latest = useRef({ sheet, region });
  latest.current = { sheet, region };

  const [controller] = useState(() =>
    createAfterPrint({
      reveal: () => {
        const element = latest.current.region.current;
        if (!element) return;
        element.style.scrollMarginBottom = revealMargin(
          latest.current.sheet !== null,
          window.matchMedia("(max-width: 1023.98px)").matches,
        );
        element.scrollIntoView({ block: "nearest" });
      },
      close: (text) => latest.current.sheet?.close(text),
      onClosingChange: setClosing,
    }),
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new note is what starts or stops a close; the mode and the popup are read as they are then
  useEffect(() => {
    controller.result(note, mode, sheet !== null);
  }, [note, controller]);

  useEffect(() => () => controller.dispose(), [controller]);

  useEffect(() => {
    if (!closing) return;
    const dialog = region.current?.closest("dialog");
    if (!dialog) return;
    const cancel = () => controller.cancel();
    dialog.addEventListener("click", cancel, true);
    dialog.addEventListener("keydown", cancel, true);
    return () => {
      dialog.removeEventListener("click", cancel, true);
      dialog.removeEventListener("keydown", cancel, true);
    };
  }, [closing, controller, region]);

  return { inPopup: sheet !== null, closing, keepOpen: controller.cancel };
}

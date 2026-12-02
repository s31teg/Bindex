"use client";

import { ClipboardCheck } from "lucide-react";
import { type MouseEvent, useLayoutEffect, useState } from "react";
import { Button, Dialog } from "@/components/ui";
import { ArchivedButton, useStampOpened } from "./add-here";
import { type AddHereBlock, afterDialogClose } from "./add-here-model";
import { PLACE_ACTIONS, ROW_BUTTON_CLASS, RowLabel } from "./place-actions";

/**
 * The row's Check: a link to the start of a stock check. On an archived place
 * (or one inside an archived place) it keeps its button and its name and does
 * not navigate: a press opens the small warning dialog that says why and shows
 * the way out (design-spec amendment 43, amendment 50). It is a button there,
 * so no address that starts a check is on the page.
 */
export function CheckAction({
  href,
  blocked = null,
}: {
  /** /check/start?place=<code>; null on an archived page, which carries no such address. */
  href: string | null;
  /** The archived place this page answers to, when it cannot be checked. */
  blocked?: AddHereBlock | null;
}) {
  const [open, setOpen] = useState(false);
  const stampOpened = useStampOpened();
  // The router keeps this page, and so this dialog's state, while another page is shown over it: when the page is
  // shown again (Back from "Open <name>") the dialog is closed, not opened again by itself.
  useLayoutEffect(() => () => setOpen(false), []);
  const face = (
    <RowLabel
      icon={ClipboardCheck}
      short={PLACE_ACTIONS.check.short}
      long={PLACE_ACTIONS.check.label}
    />
  );
  if (!blocked) {
    if (href === null) return null;
    return (
      <Button
        href={href}
        aria-label={PLACE_ACTIONS.check.label}
        className={ROW_BUTTON_CLASS}
      >
        {face}
      </Button>
    );
  }
  function closeThen(event: MouseEvent<HTMLElement>, next: () => void) {
    const dialog = event.currentTarget.closest("dialog");
    if (!dialog) {
      setOpen(false);
      next();
      return;
    }
    afterDialogClose(dialog, () => setOpen(false), next);
  }
  return (
    <>
      <Button
        aria-label={PLACE_ACTIONS.check.label}
        aria-haspopup="dialog"
        className={ROW_BUTTON_CLASS}
        onClick={(event) => {
          // Safari does not focus a button when it is pressed: the dialog gives focus back to it on close.
          event.currentTarget.focus({ preventScroll: true });
          stampOpened(event);
          setOpen(true);
        }}
      >
        {face}
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Stock check"
        description={blocked.checkWarning}
        footer={
          <>
            <Button onClick={() => setOpen(false)}>Close</Button>
            <ArchivedButton block={blocked} size="md" closeThen={closeThen} />
          </>
        }
      />
    </>
  );
}

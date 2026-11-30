import { ModalShell, type ModalShellProps } from "./modal-shell";

export type DialogProps = Omit<ModalShellProps, "variant">;

/**
 * A centred confirmation dialog on the scrim, max 440 px, built on the
 * native <dialog>: focus moves in (to the title), Escape closes, focus
 * returns to the opener. Give `footer` a secondary Cancel and then a danger
 * or primary button; or, for a warning that asks nothing (design-spec
 * amendment 43), a secondary Close.
 */
export function Dialog(props: DialogProps) {
  return <ModalShell {...props} variant="dialog" />;
}

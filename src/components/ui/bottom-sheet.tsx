import { ModalShell, type ModalShellProps } from "./modal-shell";

export type BottomSheetProps = Omit<ModalShellProps, "variant">;

/**
 * A sheet that slides up from the bottom edge on phones (36 x 4 grabber,
 * Close button, safe-area padding) and is a centred dialog from 768 px. Same
 * native <dialog> behaviour as Dialog: focus in, Escape closes, focus back.
 */
export function BottomSheet(props: BottomSheetProps) {
  return <ModalShell {...props} variant="sheet" />;
}

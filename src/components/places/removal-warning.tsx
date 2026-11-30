"use client";

import { Archive } from "lucide-react";
import { Button, Dialog } from "@/components/ui";
import { removalRefusal } from "./refusals";
import type { RemovalWarning } from "./removal-warnings";
import { type Failure, FormError } from "./use-runner";

export type RemovalWarningDialogProps = {
  warning: RemovalWarning;
  open: boolean;
  onClose: () => void;
  /** Archives the place; given only for a warning that offers "Archive instead". */
  onArchiveInstead: () => void;
  archiving: boolean;
  /** The service's refusal of that archive, if it refused. */
  failure: Failure | null;
};

/**
 * What a button of the "Archive or delete" card says when it cannot do its job
 * (design-spec amendment 43): the title, the reason, and a footer that closes
 * it. "Close" is first; "Archive instead", the primary, only when archiving
 * would work. The warning changes nothing by itself.
 */
export function RemovalWarningDialog({
  warning,
  open,
  onClose,
  onArchiveInstead,
  archiving,
  failure,
}: RemovalWarningDialogProps) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={warning.title}
      description={warning.text}
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          {warning.archiveInstead && (
            <Button
              variant="primary"
              icon={Archive}
              busy={archiving}
              busyLabel="Archiving…"
              onClick={onArchiveInstead}
            >
              Archive instead
            </Button>
          )}
        </>
      }
    >
      <FormError
        failure={failure}
        message={failure ? removalRefusal(failure) : undefined}
      />
    </Dialog>
  );
}

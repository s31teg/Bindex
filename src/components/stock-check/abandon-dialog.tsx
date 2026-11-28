"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { abandonCheckAction } from "@/app/(app)/check/actions";
import { Button, Dialog } from "@/components/ui";

export type AbandonDialogProps = {
  open: boolean;
  onClose: () => void;
  checkId: string;
  /** The place being checked, for the sentence. */
  scopeName: string;
};

/** "Abandon check" behind a confirmation: the counts are dropped and stock stays as it is. */
export function AbandonDialog({
  open,
  onClose,
  checkId,
  scopeName,
}: AbandonDialogProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function abandon() {
    setBusy(true);
    setError(null);
    try {
      const done = await abandonCheckAction({ checkId });
      if (!done.ok) {
        setError(done.error.message);
        return;
      }
      router.replace("/check");
    } catch {
      setError("Could not reach Bindex. Check the connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Abandon this check?"
      description={`The counts for ${scopeName} are dropped. Stock stays as it is.`}
      footer={
        <>
          <Button onClick={onClose}>Keep counting</Button>
          <Button
            variant="danger"
            busy={busy}
            busyLabel="Abandoning…"
            onClick={abandon}
          >
            Abandon check
          </Button>
        </>
      }
    >
      {error && (
        <p
          role="alert"
          className="type-small m-0 font-semibold text-danger-text"
        >
          {error}
        </p>
      )}
    </Dialog>
  );
}

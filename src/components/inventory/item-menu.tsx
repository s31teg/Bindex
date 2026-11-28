"use client";

import {
  Archive,
  ArchiveRestore,
  Ellipsis,
  Pencil,
  Trash2,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  archiveItemAction,
  deleteItemAction,
  unarchiveItemAction,
} from "@/app/i/[code]/actions";
import { BottomSheet, Button, IconButton, useToast } from "@/components/ui";

export type ItemMenuProps = {
  itemId: string;
  name: string;
  editHref: string;
  /** Only an item with no history can be deleted; any other is archived. */
  canDelete: boolean;
  archived: boolean;
};

type Step = "menu" | "archive" | "delete";

/**
 * The item page's overflow menu: Edit, Archive (or Restore) and, only when the
 * item has no history, Delete. Archive and Delete ask first.
 */
export function ItemMenu({
  itemId,
  name,
  editHref,
  canDelete,
  archived,
}: ItemMenuProps) {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>("menu");
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const toast = useToast();
  const close = () => {
    setOpen(false);
    setStep("menu");
  };

  function restore(message: string) {
    startTransition(async () => {
      const result = await unarchiveItemAction({ itemId });
      if (!result.ok) {
        toast.show({ message: result.error.message, kind: "error" });
        return;
      }
      toast.show({ message });
    });
  }

  function archive() {
    startTransition(async () => {
      const result = await archiveItemAction({ itemId });
      if (!result.ok) {
        toast.show({ message: result.error.message, kind: "error" });
        return;
      }
      close();
      toast.show({
        message: `Archived ${name}.`,
        action: { label: "Undo", onAction: () => restore(`Restored ${name}.`) },
      });
    });
  }

  function remove() {
    startTransition(async () => {
      const result = await deleteItemAction({ itemId });
      if (!result.ok) {
        toast.show({ message: result.error.message, kind: "error" });
        close();
        return;
      }
      // The page is gone, so there is nowhere to leave a toast: go to the list.
      close();
      router.push("/inventory");
    });
  }

  const title =
    step === "archive"
      ? `Archive ${name}?`
      : step === "delete"
        ? `Delete ${name}?`
        : name;

  return (
    <>
      <IconButton
        icon={Ellipsis}
        label="More actions"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      />
      <BottomSheet
        open={open}
        onClose={close}
        title={title}
        description={
          step === "archive"
            ? "It leaves searches and lists. Its stock and history are kept, and you can restore it."
            : step === "delete"
              ? "It has no stock history, so it can be deleted for good. This cannot be undone."
              : undefined
        }
        footer={
          step === "archive" ? (
            <>
              <Button variant="ghost" onClick={close}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="lg"
                busy={pending}
                busyLabel="Archiving…"
                onClick={archive}
              >
                Archive
              </Button>
            </>
          ) : step === "delete" ? (
            <>
              <Button variant="ghost" onClick={close}>
                Cancel
              </Button>
              <Button
                variant="danger"
                size="lg"
                busy={pending}
                busyLabel="Deleting…"
                onClick={remove}
              >
                Delete
              </Button>
            </>
          ) : undefined
        }
      >
        {step === "menu" && (
          <div className="flex flex-col gap-2">
            <Button
              href={editHref}
              variant="secondary"
              size="lg"
              icon={Pencil}
              block
            >
              Edit
            </Button>
            {archived ? (
              <Button
                variant="secondary"
                size="lg"
                icon={ArchiveRestore}
                block
                onClick={() => {
                  close();
                  restore(`Restored ${name}.`);
                }}
              >
                Restore
              </Button>
            ) : (
              <Button
                variant="secondary"
                size="lg"
                icon={Archive}
                block
                onClick={() => setStep("archive")}
              >
                Archive
              </Button>
            )}
            {canDelete && (
              <Button
                variant="danger-ghost"
                size="lg"
                icon={Trash2}
                block
                onClick={() => setStep("delete")}
              >
                Delete
              </Button>
            )}
          </div>
        )}
      </BottomSheet>
    </>
  );
}

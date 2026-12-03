"use client";

import {
  Archive,
  ArchiveRestore,
  Ellipsis,
  Pencil,
  Trash2,
} from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  archiveItemAction,
  deleteItemAction,
  unarchiveItemAction,
} from "@/app/i/[code]/actions";
import { leaveDeleted } from "@/components/back/back-press";
import { BottomSheet, Button, IconButton, useToast } from "@/components/ui";

export type ItemMenuProps = {
  itemId: string;
  name: string;
  editHref: string;
  /** Only an item with no history can be deleted; any other is archived. */
  canDelete: boolean;
  archived: boolean;
  /**
   * Where a Delete ends: the page's own Back target (the one value the header's Back
   * uses), and, when that is the Inventory list with this item's panel open (the
   * desktop's "Open the item page"), the item, so the list is left as it stands with
   * the panel closed and no entry is left showing the deleted item.
   */
  afterDelete: {
    href: string;
    panel: { code: string | null; id: string } | null;
  };
};

export type ItemMenuStep = "menu" | "archive" | "delete";
type Step = ItemMenuStep;

/**
 * The footer of the asking steps: Cancel and the one button that does it, both
 * 52 px (a sheet's buttons share one height, amendment 40). The menu step has
 * no footer, so it does not use this.
 */
export function ItemMenuFooter({
  step,
  pending,
  onCancel,
  onArchive,
  onDelete,
}: {
  step: "archive" | "delete";
  pending: boolean;
  onCancel: () => void;
  onArchive: () => void;
  onDelete: () => void;
}) {
  const archiving = step === "archive";
  return (
    <>
      <Button variant="ghost" size="lg" onClick={onCancel}>
        Cancel
      </Button>
      <Button
        variant={archiving ? "primary" : "danger"}
        size="lg"
        busy={pending}
        busyLabel={archiving ? "Archiving…" : "Deleting…"}
        onClick={archiving ? onArchive : onDelete}
      >
        {archiving ? "Archive" : "Delete"}
      </Button>
    </>
  );
}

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
  afterDelete,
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
      // The page is gone, so there is nowhere to leave a toast. The sheet closes first, then the
      // visitor leaves as Cancel does: back to the page Back names when it is the entry before,
      // else that page replaces this one. The deleted item's page is never left behind.
      close();
      leaveDeleted(afterDelete.href, {
        ...(afterDelete.panel ? { panel: afterDelete.panel } : {}),
        replace: (href) => router.replace(href as Route),
      });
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
          step === "menu" ? undefined : (
            <ItemMenuFooter
              step={step}
              pending={pending}
              onCancel={close}
              onArchive={archive}
              onDelete={remove}
            />
          )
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

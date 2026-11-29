"use client";

import { Camera, ListPlus, PencilLine, Plus } from "lucide-react";
import { useState } from "react";
import { BottomSheet, Button, IconButton } from "@/components/ui";

/**
 * The inventory header's Add button on a phone: a small sheet with the ways to
 * add something: from a packaging photo, by hand, or a run of sizes of one kind.
 */
export function AddMenu() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <IconButton
        icon={Plus}
        label="Add item"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      />
      <BottomSheet
        open={open}
        onClose={() => setOpen(false)}
        title="Add an item"
        // True whether or not photos are read on this server: this header is
        // prerendered, so it cannot ask, and must not promise a reading.
        description="Start from a photo of the packaging, or type it in."
      >
        <div className="flex flex-col gap-2">
          <Button href="/add" variant="primary" size="lg" icon={Camera} block>
            From a packaging photo
          </Button>
          <Button
            href="/inventory/new"
            variant="secondary"
            size="lg"
            icon={PencilLine}
            block
          >
            By hand
          </Button>
          <Button
            href="/inventory/run"
            variant="secondary"
            size="lg"
            icon={ListPlus}
            block
          >
            A run of sizes
          </Button>
        </div>
      </BottomSheet>
    </>
  );
}

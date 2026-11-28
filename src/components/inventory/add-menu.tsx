"use client";

import { Camera, PencilLine, Plus } from "lucide-react";
import { useState } from "react";
import { BottomSheet, Button, IconButton } from "@/components/ui";

/**
 * The inventory header's Add button on a phone: a small sheet with the two
 * ways to add something, from a packaging photo or by hand.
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
        description="Read it from the packaging, or type it in."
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
        </div>
      </BottomSheet>
    </>
  );
}

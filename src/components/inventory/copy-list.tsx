"use client";

import { Check, ClipboardCopy } from "lucide-react";
import { useState } from "react";
import { Button, useToast } from "@/components/ui";
import { type ReorderEntry, shoppingList } from "./reorder-text";

/**
 * Copies the shown lines as a plain-text shopping list. The clipboard API only
 * exists on secure pages, and the app is often opened over plain http at home,
 * so it falls back to selecting text in a hidden field.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (globalThis.navigator?.clipboard && globalThis.isSecureContext) {
      await globalThis.navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the selection method
  }
  try {
    const field = document.createElement("textarea");
    field.value = text;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.opacity = "0";
    document.body.appendChild(field);
    field.select();
    const copied = document.execCommand("copy");
    document.body.removeChild(field);
    return copied;
  } catch {
    return false;
  }
}

export function CopyList({ entries }: { entries: ReorderEntry[] }) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="primary"
      icon={copied ? Check : ClipboardCopy}
      disabled={entries.length === 0}
      onClick={async () => {
        const ok = await copyText(shoppingList(entries));
        if (!ok) {
          toast.show({
            message: "Could not copy the list.",
            kind: "error",
          });
          return;
        }
        setCopied(true);
        setTimeout(() => setCopied(false), 2500);
        toast.show({
          message: `Copied ${entries.length} ${entries.length === 1 ? "item" : "items"}.`,
        });
      }}
    >
      {copied ? "Copied" : "Copy list"}
    </Button>
  );
}

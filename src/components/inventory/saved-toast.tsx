"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useToast } from "@/components/ui";

/**
 * Said once when an item has just been added from a place's page: it is saved,
 * and "Add another here" opens the form again for the same place. The address
 * loses its `added` marker straight away, so a reload does not say it again.
 */
export function SavedToast({
  message,
  addAnotherHref,
}: {
  message: string;
  addAnotherHref: string;
}) {
  const toast = useToast();
  const router = useRouter();
  useEffect(() => {
    toast.show({
      message,
      action: {
        label: "Add another here",
        onAction: () => router.push(addAnotherHref as Route),
      },
    });
    const url = new URL(window.location.href);
    url.searchParams.delete("added");
    window.history.replaceState(window.history.state, "", url);
  }, [toast, router, message, addAnotherHref]);
  return null;
}

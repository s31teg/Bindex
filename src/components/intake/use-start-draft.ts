"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import { createDraft } from "@/app/(app)/add/actions";
import { holdFiles } from "./pending-files";
import { draftHref, type PlaceRef } from "./place-links";

/**
 * Starting a draft from photos just picked: the draft is made first (with the
 * place the new item will live in, when there is one), then the browser moves
 * to it and uploads the photos there, so a connection that drops at any point
 * leaves a draft behind rather than photos nobody has. Shared by /add and the
 * "Put something here" sheet.
 */
export function useStartDraft(place?: PlaceRef | null) {
  const router = useRouter();
  const picked = useRef<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const placeId = place?.id;
  const placeCode = place?.code;

  const begin = useCallback(
    async (files: File[], onStart?: () => void) => {
      if (files.length === 0) return;
      picked.current = files;
      setBusy(true);
      setError(null);
      onStart?.();
      const result = await createDraft(placeId ? { locationId: placeId } : {});
      if (!result.ok) {
        setBusy(false);
        setError(result.error.message);
        return;
      }
      holdFiles(result.data.id, files);
      router.push(
        draftHref(
          result.data.id,
          placeId ? { id: placeId, code: placeCode ?? null } : null,
        ) as Route,
      );
    },
    [router, placeId, placeCode],
  );

  return {
    busy,
    setBusy,
    error,
    begin,
    /** Starts again with the photos picked last time. */
    retry: () => begin(picked.current),
  };
}

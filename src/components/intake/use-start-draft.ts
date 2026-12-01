"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { createDraft } from "@/app/(app)/add/actions";
import { holdFiles } from "./pending-files";
import type { CarryRef, PlaceRef } from "./place-links";
import { createStartGuard, startDraft } from "./start-draft";

/**
 * Starting a draft from photos just picked: the draft is made first (with the
 * place the new item will live in, when there is one), then the browser moves
 * to it and uploads the photos there, so a connection that drops at any point
 * leaves a draft behind rather than photos nobody has. Shared by /add and the
 * "Put something here" sheet.
 *
 * The router keeps a page's state while another page is open on top of it
 * (Next.js hides the page, it does not unmount it), so this state is put back
 * to rest when the page is hidden and when the browser shows it again from its
 * cache: coming Back finds the button at rest, not "Starting a draft…".
 * `onHidden` lets a caller put back what it holds itself (the sheet closes).
 *
 * One press opens one file chooser (`choose`), and one set of photos makes one
 * draft.
 */
export function useStartDraft(
  place?: PlaceRef | null,
  options: { onHidden?: () => void; carry?: CarryRef | null } = {},
) {
  const router = useRouter();
  const picked = useRef<File[]>([]);
  const guard = useRef(createStartGuard());
  const hidden = useRef(options.onHidden);
  hidden.current = options.onHidden;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const placeId = place?.id;
  const placeCode = place?.code;
  const carryBarcode = options.carry?.barcode ?? null;
  const carryBack = options.carry?.back ?? null;

  useLayoutEffect(() => {
    const rest = () => {
      guard.current.reset();
      setBusy(false);
      hidden.current?.();
    };
    const shown = (event: PageTransitionEvent) => {
      if (event.persisted) rest();
    };
    window.addEventListener("pageshow", shown);
    // Cleanup runs when the page is hidden behind another one, and when it unmounts.
    return () => {
      window.removeEventListener("pageshow", shown);
      rest();
    };
  }, []);

  const begin = useCallback(
    async (files: File[], onStart?: () => void) => {
      if (files.length > 0) picked.current = files;
      const place =
        placeId !== undefined ? { id: placeId, code: placeCode ?? null } : null;
      await startDraft(
        guard.current,
        {
          createDraft,
          hold: holdFiles,
          go: (href) => router.push(href as Route),
          busy: setBusy,
          error: setError,
          started: onStart,
        },
        files,
        place,
        { barcode: carryBarcode, back: carryBack },
      );
    },
    [router, placeId, placeCode, carryBarcode, carryBack],
  );

  /**
   * Opens a file input's chooser: once. A second press while one is open, or
   * while a draft starts, does nothing. The guard is let go when the chooser
   * closes (a choice, a cancel, or the page getting focus back).
   */
  const choose = useCallback((input: HTMLInputElement | null) => {
    if (!input || !guard.current.pressed()) return;
    let timer: number | undefined;
    const release = () => {
      guard.current.chooserClosed();
      input.removeEventListener("cancel", release);
      window.removeEventListener("focus", onFocus);
      window.clearTimeout(timer);
    };
    // A browser that has no cancel event: the page gets focus back when the
    // chooser closes, and the choice (if any) arrives just after.
    const onFocus = () => {
      timer = window.setTimeout(release, 600);
    };
    input.addEventListener("cancel", release);
    window.addEventListener("focus", onFocus);
    input.click();
  }, []);

  return {
    busy,
    setBusy,
    error,
    begin,
    choose,
    /** Starts again with the photos picked last time. */
    retry: () => begin(picked.current),
  };
}

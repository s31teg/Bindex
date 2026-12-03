"use client";

import { Camera, Image as ImageIcon } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui";
import { type StartRefusal, takeRefusal } from "./pending-files";
import { addHref, type CarryRef, type PlaceRef } from "./place-links";
import { refusalLink } from "./refusal";
import { useStartDraft } from "./use-start-draft";

/**
 * What the screen says when the first photo was refused. The server's message
 * is a sentence that already ends with a full stop; one that does not gets one,
 * so the text never shows two.
 */
export function refusalText(refusal: Pick<StartRefusal, "name" | "message">) {
  const message = refusal.message.trim();
  const sentence = /[.!?]$/.test(message) ? message : `${message}.`;
  return `${refusal.name} was not uploaded. ${sentence} No draft was kept.`;
}

/**
 * "Take photo" and "Choose photos". The draft is created first (with the
 * place the new item will live in, when /add was opened from a place), then
 * the browser moves to it and uploads the photos there, so a connection that
 * drops at any point leaves a draft behind rather than photos nobody has.
 * The camera input asks for the rear camera; neither input lists HEIC, so an
 * iPhone hands over JPEG.
 */
export function StartCapture({
  place,
  carry,
}: {
  place?: PlaceRef | null;
  /** What Put away's "Add it to Bindex" brought: the barcode, and that Back goes to the scanner. */
  carry?: CarryRef | null;
} = {}) {
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const {
    busy,
    error,
    begin: startDraft,
    choose,
    retry,
  } = useStartDraft(place, { carry });
  // Set when the draft made for the photos was dropped because they were refused.
  const [refusal, setRefusal] = useState<StartRefusal | null>(null);
  // The router keeps this page's state while the draft is open, so coming
  // back to it (a refusal, the back button, the page restored from the
  // browser's cache) shows the refusal, if there is one. The buttons are put
  // back to rest by the hook.
  useEffect(() => {
    const show = () => {
      const taken = takeRefusal();
      if (taken) setRefusal(taken);
    };
    show();
    window.addEventListener("pageshow", show);
    return () => window.removeEventListener("pageshow", show);
  }, []);

  function begin(files: File[]) {
    return startDraft(files, () => setRefusal(null));
  }

  const onPick = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    void begin(files);
  };

  // The item it opens names this page as where it was reached from.
  const link = refusal ? refusalLink(refusal, addHref(place, carry)) : null;
  return (
    <div className="flex flex-col gap-3">
      <input
        ref={camera}
        type="file"
        accept="image/*"
        capture="environment"
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
        onChange={onPick}
      />
      <input
        ref={gallery}
        type="file"
        accept="image/*"
        multiple
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
        onChange={onPick}
      />
      <Button
        variant="primary"
        size="xl"
        block
        icon={Camera}
        busy={busy}
        busyLabel="Starting a draft…"
        onClick={() => choose(camera.current)}
      >
        Take photo
      </Button>
      <Button
        size="lg"
        block
        icon={ImageIcon}
        disabled={busy}
        onClick={() => choose(gallery.current)}
      >
        Choose photos
      </Button>
      {refusal && (
        <div role="alert" className="flex flex-col gap-1">
          <p className="type-small m-0 text-danger-text">
            {refusalText(refusal)}
          </p>
          {link && (
            <Link
              href={link.href as Route}
              className="type-small-strong -ml-1 inline-flex min-h-11 w-fit items-center px-1 text-accent underline underline-offset-4"
            >
              {link.label}
            </Link>
          )}
        </div>
      )}
      {error && (
        <div role="alert" className="flex flex-col gap-2">
          <p className="type-small m-0 text-danger-text">
            {error} The photos were not lost.
          </p>
          <div>
            <Button onClick={() => void retry()}>Try again</Button>
          </div>
        </div>
      )}
    </div>
  );
}

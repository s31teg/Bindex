"use client";

import { useEffect, useRef, useState } from "react";
import { createStableText, type StableText } from "./stable-text";

/**
 * What the camera sees, in words. The sentence on the screen follows every
 * reading at once. The live region that screen readers listen to repeats a
 * sentence only after it has been the caption for about a second (see
 * stable-text.ts), so a phone that is moving does not read out a new
 * sentence several times a second.
 */
export function ScanCaption({ text }: { text: string }) {
  const [announced, setAnnounced] = useState("");
  const stable = useRef<StableText | null>(null);

  useEffect(() => {
    const created = createStableText(setAnnounced);
    stable.current = created;
    return () => {
      created.stop();
      stable.current = null;
    };
  }, []);

  useEffect(() => {
    stable.current?.set(text);
  }, [text]);

  return (
    <>
      <div
        data-scan-caption=""
        aria-hidden="true"
        className="pointer-events-none absolute z-20 inset-x-3 bottom-3 m-0 flex justify-center"
      >
        <span className="type-small rounded-sm bg-scrim px-2 py-1 text-center text-ink">
          {text}
        </span>
      </div>
      <output data-scan-announce="" className="sr-only">
        {announced}
      </output>
    </>
  );
}

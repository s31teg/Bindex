"use client";

import { Camera } from "lucide-react";
import { type FormEvent, useRef, useState } from "react";
import { Button, TextField } from "@/components/ui";
import { ENTRY_HELP, submitTyped } from "./manual-entry-logic";

export type ManualEntryProps = {
  /** Why the live camera is not in use, in one sentence. Left out when the camera works. */
  reason?: string;
  /** A retry for the camera, when trying again can help. */
  onRetryCamera?: () => void;
  /** A typed code or link. */
  onSubmitText: (text: string) => void;
  /** A photo of a label, chosen or taken. */
  onPhoto: (file: File) => void;
  busy?: boolean;
  /** A problem with the last try, for example "No label found in that photo." */
  message?: string | null;
  /**
   * What comes first. A photo is read by the same decoder as the live camera,
   * so when the decoder could not be loaded the typed code leads and the photo
   * is only a try.
   */
  lead?: "photo" | "code";
  /** Put away and Take out: the typed field is empty after every Find. */
  clearAfterSubmit?: boolean;
  /** The help under the typed field; "Six characters, printed on the label." when not given. */
  help?: string;
};

/**
 * What to do without the live camera: take a photo of the label (the file
 * input's `capture` opens the camera app on a phone; on a desktop it is a file
 * picker), or type the six-character code.
 */
export function ManualEntry({
  reason,
  onRetryCamera,
  onSubmitText,
  onPhoto,
  busy = false,
  message,
  lead = "photo",
  clearAfterSubmit = false,
  help = ENTRY_HELP,
}: ManualEntryProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState("");

  function submit(event: FormEvent) {
    event.preventDefault();
    const { text, next } = submitTyped(code, clearAfterSubmit);
    if (text === null) return;
    onSubmitText(text);
    setCode(next);
  }

  const photoBlock = (
    <div className="flex flex-col gap-2">
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) onPhoto(file);
        }}
      />
      <Button
        size="lg"
        block
        icon={Camera}
        disabled={busy}
        onClick={() => fileRef.current?.click()}
      >
        {lead === "code"
          ? "Try a photo of the label"
          : "Take a photo of the label"}
      </Button>
      {onRetryCamera && (
        <Button variant="ghost" block onClick={onRetryCamera}>
          Try the camera again
        </Button>
      )}
    </div>
  );

  const codeForm = (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <TextField
        label={lead === "code" ? "Type the code" : "Or type the code"}
        mono
        name="code"
        value={code}
        onChange={(event) => setCode(event.target.value)}
        autoCapitalize="characters"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="go"
        maxLength={200}
        placeholder="7K2Q9X"
        help={help}
      />
      <Button
        type="submit"
        size="lg"
        variant="primary"
        block
        busy={busy}
        busyLabel="Finding…"
        disabled={code.trim() === ""}
      >
        Find
      </Button>
    </form>
  );

  return (
    <div className="flex flex-col gap-4">
      {reason && (
        <output className="type-body m-0 block text-ink">{reason}</output>
      )}
      {lead === "code" ? (
        <>
          {codeForm}
          {photoBlock}
        </>
      ) : (
        <>
          {photoBlock}
          {codeForm}
        </>
      )}
      {message && (
        <p
          className="type-small m-0 font-semibold text-danger-text"
          role="alert"
        >
          {message}
        </p>
      )}
    </div>
  );
}

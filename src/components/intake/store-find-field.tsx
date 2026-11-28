"use client";

import { Info, TriangleAlert } from "lucide-react";
import type { ClipboardEvent, ReactNode } from "react";
import { Button, Icon, TextField } from "@/components/ui";
import type { VariantOption } from "./snapshot";
import {
  FIND_BUSY,
  FIND_BUTTON,
  FIND_HELP,
  FIND_LABEL,
  type FindMessage,
  isPastedAddress,
  supplierLine,
} from "./store-find";

export type StoreFindFieldProps = {
  value: string;
  onChange: (value: string) => void;
  /** Called with the text to look up: from Find, from Enter and from a pasted address. */
  onFind: (text: string) => void;
  busy: boolean;
  /** An answer in words, announced to screen readers. */
  message: FindMessage | null;
  /** More buttons beside Find (Cancel, Remove link). */
  actions?: ReactNode;
};

/**
 * One field for everything the store can be asked: a product address, a code
 * ("AB012") or a name. Enter presses Find and a pasted address is looked up at
 * once. The answer sits in a status region that is always on the page, so it
 * is announced when it is filled; a problem carries a warning icon and an
 * answer an info icon, never colour alone. The field keeps what was typed.
 */
export function StoreFindField({
  value,
  onChange,
  onFind,
  busy,
  message,
  actions,
}: StoreFindFieldProps) {
  function onPaste(event: ClipboardEvent<HTMLInputElement>) {
    const pasted = event.clipboardData.getData("text").trim();
    if (isPastedAddress(pasted)) {
      event.preventDefault();
      onChange(pasted);
      onFind(pasted);
    }
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col">
        <TextField
          label={FIND_LABEL}
          name="find"
          enterKeyHint="go"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={value}
          readOnly={busy}
          help={FIND_HELP}
          onChange={(event) => onChange(event.target.value)}
          onPaste={onPaste}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              // Enter in a form would save it: here it presses Find.
              event.preventDefault();
              if (!busy) onFind(value);
            }
          }}
        />
        <output
          className={
            message
              ? `type-small flex items-start gap-2 pt-2 ${
                  message.tone === "error"
                    ? "font-semibold text-danger-text"
                    : "text-ink"
                }`
              : "block"
          }
        >
          {message && (
            <>
              <span className="flex h-6 flex-none items-center">
                <Icon
                  icon={message.tone === "error" ? TriangleAlert : Info}
                  size={16}
                />
              </span>
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {message.text}
              </span>
            </>
          )}
        </output>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          onClick={() => onFind(value)}
          busy={busy}
          busyLabel={FIND_BUSY}
          disabled={value.trim() === ""}
        >
          {FIND_BUTTON}
        </Button>
        {actions}
      </div>
    </div>
  );
}

/** The variants of a store page, one button each: the owner picks the one in the bag. */
export function VariantChoiceList({
  options,
  onChoose,
  pending,
}: {
  options: readonly VariantOption[];
  onChoose: (option: VariantOption) => void;
  pending: boolean;
}) {
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {options.map((option) => (
        <li key={option.url}>
          <button
            type="button"
            disabled={pending}
            onClick={() => onChoose(option)}
            className="box-border flex min-h-14 w-full flex-col items-start justify-center gap-1 rounded-md border border-wall bg-surface px-3 py-2 text-left text-ink active:bg-surface-2 disabled:cursor-not-allowed disabled:text-muted"
          >
            <span className="type-small-strong break-words">
              {option.name || option.productName || "Product"}
            </span>
            {supplierLine(option) && (
              <span className="type-code text-muted">
                {supplierLine(option)}
              </span>
            )}
          </button>
        </li>
      ))}
    </ul>
  );
}

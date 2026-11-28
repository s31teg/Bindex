"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { COPIED_MS, copyAnnouncement, copyText } from "./code-block-logic";
import { cx } from "./cx";
import { Icon } from "./icon";
import { VisuallyHidden } from "./visually-hidden";

export type CodeBlockProps = {
  /** The text shown and copied. Break long commands with a trailing backslash. */
  code: string;
  /** Muted context above the block, for example "Claude Code · terminal". */
  title?: string;
  /** Accessible name of the copy button; defaults to "Copy". */
  copyLabel?: string;
  /**
   * Wrap long lines instead of scrolling sideways, so a command is whole on
   * screen at every width. The copied text is unchanged (no line breaks are
   * added). For commands and tokens; code with deliberate line breaks scrolls.
   */
  wrap?: boolean;
  className?: string;
};

/**
 * A monospace block with a Copy button. The code scrolls sideways and never
 * wraps, unless `wrap` is set (long commands). After copying, the button reads "Copied" with a check for 2 s and
 * the change is announced politely.
 */
export function CodeBlock({
  code,
  title,
  copyLabel = "Copy",
  wrap = false,
  className,
}: CodeBlockProps) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    const ok = await copyText(
      (text) => navigator.clipboard.writeText(text),
      code,
    );
    setCopied(ok);
    clearTimeout(timer.current);
    if (ok) timer.current = setTimeout(() => setCopied(false), COPIED_MS);
  }

  return (
    <div
      className={cx(
        "box-border flex w-full flex-col overflow-hidden rounded-md border border-wall bg-surface-2 text-ink",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2 border-line border-b bg-surface pl-3">
        <span className="type-code truncate text-muted">{title}</span>
        <button
          type="button"
          onClick={copy}
          aria-label={copyLabel === "Copy" ? undefined : copyLabel}
          className="type-small-strong inline-flex h-11 flex-none items-center gap-2 px-3 text-ink active:bg-surface-2 focus-visible:outline-offset-[-2px]"
        >
          <Icon icon={copied ? Check : Copy} size={20} />
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre
        // A scrolling block is a tab stop (keyboard users scroll it); a wrapped one has nothing to scroll.
        tabIndex={wrap ? undefined : 0}
        className={cx(
          "type-code m-0 px-4 py-3 leading-[18px] focus-visible:outline-offset-[-2px]",
          wrap
            ? "overflow-x-hidden whitespace-pre-wrap [overflow-wrap:anywhere]"
            : "overflow-auto whitespace-pre",
        )}
      >
        <code>{code}</code>
      </pre>
      <VisuallyHidden>
        <output>{copyAnnouncement(copied)}</output>
      </VisuallyHidden>
    </div>
  );
}

"use client";

import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  type FormEvent,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  forgetBarcodeAction,
  rememberBarcodeAction,
} from "@/app/i/[code]/actions";
import { Button, Card, TextField, useToast } from "@/components/ui";
import { withFrom } from "@/lib/navigation/from";
import {
  type AddOutcome,
  addFlow,
  BARCODE_HELP,
  type BarcodeActions,
  type BarcodeRow,
  NO_BARCODES,
  NO_BARCODES_ARCHIVED,
  removeFlow,
  undoRemoveFlow,
} from "./item-barcodes-logic";

/** What the card is waiting for: an Add, or the removal of one row. */
export type BarcodesBusy = { kind: "add" } | { kind: "remove"; id: string };

export type BarcodesViewProps = {
  rows: readonly BarcodeRow[];
  /** An archived item keeps its rows and Remove, and takes no new barcode. */
  archived: boolean;
  /** The Add field is open. */
  open: boolean;
  text: string;
  /** The sentence under the field after a refusal. */
  error: string | null;
  busy: BarcodesBusy | null;
  onOpen: () => void;
  onCancel: () => void;
  onText: (text: string) => void;
  onSubmit: () => void;
  onRemove: (row: BarcodeRow) => void;
  /** The element around the card, where focus is looked for (`data-barcode` marks the targets). */
  rootRef?: RefObject<HTMLDivElement | null>;
};

/**
 * The Barcodes card (design-spec amendment 45, M2 and the desktop panel): each
 * barcode with how and when it came, the other items that carry it, Remove,
 * and Add a barcode. The card has no primary action: the page's own is
 * unchanged. Drawn from props only, so the markup can be tested.
 */
export function BarcodesView({
  rows,
  archived,
  open,
  text,
  error,
  busy,
  onOpen,
  onCancel,
  onText,
  onSubmit,
  onRemove,
  rootRef,
}: BarcodesViewProps) {
  const waiting = busy !== null;
  return (
    <div ref={rootRef} className="w-full">
      <Card eyebrow="Barcodes">
        {rows.length === 0 ? (
          <p
            data-barcode="empty"
            tabIndex={-1}
            className="type-body m-0 text-muted outline-none"
          >
            {archived ? NO_BARCODES_ARCHIVED : NO_BARCODES}
          </p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {rows.map((row) => (
              <li
                key={row.id}
                className="flex items-start justify-between gap-2"
              >
                <div className="flex min-w-0 flex-1 flex-col gap-1 py-2.5">
                  <span className="type-mono-field break-all text-ink">
                    {row.text}
                  </span>
                  <span className="type-caption text-muted">{row.came}</span>
                  {row.alsoOn.length > 0 && (
                    <span className="type-small flex flex-wrap items-center gap-x-2 text-ink">
                      <span>Also on</span>
                      {row.alsoOn.map((other) => (
                        <Link
                          key={other.href}
                          href={other.href as Route}
                          className="inline-flex min-h-11 items-center text-accent underline underline-offset-4"
                        >
                          {other.name}
                        </Link>
                      ))}
                    </span>
                  )}
                </div>
                <Button
                  data-barcode="remove"
                  variant="ghost"
                  aria-label={`Remove barcode ${row.text}`}
                  busy={busy?.kind === "remove" && busy.id === row.id}
                  held={
                    waiting && !(busy?.kind === "remove" && busy.id === row.id)
                  }
                  onClick={() => onRemove(row)}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        )}
        {!archived &&
          (open ? (
            <form
              className="flex flex-col gap-3"
              noValidate
              onSubmit={(event: FormEvent) => {
                event.preventDefault();
                onSubmit();
              }}
            >
              <TextField
                label="Barcode"
                mono
                maxLength={200}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                enterKeyHint="done"
                value={text}
                help={BARCODE_HELP}
                error={error ? <span role="alert">{error}</span> : undefined}
                onChange={(event) => onText(event.target.value)}
              />
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  held={waiting}
                  onClick={onCancel}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="secondary"
                  busy={busy?.kind === "add"}
                  busyLabel="Adding…"
                  held={busy?.kind === "remove"}
                >
                  Add
                </Button>
              </div>
            </form>
          ) : (
            <div>
              <Button data-barcode="open" variant="secondary" onClick={onOpen}>
                Add a barcode
              </Button>
            </div>
          ))}
      </Card>
    </div>
  );
}

/**
 * The card on the item page and in the desktop panel. The rows come from the
 * page and are replaced by what each action answers (the answer reaches the
 * browser before the refreshed page does, so the card never waits for it).
 * Adding keeps the field open; a removal's Undo remembers the barcode again
 * with its own text and source. Focus is put on purpose when the control that
 * held it goes: after a removal on Add a barcode (else the first Remove, else
 * the empty line); after Cancel on Add a barcode; after a refusal in the field.
 */
export function ItemBarcodes({
  itemId,
  rows,
  archived,
  here,
}: {
  itemId: string;
  rows: readonly BarcodeRow[];
  archived: boolean;
  /** The address of the page that draws the card: the other items' Back comes back to it. */
  here?: string | null;
}) {
  const toast = useToast();
  const router = useRouter();
  const [shown, setShown] = useState({ from: rows, rows });
  if (shown.from !== rows) setShown({ from: rows, rows });
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<BarcodesBusy | null>(null);
  const working = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const focusNext = useRef<"field" | "open" | "after-remove" | null>(null);
  const [focusTick, setFocusTick] = useState(0);
  const focusLater = (target: "field" | "open" | "after-remove") => {
    focusNext.current = target;
    setFocusTick((n) => n + 1);
  };

  // The control that held focus may be gone by now: put it somewhere on purpose.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs after each request for a focus move
  useEffect(() => {
    const target = focusNext.current;
    if (target === null) return;
    focusNext.current = null;
    const find = (mark: string) =>
      root.current?.querySelector<HTMLElement>(`[data-barcode="${mark}"]`);
    if (target === "field") root.current?.querySelector("input")?.focus();
    else if (target === "open") find("open")?.focus();
    else (find("open") ?? find("remove") ?? find("empty"))?.focus();
  }, [focusTick]);

  const actions: BarcodeActions = {
    remember: rememberBarcodeAction,
    forget: forgetBarcodeAction,
  };

  /** Runs one press at a time: a second press while one is in flight does nothing. */
  async function exclusive<T>(
    state: BarcodesBusy,
    work: () => Promise<T>,
  ): Promise<T | null> {
    if (working.current) return null;
    working.current = true;
    setBusy(state);
    try {
      return await work();
    } finally {
      working.current = false;
      setBusy(null);
    }
  }

  /** An action's answer carries plain addresses: the page's own say where they came from. */
  const onThisPage = (
    answered: readonly BarcodeRow[],
  ): readonly BarcodeRow[] =>
    here
      ? answered.map((row) => ({
          ...row,
          alsoOn: row.alsoOn.map((other) => ({
            ...other,
            href: withFrom(other.href, here),
          })),
        }))
      : answered;

  function showAdded(outcome: Exclude<AddOutcome, { kind: "refused" }>) {
    setShown((now) => ({ from: now.from, rows: onThisPage(outcome.rows) }));
    toast.show(outcome.toast);
  }

  async function add() {
    const outcome = await exclusive({ kind: "add" }, () =>
      addFlow(actions, itemId, text),
    );
    if (!outcome) return;
    if (outcome.kind === "refused") {
      setError(outcome.message);
      focusLater("field");
      return;
    }
    setError(null);
    setText("");
    showAdded(outcome);
    focusLater("field");
  }

  async function remove(row: BarcodeRow) {
    const outcome = await exclusive({ kind: "remove", id: row.id }, () =>
      removeFlow(actions, itemId, row.id),
    );
    if (!outcome) return;
    if (outcome.kind === "refused") {
      toast.show({ message: outcome.message, kind: "error" });
      // The row may be gone already (another window): load the page again.
      router.refresh();
      return;
    }
    setShown((now) => ({ from: now.from, rows: onThisPage(outcome.rows) }));
    focusLater("after-remove");
    toast.show({
      message: outcome.toast.message,
      action: { label: "Undo", onAction: () => void undo(outcome.undo) },
    });
  }

  async function undo(removed: { text: string; source: BarcodeRow["source"] }) {
    const outcome = await undoRemoveFlow(actions, itemId, removed);
    if (outcome.kind === "refused") {
      toast.show({ message: outcome.message, kind: "error" });
      return;
    }
    showAdded(outcome);
  }

  return (
    <BarcodesView
      rows={shown.rows}
      archived={archived}
      open={open}
      text={text}
      error={error}
      busy={busy}
      onOpen={() => {
        setOpen(true);
        focusLater("field");
      }}
      onCancel={() => {
        setOpen(false);
        setText("");
        setError(null);
        focusLater("open");
      }}
      onText={(next) => {
        setText(next);
        if (error) setError(null);
      }}
      onSubmit={() => void add()}
      onRemove={(row) => void remove(row)}
      rootRef={root}
    />
  );
}

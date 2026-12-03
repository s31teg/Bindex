"use client";

import { ExternalLink, Link2 } from "lucide-react";
import { useState } from "react";
import { Button, Card, Icon } from "@/components/ui";
import { NEW_TAB_WORDS } from "@/components/ui/pressable";
import type {
  StoreSnapshot,
  SupplierSnapshot,
  VariantOption,
} from "./snapshot";
import {
  type FindMessage,
  isPastedAddress,
  type LookUpResult,
  settleLookUp,
  supplierLine,
  variantsMessage,
} from "./store-find";
import { StoreFindField, VariantChoiceList } from "./store-find-field";

export { type LookUpResult, supplierLine };

/** The eyebrow: who the product was matched on, or a plain "Supplier". */
export function supplierHeading(supplier: SupplierSnapshot | null): string {
  return supplier?.supplier && supplier.url
    ? `Matched on ${supplier.supplier}`
    : "Supplier";
}

export type SupplierCardProps = {
  supplier: SupplierSnapshot | null;
  /** What the reading's store lookup found (matched, several variants, nothing, failed). */
  store: StoreSnapshot | null;
  onLookUp: (url: string) => Promise<LookUpResult>;
  onChoose: (option: VariantOption) => Promise<{ error?: string }>;
  onRemove: () => Promise<void>;
};

/**
 * The supplier card: the matched store product (name, code, pack size) with
 * "Change link", or a way to add one. Pasting a product address looks it up;
 * when the page lists several variants they are offered to choose from. Every
 * way it can fail leaves the card usable and says what to do.
 */
export function SupplierCard({
  supplier,
  store,
  onLookUp,
  onChoose,
  onRemove,
}: SupplierCardProps) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [none, setNone] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [options, setOptions] = useState<VariantOption[] | null>(null);
  const [optionPages, setOptionPages] = useState(1);

  const hasProduct = Boolean(
    supplier && (supplier.productName || supplier.productCode || supplier.url),
  );
  const offered =
    options ??
    (!supplier?.url && store?.status === "choose" ? store.options : null);

  const offeredPages = options
    ? optionPages
    : store?.status === "choose"
      ? store.pages
      : 1;

  async function find(value: string) {
    if (value.trim() === "" || working) return;
    setWorking(true);
    setError(null);
    setNone(null);
    setNotice(null);
    const update = settleLookUp(await onLookUp(value.trim()));
    setWorking(false);
    setError(update.error);
    setNone(update.none);
    if (update.options !== undefined) setOptions(update.options);
    if (update.pages !== undefined) setOptionPages(update.pages);
    if (update.error || update.none || !update.finished) return;
    // A product was applied: the card shows it, the field is emptied and closed.
    setNotice(update.notice);
    setText("");
    setEditing(false);
  }

  async function choose(option: VariantOption) {
    setWorking(true);
    setError(null);
    const result = await onChoose(option);
    setWorking(false);
    if (result.error) {
      setError(result.error);
      return;
    }
    setOptions(null);
    setText("");
    setEditing(false);
  }

  const message: FindMessage | null = error
    ? { tone: "error", text: error }
    : none
      ? { tone: "info", text: none }
      : null;
  const line = supplier ? supplierLine(supplier) : null;
  return (
    <Card eyebrow={supplierHeading(supplier)} headingLevel={3}>
      {hasProduct && supplier && (
        <div className="flex flex-col gap-1">
          {supplier.productName && (
            <p className="type-body-strong m-0 break-words">
              {supplier.productName}
            </p>
          )}
          {line && <p className="type-code m-0 text-muted">{line}</p>}
          {!supplier.productName && !line && supplier.url && (
            <p className="type-small m-0 break-all text-muted">
              {supplier.url}
            </p>
          )}
          {supplier.url && isPastedAddress(supplier.url) && (
            <a
              href={supplier.url}
              target="_blank"
              rel="noopener noreferrer"
              className="type-small-strong -ml-1 inline-flex min-h-11 w-fit items-center gap-2 rounded-md px-1 text-accent underline underline-offset-4"
            >
              <Icon icon={ExternalLink} size={20} />
              Open store page
              <span className="sr-only">{NEW_TAB_WORDS}</span>
            </a>
          )}
        </div>
      )}
      {!hasProduct && !offered && (
        <p className="type-small m-0 text-muted">
          {store?.status === "error"
            ? "The store could not be reached, so nothing was matched. Type the code or name, or paste a product link, or leave this empty."
            : store?.status === "none"
              ? "No product matched. Type the code or name, or paste a product link, to add one."
              : "No product linked. Type the code or name, or paste a product link, to add one."}
        </p>
      )}
      {notice && (
        <output className="type-small m-0 block text-muted">{notice}</output>
      )}
      {offered && (
        <div className="flex flex-col gap-2">
          <p className="type-small m-0 text-ink">
            {variantsMessage(offeredPages)}
          </p>
          <VariantChoiceList
            options={offered}
            onChoose={choose}
            pending={working}
          />
        </div>
      )}
      {editing ? (
        <StoreFindField
          value={text}
          onChange={setText}
          onFind={(value) => void find(value)}
          busy={working}
          message={message}
          actions={
            <>
              <Button
                variant="ghost"
                onClick={() => {
                  setEditing(false);
                  setError(null);
                  setNone(null);
                  setOptions(null);
                }}
              >
                Cancel
              </Button>
              {supplier?.url && (
                <Button
                  variant="danger-ghost"
                  disabled={working}
                  onClick={async () => {
                    setWorking(true);
                    await onRemove();
                    setWorking(false);
                    setEditing(false);
                  }}
                >
                  Remove link
                </Button>
              )}
            </>
          }
        />
      ) : (
        <div className="flex flex-col gap-2">
          {error && (
            <p role="alert" className="type-small m-0 text-danger-text">
              {error}
            </p>
          )}
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="type-small-strong -ml-1 inline-flex min-h-11 w-fit items-center gap-2 rounded-md px-1 text-accent underline underline-offset-4"
          >
            <Icon icon={Link2} size={20} />
            {supplier?.url ? "Change link" : "Add link"}
          </button>
        </div>
      )}
    </Card>
  );
}

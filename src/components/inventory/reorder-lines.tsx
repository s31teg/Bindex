import { ExternalLink } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { Button, Chip, StockGlyph } from "@/components/ui";
import { withFrom } from "@/lib/navigation/from";
import { isDefaultMinimum, minimumPhrase } from "@/lib/stock-state";
import { buyText, type ReorderEntry } from "./reorder-text";

/** The store address as a link only when it is an http or https one. */
const isWebUrl = (value: string): boolean => /^https?:\/\//i.test(value);

/**
 * One thing to buy: what it is and how low it is, where to buy it (supplier,
 * product, code, pack size), how many packs, and "Open store page". An item
 * with no store link says so and sends you to its page to add one.
 */
export function ReorderLine({
  entry,
  from,
}: {
  entry: ReorderEntry;
  /** This list's own address: the item's Back, and the "Add store link" page's, come back to it. */
  from?: string;
}) {
  const address = entry.code ?? entry.itemId;
  const buy = buyText(entry);
  const supplier = entry.supplier;
  const phrase = minimumPhrase(entry);
  return (
    <li className="m-0 flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:gap-6">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <StockGlyph state={entry.state} size={24} className="mt-0.5" />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <Link
            href={withFrom(`/i/${address}`, from) as Route}
            className="type-body-strong -my-2 flex min-h-11 items-center text-ink no-underline [overflow-wrap:anywhere] hover:underline"
          >
            {entry.name}
            {entry.spec && <span className="sr-only"> {entry.spec}</span>}
          </Link>
          {entry.spec && (
            <span className="type-spec text-muted">{entry.spec}</span>
          )}
          <span className="flex flex-wrap items-center gap-2">
            <span className="type-small">
              {entry.quantity} {entry.unit} left
              {phrase !== null && `, ${phrase}`}
            </span>
            {entry.state === "low" && (
              <Chip
                kind="low"
                min={entry.minQtyInForce ?? undefined}
                byDefault={isDefaultMinimum(entry)}
              />
            )}
            {entry.state === "out" && <Chip kind="out" />}
          </span>
        </div>
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {supplier ? (
          <>
            <span className="type-small-strong">{supplier.supplier}</span>
            {supplier.productName && (
              <span className="type-small text-muted [overflow-wrap:anywhere]">
                {supplier.productName}
              </span>
            )}
            <span className="type-code flex flex-wrap gap-x-3 text-muted">
              {supplier.productCode && <span>{supplier.productCode}</span>}
              {entry.packQty !== null && <span>Pack of {entry.packQty}</span>}
            </span>
          </>
        ) : (
          <span className="type-small text-muted">No store link yet.</span>
        )}
        <span className="type-body-strong">
          {buy ?? (supplier ? "Pack size not set" : "")}
        </span>
      </div>

      <div className="flex flex-none lg:w-48">
        {supplier && isWebUrl(supplier.url) ? (
          <Button
            href={supplier.url}
            target="_blank"
            rel="noopener noreferrer"
            icon={ExternalLink}
            block
          >
            Open store page
          </Button>
        ) : (
          <Button href={withFrom(`/i/${address}#reorder`, from)} block>
            Add store link
          </Button>
        )}
      </div>
    </li>
  );
}

/** The list card holding the lines. */
export function ReorderList({
  entries,
  from,
}: {
  entries: readonly ReorderEntry[];
  from?: string;
}) {
  return (
    <ul
      aria-label="Items to buy"
      className="m-0 flex list-none flex-col divide-y divide-line overflow-hidden rounded-lg border border-wall bg-surface p-0 text-ink"
    >
      {entries.map((entry) => (
        <ReorderLine key={entry.itemId} entry={entry} from={from} />
      ))}
    </ul>
  );
}

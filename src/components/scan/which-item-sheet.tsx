"use client";

import { Plus, ScanLine } from "lucide-react";
import { useEffect, useState } from "react";
import { findItemsToPair } from "@/app/(app)/scan/actions";
import { InventoryRow } from "@/components/inventory-row";
import { RowList } from "@/components/row-list";
import { BottomSheet, Button, SearchField } from "@/components/ui";
import type { ScanItem } from "./types";
import {
  addByHandHref,
  addItemHref,
  FIND_FAILED,
  findNone,
  PHOTO_REASON,
  placeParagraph,
  unknownParagraph,
} from "./which-model";

/** What M32 is asked about: a barcode nothing carries, or the items kept in the place whose label was scanned. */
export type WhichItemState =
  | {
      variant: "unknown";
      text: string;
      inPhotos: ScanItem[];
      mightBe: ScanItem[];
      rememberable: boolean;
    }
  | {
      variant: "place";
      text: string;
      place: { name: string; short: string };
      items: ScanItem[];
    };

export type WhichItemSheetProps = {
  state: WhichItemState;
  /** The refusal of the last choice (the 20 limit, an archived item), shown under the paragraph. */
  error: string | null;
  /** A row was chosen. */
  onChoose: (item: ScanItem) => void;
  /** "Scan its Bindex label": the wait of 11.6. */
  onScanLabel: () => void;
  onClose: () => void;
};

const H3 = "type-caps-label m-0 text-muted";

function Rows({
  label,
  items,
  reason,
  onChoose,
}: {
  label: string;
  items: readonly ScanItem[];
  reason?: string;
  onChoose: (item: ScanItem) => void;
}) {
  return (
    <RowList label={label}>
      {items.map((item) => (
        <InventoryRow
          key={item.id}
          onSelect={() => onChoose(item)}
          note={reason}
          name={item.name}
          kind={item.kind}
          spec={item.spec}
          material={item.material}
          pictureChoice={item.pictureChoice}
          location={item.location}
          quantity={item.quantity}
          min={item.min}
          minByDefault={item.minByDefault}
          state={item.state}
          photo={{ src: item.photoSrc }}
        />
      ))}
    </RowList>
  );
}

/** The paragraph with the barcode in the code role. */
function Sentence({
  parts,
}: {
  parts: { before: string; code: string; after: string };
}) {
  return (
    <p className="type-body m-0 text-muted">
      {parts.before} <span className="type-code text-ink">{parts.code}</span>
      {parts.after.startsWith(".") ? "" : " "}
      {parts.after}
    </p>
  );
}

/** The search of M32: 250 ms after typing stops, as "Put something here" does. */
function FindItem({
  onChoose,
  autoFocus = false,
}: {
  onChoose: (item: ScanItem) => void;
  autoFocus?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<ScanItem[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const text = query.trim();
    if (text.length === 0) {
      setFound(null);
      setFailed(false);
      return;
    }
    let stale = false;
    const timer = setTimeout(() => {
      findItemsToPair({ query: text })
        .then((result) => {
          if (stale) return;
          setFailed(!result.ok);
          setFound(result.ok ? result.data.items : []);
        })
        .catch(() => {
          if (!stale) setFailed(true);
        });
    }, 250);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [query]);

  return (
    <div className="flex flex-col gap-2">
      <p className="type-small-strong m-0">Find the item</p>
      <SearchField
        label="Find the item"
        placeholder="Name or size"
        value={query}
        // Enter does nothing beyond the search that typing already started.
        enterKeyHint="search"
        autoFocus={autoFocus}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.preventDefault();
        }}
        onClear={() => setQuery("")}
        resultCount={found ? `${found.length}` : undefined}
      />
      {failed && <p className="type-small m-0 text-muted">{FIND_FAILED}</p>}
      {found && found.length === 0 && !failed && (
        <p className="type-small m-0 text-muted">{findNone(query)}</p>
      )}
      {found && found.length > 0 && (
        <Rows label="Matching items" items={found} onChoose={onChoose} />
      )}
    </div>
  );
}

/**
 * M32, "Which item is this?": for a barcode nothing carries, the items whose
 * photos show it, loose matches, a search, "Scan its Bindex label" and "Add it
 * to Bindex". In its place variant (after a place's label) only the items kept
 * there. Nothing here is "the" action, so there is no primary: choosing a row
 * remembers the barcode at once, with Undo in the sheet that opens.
 */
export function WhichItemSheet({
  state,
  error,
  onChoose,
  onScanLabel,
  onClose,
}: WhichItemSheetProps) {
  const unknown = state.variant === "unknown" ? state : null;
  const place = state.variant === "place" ? state : null;
  return (
    <BottomSheet open onClose={onClose} title="Which item is this?">
      <div className="flex flex-col gap-4">
        {unknown && (
          <Sentence
            parts={unknownParagraph(unknown.text, unknown.rememberable)}
          />
        )}
        {place && (
          <Sentence
            parts={placeParagraph(place.place, place.items.length, place.text)}
          />
        )}
        {error && (
          <p
            role="alert"
            className="type-small m-0 font-semibold text-danger-text"
          >
            {error}
          </p>
        )}

        {unknown && unknown.inPhotos.length > 0 && (
          <div className="flex flex-col gap-2">
            <h3 className={H3}>In its photos</h3>
            <Rows
              label="Items whose photos show it"
              items={unknown.inPhotos}
              reason={PHOTO_REASON}
              onChoose={onChoose}
            />
          </div>
        )}
        {unknown && unknown.mightBe.length > 0 && (
          <div className="flex flex-col gap-2">
            <h3 className={H3}>Might be</h3>
            <Rows
              label="Items it might be"
              items={unknown.mightBe}
              onChoose={onChoose}
            />
          </div>
        )}
        {place && (
          <Rows
            label="Items kept there"
            items={place.items}
            onChoose={onChoose}
          />
        )}

        {unknown && <FindItem onChoose={onChoose} />}

        {unknown?.rememberable && (
          <>
            <Button size="lg" block icon={ScanLine} onClick={onScanLabel}>
              Scan its Bindex label
            </Button>
            <div className="flex flex-col gap-2">
              <p className="type-small m-0 text-muted">Not in Bindex yet?</p>
              <Button
                size="lg"
                block
                icon={Plus}
                href={addItemHref(unknown.text)}
              >
                Add it to Bindex
              </Button>
              <div>
                <Button variant="ghost" href={addByHandHref(unknown.text)}>
                  Add by hand instead
                </Button>
              </div>
            </div>
          </>
        )}
      </div>
    </BottomSheet>
  );
}

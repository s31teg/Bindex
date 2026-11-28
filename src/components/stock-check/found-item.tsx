"use client";

import { ChevronLeft } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  addFoundItemAction,
  searchFoundItemsAction,
} from "@/app/(app)/check/actions";
import {
  BottomSheet,
  Button,
  QuantityStepper,
  SearchField,
} from "@/components/ui";
import type { FoundItem } from "./types";

export type FoundItemSheetProps = {
  open: boolean;
  onClose: () => void;
  checkId: string;
  /** Where it is counted: the place being checked right now. */
  locationId: string;
  /** That place as shown ("Box 01 / B2"). */
  place: string;
  /** Called after the item is added and counted, with its name for the toast. */
  onAdded: (itemName: string, quantity: number) => void;
};

const nameOf = (item: FoundItem) =>
  item.spec ? `${item.name} ${item.spec}` : item.name;

/**
 * "Found something else here": search for an item, then count it in this
 * place. It is added to the check with 0 expected, so the difference shows in
 * the review.
 */
export function FoundItemSheet({
  open,
  onClose,
  checkId,
  locationId,
  place,
  onAdded,
}: FoundItemSheetProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<FoundItem[] | null>(null);
  const [chosen, setChosen] = useState<FoundItem | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

  // A fresh start each time the sheet opens.
  useEffect(() => {
    if (open) {
      setQuery("");
      setResults(null);
      setChosen(null);
      setQuantity(1);
      setError(null);
    }
  }, [open]);

  // Search as the person types, after a short pause.
  useEffect(() => {
    const text = query.trim();
    if (!text) {
      setResults(null);
      return;
    }
    const mine = ++latest.current;
    const timer = setTimeout(async () => {
      try {
        const found = await searchFoundItemsAction({ query: text });
        if (mine === latest.current) setResults(found.ok ? found.data : []);
      } catch {
        if (mine === latest.current) setResults([]);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);

  async function add() {
    if (!chosen) return;
    setBusy(true);
    setError(null);
    try {
      const done = await addFoundItemAction({
        checkId,
        itemId: chosen.id,
        locationId,
        countedQty: quantity,
      });
      if (!done.ok) {
        setError(done.error.message);
        return;
      }
      onAdded(nameOf(chosen), quantity);
    } catch {
      setError("Could not reach Bindex. Check the connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title="Found something else here"
    >
      {chosen ? (
        <div className="flex flex-col gap-4">
          <Button
            variant="ghost"
            icon={ChevronLeft}
            onClick={() => setChosen(null)}
            className="self-start"
          >
            Choose another
          </Button>
          <div className="flex flex-col gap-1">
            <p className="type-body-strong m-0">{chosen.name}</p>
            {chosen.spec && (
              <p className="type-spec m-0 text-muted">{chosen.spec}</p>
            )}
            <p className="type-small m-0 text-muted">
              Counted in <span className="type-code text-ink">{place}</span>
            </p>
          </div>
          <QuantityStepper
            label={`How many ${chosen.unit} are here`}
            value={quantity}
            onChange={setQuantity}
          />
          {error && (
            <p
              role="alert"
              className="type-small m-0 font-semibold text-danger-text"
            >
              {error}
            </p>
          )}
          <Button
            variant="primary"
            size="lg"
            block
            busy={busy}
            busyLabel="Adding…"
            onClick={add}
          >
            Add and count
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <SearchField
            label="Search for the item"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onClear={() => setQuery("")}
          />
          {results !== null && results.length === 0 && (
            <p className="type-body m-0 text-muted">
              Nothing matches “{query.trim()}”. Add the item in Inventory first.
            </p>
          )}
          {results !== null && results.length > 0 && (
            <ul
              aria-label="Matching items"
              className="m-0 flex list-none flex-col divide-y divide-line overflow-hidden rounded-lg border border-wall p-0"
            >
              {results.map((item) => (
                <li key={item.id} className="m-0">
                  <button
                    type="button"
                    onClick={() => setChosen(item)}
                    className="flex min-h-18 w-full flex-col items-start justify-center gap-0.5 bg-surface px-4 py-2 text-left text-ink active:bg-surface-2"
                  >
                    <span className="type-body-strong">{item.name}</span>
                    {item.spec && (
                      <span className="type-spec text-muted">{item.spec}</span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </BottomSheet>
  );
}

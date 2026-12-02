"use client";

import { Camera, Pencil, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  giveItemThisHome,
  searchItemsToPlace,
} from "@/app/(app)/places/actions";
import type { FoundItem } from "@/app/(app)/places/handlers";
import { putHerePhotoLine } from "@/components/intake/photo-words";
import { useStartDraft } from "@/components/intake/use-start-draft";
import { BottomSheet, Button, SearchField, useToast } from "@/components/ui";
import { useOpenAdd, useSheetOpen } from "./add-here";
import type { PlaceSheetKey } from "./add-here-model";
import { FormError, useRunner } from "./use-runner";

const PUT_HERE = "Put something here";

/**
 * The card's "Put something here" on an archived organiser box, or one inside an
 * archived place, which can take nothing: the button stays and says why
 * (design-spec amendment 43), by opening the page's Add sheet, whose body is the
 * warning and the way to Unarchive. None of the put-here sheet (its search, its
 * photo, its Add by hand address) is drawn on such a page.
 */
export function BlockedPutHere() {
  const openAdd = useOpenAdd();
  return (
    <Button
      variant="secondary"
      icon={Plus}
      block
      aria-haspopup="dialog"
      onClick={openAdd}
    >
      {PUT_HERE}
    </Button>
  );
}

export type PutHereProps = {
  /** The compartment or place that becomes the item's home. */
  locationId: string;
  /** "B2", "Drawer 2": for the sheet title and the toast. */
  placeName: string;
  /** The place's short code, which the add screens carry; its id stands in when it has none. */
  placeCode?: string | null;
  /** Adding a brand new item here by hand: /inventory/new?place=<code>. */
  newItemHref: string;
  variant?: "primary" | "secondary" | "ghost";
  /**
   * Whether packaging photos are read on this server (an API key is set). The
   * server page passes `isVisionEnabled()`: this is a client component and
   * cannot ask. It decides what the line under the buttons promises.
   */
  visionEnabled: boolean;
  /**
   * `"put-here"` on a page whose "Add here" can also open this sheet
   * (design-spec amendment 50): the open state is the page's, and the card's
   * button stays. Without it the component keeps its own state.
   */
  sheet?: Extract<PlaceSheetKey, "put-here">;
};

/**
 * "Put something here": opens a sheet that finds an existing item by search
 * and gives it this place as a home (stock stays where it is, with a
 * zero-quantity row here), or adds a new item here: from a photo of its
 * packaging (the camera opens at once and the draft starts with this place;
 * it is read when the server reads photos, and kept with the item either way),
 * or by hand.
 */
export function PutHere({
  locationId,
  placeName,
  placeCode = null,
  newItemHref,
  variant = "secondary",
  visionEnabled,
  sheet,
}: PutHereProps) {
  const { open, setOpen } = useSheetOpen(sheet);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<FoundItem[] | null>(null);
  const [searchFailed, setSearchFailed] = useState(false);
  const toast = useToast();
  const { run, pending, failure, clear } = useRunner();
  const camera = useRef<HTMLInputElement>(null);
  // The router keeps this page's state while a draft is open over it: when the
  // page is shown again the sheet is closed, not left open on a stale button.
  const draft = useStartDraft(
    { id: locationId, code: placeCode },
    { onHidden: close },
  );

  useEffect(() => {
    const text = query.trim();
    if (!open || text.length === 0) {
      setFound(null);
      setSearchFailed(false);
      return;
    }
    let stale = false;
    const timer = setTimeout(() => {
      searchItemsToPlace({ query: text })
        .then((result) => {
          if (stale) return;
          setSearchFailed(!result.ok);
          setFound(result.ok ? result.data : []);
        })
        .catch(() => {
          if (!stale) setSearchFailed(true);
        });
    }, 250);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [query, open]);

  function close() {
    setOpen(false);
    setQuery("");
    clear();
  }

  function onPick(event: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    void draft.begin(files);
  }

  function put(item: FoundItem) {
    run(
      () => giveItemThisHome({ itemId: item.id, locationId }),
      (placement) => {
        setOpen(false);
        setQuery("");
        toast.show({
          message: placement.created
            ? `${item.name} now lives in ${placeName}.`
            : `${item.name} already lives in ${placeName}.`,
        });
      },
    );
  }

  return (
    <>
      <Button
        variant={variant}
        icon={Plus}
        block
        onClick={(event) => setOpen(true, event.currentTarget)}
      >
        {PUT_HERE}
      </Button>
      <BottomSheet
        open={open}
        onClose={close}
        title={`Put something in ${placeName}`}
        description="Find an item to give it this home. Its stock stays where it is until you move it."
        footer={
          <Button size="lg" onClick={close}>
            Cancel
          </Button>
        }
      >
        {open && (
          <div className="flex flex-col gap-3">
            <SearchField
              label="Search items"
              placeholder="Name, spec or code"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.preventDefault();
              }}
              onClear={() => setQuery("")}
              resultCount={found ? `${found.length}` : undefined}
            />
            {searchFailed && (
              <p className="type-small m-0 text-muted">
                The search did not work. Try again.
              </p>
            )}
            {found && found.length === 0 && !searchFailed && (
              <p className="type-small m-0 text-muted">
                No item matches "{query.trim()}".
              </p>
            )}
            {found && found.length > 0 && (
              <ul
                aria-label="Matching items"
                className="m-0 flex max-h-[40dvh] list-none flex-col divide-y divide-line overflow-y-auto p-0"
              >
                {found.map((item) => (
                  <li
                    key={item.id}
                    className="m-0 flex items-center gap-3 py-2"
                  >
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="type-body-strong truncate">
                        {item.name}
                      </span>
                      <span className="type-small truncate text-muted">
                        {[item.spec, item.material].filter(Boolean).join(" · ")}
                      </span>
                      <span className="type-small truncate text-muted">
                        {item.homePath
                          ? `Now in ${item.homePath}`
                          : "No home yet"}
                      </span>
                    </span>
                    <Button
                      onClick={() => put(item)}
                      held={pending}
                      aria-label={`Put ${item.name} ${item.spec ?? ""} here`.replace(
                        /\s+/g,
                        " ",
                      )}
                    >
                      Put here
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            <FormError failure={failure} />
            <div className="flex flex-col gap-2 border-t border-line pt-3">
              <h3 className="type-small-strong m-0">Add a new item here</h3>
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
              <Button
                variant="primary"
                size="lg"
                block
                icon={Camera}
                busy={draft.busy}
                busyLabel="Starting a draft…"
                onClick={() => draft.choose(camera.current)}
              >
                Take photo
              </Button>
              <Button
                href={newItemHref}
                size="lg"
                block
                icon={Pencil}
                disabled={draft.busy}
              >
                Add by hand
              </Button>
              <p className="type-small m-0 text-muted">
                {putHerePhotoLine(visionEnabled)}
              </p>
              {draft.error && (
                <div role="alert" className="flex flex-col gap-2">
                  <p className="type-small m-0 text-danger-text">
                    {draft.error} The photo was not lost.
                  </p>
                  <div>
                    <Button onClick={() => void draft.retry()}>
                      Try again
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </BottomSheet>
    </>
  );
}

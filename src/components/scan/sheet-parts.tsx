"use client";

import { ChevronRight, MapPin } from "lucide-react";
import { PartPicture } from "@/components/part-picture";
import { PhotoFrame } from "@/components/photo-frame";
import {
  Button,
  Chip,
  Icon,
  Qty,
  StockGlyph,
  VisuallyHidden,
} from "@/components/ui";
import { Pressable } from "@/components/ui/pressable";
import {
  nameOf,
  placeLink,
  placeSentence,
  quantityLine,
  showsPath,
} from "./put-away-model";
import type { PutPlace, ScanItem } from "./types";

/**
 * The parts the Put away sheet and the Take out sheet draw alike: the item as a row, the place as a block, and the
 * quantity line. They read only what a `ScanItem` and a `PutPlace` carry, so each sheet passes its own view's.
 */

/** The small caps label above a block ("Goes in", "Comes from"). */
export const CAPS = "type-caps-label m-0 text-muted";

/** The item as one 56 px row link: picture, name, spec, chevron. */
export function ItemRow({ item }: { item: ScanItem }) {
  const name = nameOf(item);
  return (
    <Pressable
      href={item.href}
      aria-label={`Open ${name}`}
      className="box-border flex min-h-14 items-center gap-3 rounded-md text-ink no-underline active:bg-surface-2"
    >
      <PartPicture
        name={item.name}
        spec={item.spec}
        material={item.material}
        kind={item.kind}
        pictureChoice={item.pictureChoice}
        slot={{ width: 48, height: 48 }}
        shownAs={{ width: 48, height: 48 }}
        loading="eager"
        fallback={
          <PhotoFrame
            src={item.photoSrc}
            alt=""
            size={48}
            className="flex-none"
          />
        }
      />
      <span className="flex min-w-0 flex-1 flex-col">
        {/* The name is shown whole: the owner is asked to check it is the right item. */}
        <span className="type-body-strong break-words">{item.name}</span>
        {item.spec && (
          <span className="type-spec break-words text-muted">{item.spec}</span>
        )}
      </span>
      <Icon icon={ChevronRight} size={20} className="flex-none text-muted" />
    </Pressable>
  );
}

/**
 * The place, before anything else: the parent in h2, the place's own name in display, never Index Blue. `lead` is the
 * small label above it: "Goes in" for Put away, "Comes from" for Take out.
 */
export function PlaceBlock({
  place,
  lead = "Goes in",
}: {
  place: PutPlace;
  lead?: string;
}) {
  const link = placeLink(place);
  return (
    <div className="flex flex-col gap-1">
      <p className={CAPS}>{lead}</p>
      <VisuallyHidden>{placeSentence(place, lead)}</VisuallyHidden>
      <div aria-hidden="true" className="flex flex-col">
        {place.parent && (
          <h3 className="type-h2 m-0 break-words text-ink">{place.parent}</h3>
        )}
        <p className="type-display m-0 break-words text-ink">{place.name}</p>
        {showsPath(place) && (
          <p className="type-small m-0 text-muted">{place.path}</p>
        )}
      </div>
      <div>
        <Button
          href={place.href}
          icon={place.link === "map" ? MapPin : undefined}
          aria-label={link.name}
          className="-ml-2"
          variant="ghost"
          wrap
        >
          {link.text}
        </Button>
      </div>
    </div>
  );
}

/** The part's stock glyph, the count at this place, and the part's LOW or OUT chip. */
export function QuantityLine({
  item,
  place,
}: {
  item: ScanItem;
  place: PutPlace;
}) {
  const state = item.state;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <StockGlyph state={state} size={24} />
      <Qty value={place.quantity} />
      <span className="type-small text-muted">
        {quantityLine(place).replace(/^\d+ /, "")}
      </span>
      {state === "low" && (
        <Chip
          kind="low"
          min={item.min ?? undefined}
          byDefault={item.minByDefault}
        />
      )}
      {state === "out" && <Chip kind="out" />}
    </div>
  );
}

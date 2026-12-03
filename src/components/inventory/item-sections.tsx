import type { ReactNode } from "react";
import {
  formatMovementWhen,
  MovementList,
  MovementRow,
} from "@/components/movement-row";
import { PartPicture, partPictureFor } from "@/components/part-picture";
import { PhotoFrame } from "@/components/photo-frame";
import { ReorderBlock } from "@/components/reorder-block";
import { Card } from "@/components/ui";
import { NEW_TAB_WORDS } from "@/components/ui/pressable";
import type { ItemKind, MovementReason } from "@/lib/domain";
import type { PictureChoice } from "@/lib/picture-choice/choice";
import { DefaultMinimumLine } from "./default-minimum-line";
import { ReorderTarget } from "./reorder-anchor";
import {
  SupplierLinkSheet,
  type SupplierLinkValues,
} from "./supplier-link-sheet";

/** A static neutral tag such as a material or category. Static: never a link or a button. */
export function TagChip({ children }: { children: ReactNode }) {
  return (
    <span className="type-chip inline-flex h-6 items-center rounded-sm bg-surface-2 px-2 text-ink">
      {children}
    </span>
  );
}

export type ItemHeroProps = {
  name: string;
  kind: ItemKind;
  spec: string | null;
  material: string | null;
  /** The owner's chosen picture, or null: Bindex decides. */
  pictureChoice: PictureChoice | null;
  category: string | null;
  /**
   * Where the category came from (`shownCategory`): "typed" is a chip as it
   * always was; "read" adds the words "read from its name and size" after it.
   */
  categorySource?: "typed" | "read";
  code: string | null;
  photoId: string | null;
  /** 96 px on the page, 72 px in the desktop panel. */
  photoSize?: 72 | 96;
  /** The panel's title already says the name. */
  hideName?: boolean;
  /** The panel's eyebrow already says the kind and the code. */
  hideMeta?: boolean;
  /**
   * The name is a heading by default. Where the page's own h1 already says it
   * (the item page), pass "p" so the page has one name heading, not two.
   */
  nameAs?: "h2" | "p";
  /** Hide the name from 1024 px, where the page header's h1 shows it. */
  nameOnPhoneOnly?: boolean;
};

/**
 * The picture of the part, when it shows one: 120 px on the page (96 px
 * under 360 px of window) and 96 px in the desktop panel.
 */
const HERO_PICTURE = {
  page: {
    slot: { width: 120, height: 120 },
    className: "size-24 min-[360px]:size-30",
  },
  panel: { slot: { width: 96, height: 96 }, className: "size-24" },
} as const;

/**
 * The picture, the name, the spec large in the mono face, and the material and
 * category chips. A part that shows a picture (Bindex draws it, or the owner
 * chose one) leads with its picture; the packaging
 * photo then follows as a 48 px thumbnail under the chips (still a link to the
 * full photo) and the empty photo placeholder is left out, since the picture
 * fills its place. A part it cannot draw keeps the photo frame as before.
 */
export function ItemHero({
  name,
  kind,
  spec,
  material,
  pictureChoice,
  category,
  categorySource = "typed",
  code,
  photoId,
  photoSize = 96,
  hideName = false,
  hideMeta = false,
  nameAs = "h2",
  nameOnPhoneOnly = false,
}: ItemHeroProps) {
  const Name = nameAs;
  const hero = HERO_PICTURE[photoSize === 72 ? "panel" : "page"];
  const drawn = partPictureFor(
    { name, spec, material, kind, pictureChoice },
    hero.slot,
  );
  const frame = (
    <PhotoFrame
      src={photoId ? `/media/${photoId}/thumb.webp` : null}
      alt={photoId ? `Photo of ${name}` : "No photo yet"}
      size={drawn ? 48 : photoSize}
    />
  );
  const photo = photoId ? (
    <a
      href={`/media/${photoId}/full.jpg`}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Open the full photo of ${name}${NEW_TAB_WORDS}`}
      className={drawn ? "w-fit rounded-md" : "flex-none rounded-md"}
    >
      {frame}
    </a>
  ) : (
    frame
  );
  return (
    <div className="flex items-start gap-4">
      {drawn ? (
        <PartPicture
          name={name}
          spec={spec}
          material={material}
          kind={kind}
          pictureChoice={pictureChoice}
          slot={hero.slot}
          loading="eager"
          imageClassName={hero.className}
        />
      ) : (
        photo
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        {!hideName && (
          <Name
            // As a paragraph it only repeats the page's h1 (which the phone
            // header cuts short): shown in full, but heard once.
            aria-hidden={nameAs === "p" ? true : undefined}
            className={`type-h2 m-0 [overflow-wrap:anywhere]${nameOnPhoneOnly ? " lg:hidden" : ""}`}
          >
            {name}
          </Name>
        )}
        {spec && (
          <p className="type-spec-large m-0 text-ink [overflow-wrap:anywhere]">
            {spec}
          </p>
        )}
        {(material || category) && (
          <div className="flex flex-wrap gap-2">
            {material && <TagChip>{material}</TagChip>}
            {category && <TagChip>{category}</TagChip>}
            {category && categorySource === "read" && (
              <span className="type-small self-center text-muted">
                read from its name and size
              </span>
            )}
          </div>
        )}
        {drawn && photoId && photo}
        {!hideMeta && (
          <p className="type-code m-0 text-muted">
            {kind === "part" ? "Part" : "Tool"}
            {code ? ` · ${code}` : ""}
          </p>
        )}
      </div>
    </div>
  );
}

export type ItemReorderProps = {
  itemId: string;
  link: (SupplierLinkValues & { url: string }) | null;
  /** The minimum in force. */
  minimum: number | null;
  /** The minimum is the default minimum: the Minimum row reads "10 (default)". */
  minimumByDefault?: boolean;
  /**
   * The server says the part is low only because of the default minimum: the
   * card begins "Low at or below 10, the default minimum." with a link to the
   * edit form. Never worked out from a live count.
   */
  lowByDefault?: boolean;
  /** The part's edit page, where "Set its own minimum" goes. */
  editHref?: string;
  /** Low or out and nothing else primary on the screen: the store button becomes the primary. */
  primary?: boolean;
};

/**
 * The reorder block: the primary store link with "Open store page", and the
 * button that adds or edits the link by hand.
 */
export function ItemReorder({
  itemId,
  link,
  minimum,
  minimumByDefault = false,
  lowByDefault = false,
  editHref,
  primary = false,
}: ItemReorderProps) {
  const line =
    lowByDefault && editHref && minimum !== null ? (
      <DefaultMinimumLine value={minimum} editHref={editHref} />
    ) : null;
  if (!link) {
    return (
      <Card eyebrow="Reorder">
        <ReorderTarget className="flex flex-col gap-3">
          {line}
          <p className="type-body m-0 text-muted">
            No store link yet. Add one to reorder in a tap.
          </p>
          <SupplierLinkSheet itemId={itemId} variant="secondary" />
        </ReorderTarget>
      </Card>
    );
  }
  return (
    <ReorderTarget className="flex flex-col gap-1">
      <ReorderBlock
        supplier={link.supplier}
        productName={link.productName}
        code={link.productCode}
        packSize={link.packQty}
        minimum={minimum}
        minimumByDefault={minimumByDefault}
        lead={line}
        storeUrl={link.url}
        primary={primary}
      />
      <SupplierLinkSheet itemId={itemId} link={link} />
    </ReorderTarget>
  );
}

export type MovementSummary = {
  id: number;
  reason: MovementReason;
  delta: number;
  createdAt: Date;
  /** The quantity a count found, when it is a count. */
  counted?: number;
  /** A second line: the place, the note, or that it was undone. */
  detail?: string;
};

/** The "Recent movements" card, with "Show all" when there are more than are shown. */
export function ItemMovements({
  movements,
  showAllHref,
  now,
  limit = 5,
}: {
  movements: MovementSummary[];
  showAllHref: string;
  /** The page's clock ("Today 14:02" counts from it); a server component does not read its own. */
  now: Date;
  limit?: number;
}) {
  if (movements.length === 0) {
    return (
      <Card eyebrow="Recent movements">
        <p className="type-body m-0 text-muted">
          Nothing has been counted or moved yet.
        </p>
      </Card>
    );
  }
  const shown = movements.slice(0, limit);
  return (
    <MovementList
      showAllHref={movements.length > limit ? showAllHref : undefined}
    >
      {shown.map((movement) => (
        <MovementRow
          key={movement.id}
          reason={movement.reason}
          delta={movement.delta}
          counted={movement.reason === "count" ? movement.counted : undefined}
          detail={movement.detail}
          when={formatMovementWhen(movement.createdAt, now)}
          dateTime={movement.createdAt.toISOString()}
        />
      ))}
    </MovementList>
  );
}

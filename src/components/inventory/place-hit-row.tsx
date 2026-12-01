import { ChevronRight } from "lucide-react";
import { PhotoFrame } from "@/components/photo-frame";
import { Icon } from "@/components/ui";
import { cx } from "@/components/ui/cx";
import { Pressable } from "@/components/ui/pressable";
import { RowList } from "../row-list";

export type PlaceHitRowProps = {
  /** Where the row goes: a place's page, at its Loose contents card. */
  href: string;
  /** The place's photo thumbnail, drawn in a 48 px frame; null draws `tile` instead. */
  photo: { thumbUrl: string } | null;
  /** The 2 to 3 character code tile ("B4"), drawn when there is no photo. */
  tile: string;
  /** Line 1: the place, bodyStrong, one line. */
  title: string;
  /** Line 2: what was found, one line. */
  detail: string;
  /** Line 2, after a " · ": "4 more", small and muted. Left out when there is no more. */
  more?: string;
  /** What goes between `detail` and `more`: " · " (the default), or " " when `more` continues the sentence ("… and 2 more"). */
  moreJoin?: string;
  /** The row's spoken name; the lines are not read separately. */
  label: string;
  /** `detail` in smallStrong (the lines a search matched, the default) or in small. */
  detailWeight?: "strong" | "regular";
  /**
   * Line 2 may wrap, up to three lines, where it is cut to one by default: a
   * bag's description and what it holds are what the row is for.
   */
  wrapDetail?: boolean;
};

/**
 * A place row (design-spec 7.34), used by Inventory's "Loose contents" block
 * and by a drawer's "Loose in the bins": one link at least 72 px tall, the
 * place's photo or its outlined code tile, two lines and a chevron. It draws
 * no glyph, no quantity and no chip: what is on a list is not counted.
 */
export function PlaceHitRow({
  href,
  photo,
  tile,
  title,
  detail,
  more,
  moreJoin = " \u00b7 ",
  label,
  detailWeight = "strong",
  wrapDetail = false,
}: PlaceHitRowProps) {
  return (
    <li className="m-0 flex">
      <Pressable
        href={href}
        aria-label={label}
        className="box-border flex min-h-18 w-full items-center gap-3 bg-surface px-4 py-3 text-ink no-underline focus-visible:outline-offset-[-2px] active:bg-surface-2"
      >
        {photo ? (
          <PhotoFrame src={photo.thumbUrl} alt="" size={48} />
        ) : (
          // The tile is 44 px in a 48 px slot, so the text lines up with the rows that have a photo.
          <span
            className="flex size-12 flex-none items-center justify-center"
            aria-hidden="true"
          >
            <span className="type-caps-title box-border flex size-11 items-center justify-center rounded-md border border-wall text-ink">
              {tile}
            </span>
          </span>
        )}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="type-body-strong truncate">{title}</span>
          <span className="flex min-w-0 type-small">
            <span
              className={cx(
                wrapDetail ? "line-clamp-3 break-words" : "truncate",
                detailWeight === "strong" ? "type-small-strong" : "text-muted",
              )}
            >
              {detail}
            </span>
            {more && (
              <span className="flex-none whitespace-pre text-muted">
                {moreJoin}
                {more}
              </span>
            )}
          </span>
        </span>
        <Icon icon={ChevronRight} size={20} className="flex-none text-muted" />
      </Pressable>
    </li>
  );
}

/** The places Inventory shows before "Show all n places". */
export const PLACE_HITS_SHOWN = 3;

/**
 * The "Loose contents" block of Inventory: the first three places as rows, then,
 * when there are more, a row "Show all 7 places" that opens the rest in place.
 */
export function PlaceHitList({
  rows,
  shown = PLACE_HITS_SHOWN,
  label,
}: {
  rows: readonly PlaceHitRowProps[];
  shown?: number;
  label?: string;
}) {
  const rest = rows.slice(shown);
  return (
    <RowList label={label}>
      {rows.slice(0, shown).map((row) => (
        <PlaceHitRow key={row.href} {...row} />
      ))}
      {rest.length > 0 && (
        <li className="m-0">
          <details className="group">
            <summary className="type-button box-border flex min-h-11 cursor-pointer list-none items-center bg-surface px-4 text-accent underline underline-offset-4 focus-visible:outline-offset-[-2px] active:bg-surface-2 [&::-webkit-details-marker]:hidden">
              Show all {rows.length} places
            </summary>
            <ul className="m-0 flex list-none flex-col divide-y divide-line border-line border-t p-0">
              {rest.map((row) => (
                <PlaceHitRow key={row.href} {...row} />
              ))}
            </ul>
          </details>
        </li>
      )}
    </RowList>
  );
}

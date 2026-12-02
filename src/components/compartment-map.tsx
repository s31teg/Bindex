"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { PartPicture, partPictureFor } from "@/components/part-picture";
import { StockGlyph } from "@/components/ui";
import { cx } from "@/components/ui/cx";
import { Pressable } from "@/components/ui/pressable";
import {
  drawnFreeAreas,
  freeCellName,
  type MapAxes,
  mapTracks,
  splitToolName,
  trackExtent,
} from "@/lib/bin-grid";
import {
  columnLetters,
  layoutGrid,
  type Span,
  spanName,
  spansOverlap,
} from "@/lib/grid";
import type { PictureChoice } from "@/lib/picture-choice/choice";
import {
  cutVariants,
  type SizeRole,
  sizeCut,
  sizeLevels,
} from "@/lib/size-lines";
import {
  hiddenColumnsHint,
  isNavKey,
  nextCompartment,
} from "./compartment-map-nav";

export type CompartmentState = "empty" | "occupied" | "low" | "out";

export type MapCompartment = {
  id: string;
  rowIdx: number;
  colIdx: number;
  /** Rows covered by a merged compartment; 1 when left out. */
  rowSpan?: number;
  /** Columns covered by a merged compartment; 1 when left out. */
  colSpan?: number;
  /** empty: no part assigned. occupied: a part lives here. low and out: its stock state. */
  state: CompartmentState;
  /** Quantity on hand; shown for occupied, low and out. Leave out for a part shown only as occupied. */
  quantity?: number;
  /** The part, for the spoken label. */
  itemName?: string;
  /**
   * What the cell shows in words: the size (the item's spec) and the name of
   * the item, or of the first of several. Leave out to show the state only.
   */
  words?: {
    size: string | null;
    name: string;
    /** With the name, size and kind, decides whether the cell shows the part's picture. Only for a cell that holds one part. */
    material?: string | null;
    kind?: string | null;
    /** The owner's chosen picture. Set with `material` and `kind`, for a cell of one part; left out is the same as null. */
    pictureChoice?: PictureChoice | null;
  };
  /** How many items the compartment holds; more than one shows "+n". */
  itemCount?: number;
  /** Link mode: the cell opens this page. */
  href?: string;
  /**
   * A line of the run being added that is set for this compartment: the cell
   * turns ink, shows the order number, the new size and the new name, and says
   * so. A selected cell shows as selected instead. A map with no `run` field
   * on any cell renders exactly as before.
   */
  run?: { order: number; size: string; name: string };
  /**
   * A bin of a bin grid (only with `axes` on the map; rowIdx, colIdx and the
   * spans then count cells of 21 mm): its name, shown muted while it is empty
   * and used to split a tool's name; leave out for a compartment.
   */
  name?: string;
  /** What a screen reader says in place of the cell's range: "Bin 1, A1-A5". */
  spoken?: string;
  /** A bin's height ("6U"), shown as the last line of its cell when the map is told to (Arrange bins). */
  height?: string;
};

export type CompartmentMapProps = {
  rows: number;
  cols: number;
  compartments: readonly MapCompartment[];
  /** The one selected compartment. */
  selectedId?: string | null;
  /** Button mode: called with the compartment's id. A cell with an `href` is a link instead. */
  onSelect?: (id: string) => void;
  /** Accessible name of the map, for example "Box 01 compartments". */
  label?: string;
  className?: string;
  /**
   * Classes added to every cell. The run's map passes a scroll margin here, so
   * a cell scrolled into view or focused is never left under the strip and the
   * bar that stick to the bottom of the screen.
   */
  cellClassName?: string;
  /**
   * A bin grid: which units the map draws split (`binMapAxes`). With it `rows`
   * and `cols` and every compartment's position count cells of 21 mm, a whole
   * unit is one track and a split unit one track a cell, each at least 44 px,
   * a unit no bin covers is drawn as a dashed free area, and "Front" sits under
   * the map. Without it the map is exactly what it always was.
   */
  axes?: MapAxes;
  /** A bin grid: a free area is a button, called with the cells it covers. Without it free areas are inert. */
  onFree?: (span: Span) => void;
  /** A bin grid: the cells chosen on the Arrange bins page; every bin or free area they touch is ink. */
  chosen?: readonly Span[];
  /** A bin grid: an outline drawn over the cells a bin would move to, with its range in it. */
  outline?: { span: Span; text: string } | null;
  /** A bin grid: the height of a row of a whole unit, 44 (the drawer page) or 60 px (Arrange bins). */
  rowPx?: 44 | 60;
  /**
   * A bin grid: with split rows the map shows at most eight rows of 44 px and
   * scrolls inside itself, letters and numbers in view (Arrange bins).
   */
  windowed?: boolean;
};

/** A compartment's name: its cell ("B2") or, merged, its full range ("A3-C4"). */
export function compartmentName(c: MapCompartment): string {
  return spanName({
    rowIdx: c.rowIdx,
    colIdx: c.colIdx,
    rowSpan: c.rowSpan ?? 1,
    colSpan: c.colSpan ?? 1,
  });
}

/**
 * The spoken label of a cell, with its state in words:
 * "D1, empty", "B2, Heat-set insert, 132 left", "E1, 8 left, low",
 * "D2, out", "C2, Hex nut, 6 left, low, selected".
 */
export function compartmentLabel(c: MapCompartment, selected: boolean): string {
  const parts: string[] = [c.spoken ?? compartmentName(c)];
  // A cell a run puts a line in is not empty any more, so the word is left out.
  if (c.state === "empty") {
    if (!c.run) parts.push("empty");
  } else {
    if (c.itemName) parts.push(c.itemName);
    if (c.state === "out") parts.push("out");
    else {
      if (c.quantity !== undefined) parts.push(`${c.quantity} left`);
      else if (c.state === "occupied") parts.push("occupied");
      if (c.state === "low") parts.push("low");
    }
  }
  if (c.run) {
    parts.push(`${c.run.order} in this run: ${c.run.name} ${c.run.size}`);
  }
  if (selected) parts.push("selected");
  return parts.join(", ");
}

/**
 * A cell is its own container (`@container`), so what it shows follows its
 * own width, not the window's. Padding plus border is 4 px a side for every
 * cell (4 px padding, or 2 px border and 2 px padding), so cells of one map
 * switch together.
 */
const CELL =
  "@container relative box-border flex min-w-0 flex-col items-stretch justify-center overflow-hidden text-center text-ink";

function cellTone(c: MapCompartment, selected: boolean): string {
  if (selected)
    return "border-2 border-on-accent bg-accent p-0.5 text-on-accent";
  // A line of the run: ink (amendment 7: ink means chosen in a multi-selection).
  if (c.run)
    return "border-2 border-on-inverse bg-inverse p-0.5 text-on-inverse";
  if (c.state === "low")
    return "border-2 border-on-warn-fill bg-warn-fill p-0.5 text-on-warn-fill";
  return "border-0 bg-surface p-1 active:bg-surface-2";
}

/**
 * Container widths (the cell's inside, in px) at which a size of so many
 * characters fits one line with the name under it. Written out whole, because
 * Tailwind only generates classes it finds in the source.
 */
const FIT_STEPS = {
  36: { size: "@min-[36px]:line-clamp-1", name: "@min-[36px]:block" },
  38: { size: "@min-[38px]:line-clamp-1", name: "@min-[38px]:block" },
  40: { size: "@min-[40px]:line-clamp-1", name: "@min-[40px]:block" },
  48: { size: "@min-[48px]:line-clamp-1", name: "@min-[48px]:block" },
  56: { size: "@min-[56px]:line-clamp-1", name: "@min-[56px]:block" },
  64: { size: "@min-[64px]:line-clamp-1", name: "@min-[64px]:block" },
  72: { size: "@min-[72px]:line-clamp-1", name: "@min-[72px]:block" },
  80: { size: "@min-[80px]:line-clamp-1", name: "@min-[80px]:block" },
  96: { size: "@min-[96px]:line-clamp-1", name: "@min-[96px]:block" },
  128: { size: "@min-[128px]:line-clamp-1", name: "@min-[128px]:block" },
  160: { size: "@min-[160px]:line-clamp-1", name: "@min-[160px]:block" },
} as const;
/** One character of the size (type-code, Martian Mono 12 px at 75%), rounded up. */
const SIZE_CHAR_PX = 7.3;
/** The name needs at least this much room to be worth showing. */
const NAME_MIN_PX = 48;

/**
 * The picture needs less room than a name: a strip 29 px wide still reads as a
 * screw, a nut or an insert (design-spec amendment 30), so it shows from 36 px
 * inside the cell, which is every cell (44 px less 8 of padding), where the
 * name needs 48. Only the size decides: it must take one line.
 */
const PICTURE_MIN_PX = 36;
/**
 * The strip's slot: the 44 by 24 picture, shown 16, 20 or 24 px high by the
 * cell's room (see below). Three lines must fit the cell's 52 px (56 from
 * 1024 px): the size and the quantity take 32 of them.
 */
const STRIP_SLOT = { width: 44, height: 24 } as const;

/**
 * The classes that put a size of `chars` characters on one line, or null when
 * no step holds it. `minPx` is the least room the line under the size needs:
 * a name 48, a picture 40.
 */
export function fitClasses(chars: number, minPx: number = NAME_MIN_PX) {
  const need = Math.max(minPx, Math.ceil(chars * SIZE_CHAR_PX));
  const step = (
    Object.keys(FIT_STEPS).map(Number) as (keyof typeof FIT_STEPS)[]
  )
    .sort((a, b) => a - b)
    .find((s) => s >= need);
  return step === undefined ? null : FIT_STEPS[step];
}

/**
 * The classes that show a level of the size from an inner width and hide the
 * level after it, one pair for each step of SIZE_STEPS_PX. Written out whole,
 * because Tailwind only generates classes it finds in the source.
 */
export const SIZE_STEP_CLASSES: Record<number, readonly [string, string]> = {
  42: ["@min-[42px]:block", "@min-[42px]:hidden"],
  43.2: ["@min-[43.2px]:block", "@min-[43.2px]:hidden"],
  48: ["@min-[48px]:block", "@min-[48px]:hidden"],
  50.4: ["@min-[50.4px]:block", "@min-[50.4px]:hidden"],
  54: ["@min-[54px]:block", "@min-[54px]:hidden"],
  57.6: ["@min-[57.6px]:block", "@min-[57.6px]:hidden"],
  60: ["@min-[60px]:block", "@min-[60px]:hidden"],
  64.8: ["@min-[64.8px]:block", "@min-[64.8px]:hidden"],
  66: ["@min-[66px]:block", "@min-[66px]:hidden"],
  72: ["@min-[72px]:block", "@min-[72px]:hidden"],
  78: ["@min-[78px]:block", "@min-[78px]:hidden"],
  79.2: ["@min-[79.2px]:block", "@min-[79.2px]:hidden"],
  84: ["@min-[84px]:block", "@min-[84px]:hidden"],
  86.4: ["@min-[86.4px]:block", "@min-[86.4px]:hidden"],
  90: ["@min-[90px]:block", "@min-[90px]:hidden"],
  93.6: ["@min-[93.6px]:block", "@min-[93.6px]:hidden"],
  96: ["@min-[96px]:block", "@min-[96px]:hidden"],
  100.8: ["@min-[100.8px]:block", "@min-[100.8px]:hidden"],
  102: ["@min-[102px]:block", "@min-[102px]:hidden"],
  108: ["@min-[108px]:block", "@min-[108px]:hidden"],
  114: ["@min-[114px]:block", "@min-[114px]:hidden"],
  115.2: ["@min-[115.2px]:block", "@min-[115.2px]:hidden"],
  120: ["@min-[120px]:block", "@min-[120px]:hidden"],
  122.4: ["@min-[122.4px]:block", "@min-[122.4px]:hidden"],
  126: ["@min-[126px]:block", "@min-[126px]:hidden"],
  129.6: ["@min-[129.6px]:block", "@min-[129.6px]:hidden"],
  132: ["@min-[132px]:block", "@min-[132px]:hidden"],
  136.8: ["@min-[136.8px]:block", "@min-[136.8px]:hidden"],
  138: ["@min-[138px]:block", "@min-[138px]:hidden"],
  144: ["@min-[144px]:block", "@min-[144px]:hidden"],
  150: ["@min-[150px]:block", "@min-[150px]:hidden"],
  151.2: ["@min-[151.2px]:block", "@min-[151.2px]:hidden"],
  156: ["@min-[156px]:block", "@min-[156px]:hidden"],
  158.4: ["@min-[158.4px]:block", "@min-[158.4px]:hidden"],
  162: ["@min-[162px]:block", "@min-[162px]:hidden"],
  165.6: ["@min-[165.6px]:block", "@min-[165.6px]:hidden"],
  168: ["@min-[168px]:block", "@min-[168px]:hidden"],
  172.8: ["@min-[172.8px]:block", "@min-[172.8px]:hidden"],
  174: ["@min-[174px]:block", "@min-[174px]:hidden"],
  180: ["@min-[180px]:block", "@min-[180px]:hidden"],
};

const SIZE_ROLE_CLASS: Record<SizeRole, string> = {
  code: "type-code font-bold",
  stack: "type-code-stack",
  small: "type-code-small",
};

/**
 * The lines of one level, each a block of its own that never wraps. What sits
 * beside the size (a "+1") goes on the first line and is never cut.
 */
function SizeLineSet({
  lines,
  face,
  beside,
}: {
  lines: readonly string[];
  face: SizeRole;
  /** A "+n", set in the size's own type. */
  beside?: string;
}) {
  return lines.map((line, index) => {
    const text = cx("whitespace-nowrap", SIZE_ROLE_CLASS[face]);
    return index === 0 && beside ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: the lines of one size, in order
      <span key={index} className="flex min-w-0 justify-center">
        <span className={cx("block", text)}>{line}</span>
        <span
          className={cx(
            "flex-none",
            SIZE_ROLE_CLASS[face],
            face !== "small" && "pl-0.5",
          )}
        >
          {beside}
        </span>
      </span>
    ) : (
      // biome-ignore lint/suspicious/noArrayIndexKey: the lines of one size, in order
      <span key={index} className={cx("block", text)}>
        {line}
      </span>
    );
  });
}

/**
 * A line that is cut: its text is set by cutVariants, one for each width the
 * cell passes, so the cut drops whole parts ("M3…") and is never left to the
 * browser's ellipsis.
 */
function CutLine({ line, beside }: { line: string; beside: string }) {
  const variants = cutVariants(line, beside);
  return variants.map((variant, index) => {
    const next = variants[index + 1];
    return (
      <span
        key={variant.text}
        className={cx(
          index === 0 ? "block" : "hidden",
          index > 0 && SIZE_STEP_CLASSES[variant.fromPx]?.[0],
        )}
      >
        <span
          className={cx("block", next && SIZE_STEP_CLASSES[next.fromPx]?.[1])}
        >
          <SizeLineSet lines={[variant.text]} face="small" beside={beside} />
        </span>
      </span>
    );
  });
}

/**
 * A held part's size (design-spec amendment 27(b)): each level of sizeLevels
 * shows from its own inner width, and below it the next one does; a size no
 * level holds in the narrowest cells ends with sizeCut. `beside` is a "+n",
 * which stands on the first line.
 */
function SizeLines({ size, beside = "" }: { size: string; beside?: string }) {
  const levels = sizeLevels(size, beside);
  const from = (level: number): React.ReactNode => {
    const here = levels[level];
    if (!here) {
      return (sizeCut(size, beside) ?? []).map((line, index) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: the lines of one size, in order
          key={index}
          className={cx(
            "block",
            line.fromPx > 0 && "hidden",
            line.fromPx > 0 && SIZE_STEP_CLASSES[line.fromPx]?.[0],
          )}
        >
          <CutLine line={line.line} beside={index === 0 ? beside : ""} />
        </span>
      ));
    }
    if (here.fromPx === 0) {
      return (
        <SizeLineSet lines={here.lines} face={here.role} beside={beside} />
      );
    }
    const [show, hide] = SIZE_STEP_CLASSES[here.fromPx] ?? [];
    return (
      <>
        <span className={cx("hidden", show)}>
          <SizeLineSet lines={here.lines} face={here.role} beside={beside} />
        </span>
        <span className={cx("block", hide)}>{from(level + 1)}</span>
      </>
    );
  };
  return (
    <span data-cell-size="" className="block min-w-0">
      {from(0)}
    </span>
  );
}

/** A size that may break onto a second line before a × sign ("M2×3.5" / "×4"), never inside a number. */
function SizeText({
  size,
  keepTokens = false,
}: {
  size: string;
  /** Never break inside a part: "M10" and "M2.5" stay whole, so a size is not misread. */
  keepTokens?: boolean;
}) {
  const parts = size.split(/(?=×)/u);
  return (
    <>
      {parts.map((part, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one string, in order
        <Fragment key={index}>
          {index > 0 && <wbr />}
          {keepTokens ? (
            <span className="whitespace-nowrap">{part}</span>
          ) : (
            part
          )}
        </Fragment>
      ))}
    </>
  );
}

/**
 * The cell's quantity line: the number alone in stock (muted), and the glyph
 * before it when low or out, so the state never rests on the fill's colour.
 */
function QuantityLine({
  c,
  selected,
}: {
  c: MapCompartment;
  selected: boolean;
}) {
  const onFill = selected || c.state === "low";
  if (c.state === "out") {
    return (
      <span className="flex items-center justify-center gap-0.5">
        <StockGlyph
          state="out"
          size={20}
          className="-my-0.5"
          tone={selected ? "current" : "state"}
        />
        <span className="type-code font-bold">0</span>
      </span>
    );
  }
  if (c.quantity === undefined) {
    // Several items: no one number. A low one still says so.
    return c.state === "low" ? (
      <span className="flex items-center justify-center">
        <StockGlyph state="low" size={20} tone="current" className="-my-0.5" />
      </span>
    ) : null;
  }
  if (c.state === "low") {
    return (
      <span className="flex items-center justify-center gap-0.5">
        <StockGlyph state="low" size={20} tone="current" className="-my-0.5" />
        <span className="type-code font-bold">{c.quantity}</span>
      </span>
    );
  }
  return (
    <span className={cx("type-code block", !onFill && "text-muted")}>
      {c.quantity}
    </span>
  );
}

function CellContent({
  c,
  selected,
  short = false,
}: {
  c: MapCompartment;
  selected: boolean;
  /**
   * A bin one unit tall on a map whose whole units are 44 px: 36 px inside, room
   * for the size and the quantity only. The picture strip and the name line,
   * which would need a third line, are left out (a held part is named by its
   * size, as in a narrow cell).
   */
  short?: boolean;
}) {
  const merged = (c.rowSpan ?? 1) > 1 || (c.colSpan ?? 1) > 1;
  const tall = (c.rowSpan ?? 1) > 1;
  const onFill = selected || c.state === "low";
  if (c.run && !selected) {
    // The order number sits top-left, the size takes the line beside it and the
    // name goes under it where the cell has room (the same steps as a held part).
    const fit = fitClasses(c.run.size.length + 2);
    return (
      <>
        <span className="flex min-w-0 items-start gap-0.5">
          <span
            data-run-order=""
            className="type-code flex-none font-bold"
            aria-hidden="true"
          >
            {c.run.order}
          </span>
          <span
            className={cx(
              "type-code line-clamp-2 min-w-0 flex-1 font-bold",
              fit?.size,
            )}
          >
            <SizeText size={c.run.size} keepTokens />
          </span>
        </span>
        <span
          className={cx(
            "type-caption-condensed hidden truncate",
            tall ? fitClasses(0)?.name : fit?.name,
          )}
        >
          {c.run.name}
        </span>
      </>
    );
  }
  if (c.state === "empty" || !c.words) {
    // Empty: blank, or its name when merged or selected. A bin of a bin grid
    // always shows its own name (its cells are not compartments), and its
    // height when the map is told to show heights.
    const isBin = c.name !== undefined;
    return (
      <>
        {(merged || selected || isBin) && (
          <span
            className={cx(
              isBin
                ? "type-caption-condensed block truncate font-semibold"
                : "type-code block truncate font-bold",
              !onFill && "text-muted",
            )}
          >
            {isBin ? c.name : compartmentName(c)}
          </span>
        )}
        {c.state !== "empty" && <QuantityLine c={c} selected={selected} />}
        {c.height && <HeightLine c={c} onFill={onFill} />}
      </>
    );
  }
  const more = Math.max(0, (c.itemCount ?? 1) - 1);
  const plus = more > 0 ? `+${more}` : "";
  const { size, name } = c.words;
  const plusMark = more > 0 && (
    <span className="type-code flex-none pl-0.5 font-bold">{plus}</span>
  );
  if (!size) {
    // No size: the name is the words, its first word on one line and the
    // rest on the next, each cut with an ellipsis when it does not fit. In a
    // bin of a bin grid a leading number and unit stay together ("2.5 mm"),
    // and the rest wraps onto up to three lines before it is cut.
    if (c.name !== undefined) {
      const split = splitToolName(name);
      return (
        <>
          <span className="flex min-w-0 justify-center">
            <span className="type-caption-condensed min-w-0 truncate font-semibold">
              {split.head}
            </span>
            {plusMark}
          </span>
          {split.rest && !short && (
            <span className="type-caption-condensed line-clamp-3 block min-w-0 [overflow-wrap:anywhere] font-semibold">
              {split.rest}
            </span>
          )}
          <QuantityLine c={c} selected={selected} />
          {c.height && <HeightLine c={c} onFill={onFill} />}
        </>
      );
    }
    const [head = "", ...rest] = name.trim().split(/\s+/u);
    return (
      <>
        <span className="flex min-w-0 justify-center">
          <span className="type-caption-condensed min-w-0 truncate font-semibold">
            {head}
          </span>
          {plusMark}
        </span>
        {rest.length > 0 && (
          <span className="type-caption-condensed block truncate font-semibold">
            {rest.join(" ")}
          </span>
        )}
        <QuantityLine c={c} selected={selected} />
      </>
    );
  }
  // The size is monospace, so its width is known from its length: it takes
  // one line, with the name under it, from the step its length needs, and two
  // lines (broken before a ×) without the name below that.
  const fit = fitClasses(size.length + plus.length);
  // A cell that holds one part that shows a picture (drawn by Bindex, or chosen) shows it, a strip, in
  // place of the name line, by the same rule: where the size takes one line
  // with 40 px or more beside it, else the size alone, as before.
  const picture =
    more === 0 && !short
      ? partPictureFor(
          {
            name,
            spec: size,
            material: c.words.material,
            kind: c.words.kind,
            pictureChoice: c.words.pictureChoice ?? null,
          },
          STRIP_SLOT,
        )
      : null;
  if (picture) {
    const pictureFit = fitClasses(size.length, PICTURE_MIN_PX);
    return (
      <>
        <span className="flex min-w-0 items-start justify-center">
          <SizeLines size={size} />
        </span>
        <span
          aria-hidden="true"
          data-cell-picture=""
          className={cx(
            "hidden",
            tall ? fitClasses(0, PICTURE_MIN_PX)?.name : pictureFit?.name,
          )}
        >
          <PartPicture
            name={name}
            spec={size}
            material={c.words.material}
            kind={c.words.kind}
            pictureChoice={c.words.pictureChoice ?? null}
            slot={STRIP_SLOT}
            className="justify-center"
            imageClassName={
              // 16 px high (29 wide) in a cell under 48 px inside, 20 px (36 wide) from there, 24 px from 1024 px.
              // The quantity line is 20 px tall beside a low or out glyph, so the strip stays a size smaller there.
              c.state === "low" || c.state === "out"
                ? "h-4 w-auto lg:h-5"
                : "h-4 w-auto @min-[48px]:h-5 lg:@min-[48px]:h-6"
            }
          />
        </span>
        <QuantityLine c={c} selected={selected} />
        {c.height && <HeightLine c={c} onFill={onFill} />}
      </>
    );
  }
  return (
    <>
      <span className="flex min-w-0 items-start justify-center">
        <SizeLines size={size} beside={plus} />
      </span>
      {!short && (
        <span
          className={cx(
            "type-caption-condensed hidden truncate",
            tall ? fitClasses(0)?.name : fit?.name,
            !onFill && "text-muted",
          )}
        >
          {more > 0 ? `${c.itemCount} items` : name}
        </span>
      )}
      <QuantityLine c={c} selected={selected} />
      {c.height && <HeightLine c={c} onFill={onFill} />}
    </>
  );
}

/**
 * A bin's height as the last line of its cell ("6U", mono): shown only when the
 * cell has room after its words, which a bin one unit tall holding a part does
 * not (the page's own card says it there).
 */
function HeightLine({ c, onFill }: { c: MapCompartment; onFill: boolean }) {
  const roomy = c.state === "empty" || (c.rowSpan ?? 1) >= 4;
  return (
    <span
      data-cell-height=""
      className={cx(
        "type-code-small block truncate",
        !onFill && "text-muted",
        !roomy && "hidden",
      )}
    >
      {c.height}
    </span>
  );
}

/**
 * An organiser box as a grid of cells on wall-coloured lines (2 px walls),
 * with column letters across the top and row numbers down the left. Cells are
 * at least 44 px square (56 px tall from 1024 px) and are links (give `href`)
 * or buttons (give `onSelect`); with neither they are static. Every cell says
 * its state in words in its aria-label. A box too wide for its container
 * scrolls sideways inside the map, the row numbers stay in view behind a
 * right wall, a hint names the hidden columns ("G–J"), and the selected cell
 * is centred on open. The scroll box leaves 8 px of room on the left, right
 * and bottom so the focus ring and its halo are never clipped. Arrow keys, Home and End move between
 * cells (one tab stop, roving). Merged compartments span cells and show their
 * range.
 */
export function CompartmentMap(props: CompartmentMapProps) {
  // A bin grid (it brings its axes) is drawn by its own component; an organiser
  // box's map is the one below and nothing about it changes.
  return props.axes ? (
    <BinAxesMap {...props} axes={props.axes} />
  ) : (
    <PlainCompartmentMap {...props} />
  );
}

function PlainCompartmentMap({
  rows,
  cols,
  compartments,
  selectedId = null,
  onSelect,
  label = "Compartments",
  className,
  cellClassName,
}: CompartmentMapProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const layout = useMemo(
    () =>
      layoutGrid(
        rows,
        cols,
        compartments.map((c) => ({
          ...c,
          rowSpan: c.rowSpan ?? 1,
          colSpan: c.colSpan ?? 1,
        })),
      ),
    [rows, cols, compartments],
  );
  const [focusId, setFocusId] = useState<string | null>(null);
  const [hiddenHint, setHiddenHint] = useState("");
  const stopId =
    (focusId && layout.cells.some((c) => c.id === focusId) ? focusId : null) ??
    (selectedId && layout.cells.some((c) => c.id === selectedId)
      ? selectedId
      : null) ??
    layout.cells[0]?.id ??
    null;

  // Centre the selected cell on open, inside the map only (never scroll the page).
  useEffect(() => {
    const box = scrollRef.current;
    if (!box || !selectedId) return;
    const cell = Array.from(
      box.querySelectorAll<HTMLElement>("[data-cell-id]"),
    ).find((el) => el.dataset.cellId === selectedId);
    if (!cell || box.scrollWidth <= box.clientWidth) return;
    const boxRect = box.getBoundingClientRect();
    const cellRect = cell.getBoundingClientRect();
    const left = cellRect.left - boxRect.left + box.scrollLeft;
    box.scrollLeft = Math.max(0, left - (box.clientWidth - cellRect.width) / 2);
  }, [selectedId]);

  // Name the columns the box hides, now and after every scroll or resize.
  useEffect(() => {
    const box = scrollRef.current;
    if (!box) return;
    const measure = () => {
      if (box.scrollWidth <= box.clientWidth + 1) {
        setHiddenHint("");
        return;
      }
      const sticky = box.querySelector<HTMLElement>("[data-row-numbers]");
      const boxRect = box.getBoundingClientRect();
      const view = {
        left: boxRect.left + (sticky?.getBoundingClientRect().width ?? 0),
        right: boxRect.right,
      };
      const heads = Array.from(
        box.querySelectorAll<HTMLElement>("[data-col-head]"),
      ).map((head) => head.getBoundingClientRect());
      setHiddenHint(hiddenColumnsHint(heads, view));
    };
    measure();
    box.addEventListener("scroll", measure, { passive: true });
    if (typeof ResizeObserver === "undefined") {
      return () => box.removeEventListener("scroll", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => {
      box.removeEventListener("scroll", measure);
      observer.disconnect();
    };
  }, []);

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (!isNavKey(event.key)) return;
    const el = (event.target as HTMLElement).closest<HTMLElement>(
      "[data-cell-id]",
    );
    if (!el?.dataset.cellId) return;
    const next = nextCompartment(
      layout.cells,
      rows,
      cols,
      el.dataset.cellId,
      event.key,
    );
    if (!next) return;
    event.preventDefault();
    setFocusId(next.id);
    const target = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>("[data-cell-id]"),
    ).find((node) => node.dataset.cellId === next.id);
    target?.focus();
  }

  const rowSize = "auto-rows-[60px] lg:auto-rows-[64px]";
  return (
    <div className={cx("flex w-full min-w-0 flex-col gap-2", className)}>
      {/* biome-ignore lint/a11y/useSemanticElements: a group of cells; the arrow-key handler lives on it */}
      <div
        role="group"
        aria-label={label}
        onKeyDown={onKeyDown}
        onFocus={(event) => {
          const id = (event.target as HTMLElement).dataset?.cellId;
          if (id) setFocusId(id);
        }}
        className="max-w-full min-w-0"
      >
        <div
          ref={scrollRef}
          className="relative flex w-full scroll-pr-2 scroll-pl-8 overflow-x-auto overscroll-x-contain rounded-md border border-wall bg-bg"
        >
          <div
            data-row-numbers=""
            className="sticky left-0 z-[2] flex w-6 flex-none flex-col border-wall border-r bg-bg"
          >
            <div className="h-6" aria-hidden="true" />
            <div
              className={cx("grid gap-[2px] p-[2px]", rowSize)}
              aria-hidden="true"
            >
              {Array.from({ length: rows }, (_, r) => (
                <span
                  // biome-ignore lint/suspicious/noArrayIndexKey: rows are positional
                  key={r}
                  className="type-code flex items-center justify-center text-muted"
                >
                  {r + 1}
                </span>
              ))}
            </div>
          </div>
          <div
            className="flex flex-1 flex-col pr-2 pb-2 pl-2"
            style={{ minWidth: `${cols * 46 + 2 + 16}px` }}
          >
            <div
              aria-hidden="true"
              className="grid h-6 gap-[2px] px-[2px]"
              style={{
                gridTemplateColumns: `repeat(${cols}, minmax(44px, 1fr))`,
              }}
            >
              {Array.from({ length: cols }, (_, c) => (
                <span
                  // biome-ignore lint/suspicious/noArrayIndexKey: columns are positional
                  key={c}
                  data-col-head=""
                  className="type-code flex items-center justify-center text-muted"
                >
                  {columnLetters(c)}
                </span>
              ))}
            </div>
            <div
              className={cx("grid flex-1 gap-[2px] bg-wall p-[2px]", rowSize)}
              style={{
                gridTemplateColumns: `repeat(${cols}, minmax(44px, 1fr))`,
              }}
            >
              {layout.uncovered.map((u) => (
                <span
                  key={`u-${u.rowIdx}-${u.colIdx}`}
                  aria-hidden="true"
                  className="bg-surface"
                  style={{
                    gridRow: `${u.rowIdx + 1}`,
                    gridColumn: `${u.colIdx + 1}`,
                  }}
                />
              ))}
              {layout.cells.map((c) => {
                const selected = c.id === selectedId;
                const text = compartmentLabel(c, selected);
                const common = {
                  "data-map-cell": "",
                  "data-cell-id": c.id,
                  "data-state": c.state,
                  "aria-label": text,
                  className: cx(CELL, cellTone(c, selected), cellClassName),
                  style: {
                    gridRow: `${c.rowIdx + 1} / span ${c.rowSpan}`,
                    gridColumn: `${c.colIdx + 1} / span ${c.colSpan}`,
                  },
                };
                const content = <CellContent c={c} selected={selected} />;
                if (c.href) {
                  return (
                    <Pressable
                      key={c.id}
                      href={c.href}
                      {...common}
                      tabIndex={c.id === stopId ? 0 : -1}
                      aria-current={selected ? "true" : undefined}
                    >
                      {content}
                    </Pressable>
                  );
                }
                if (onSelect) {
                  return (
                    <button
                      key={c.id}
                      type="button"
                      {...common}
                      tabIndex={c.id === stopId ? 0 : -1}
                      aria-pressed={selected}
                      onClick={() => onSelect(c.id)}
                    >
                      {content}
                    </button>
                  );
                }
                return (
                  <div key={c.id} role="img" {...common}>
                    {content}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
      {hiddenHint && (
        <p className="type-caption m-0 text-muted">{hiddenHint}</p>
      )}
    </div>
  );
}

// --- A bin grid ---------------------------------------------------------------------------

/** The id of a free area: it is named by its first cell. */
function freeId(span: Span): string {
  return `free-${span.rowIdx}-${span.colIdx}`;
}

/** The window of Arrange bins when rows are split: eight rows of 44 px, letters in view. */
const WINDOW_MAX = "max-h-[400px]";

/** The tone of a free area: the page's own colour with a dashed square inside it, or ink when chosen. */
function FreeFace({ chosen }: { chosen: boolean }) {
  return chosen ? null : (
    <span
      aria-hidden="true"
      className="block size-full border border-muted border-dashed"
    />
  );
}

/** The width of the column of row numbers at the left of a bin map (Tailwind's w-6). */
const ROW_NUMBERS_PX = 24;
/** The map's own border, one px a side: the scrolling box is this much wider than what it holds. */
const MAP_BORDER_PX = 2;

/**
 * The natural width of a bin map's box, in px: what it needs so that every
 * column track is drawn whole and it does not scroll sideways. A track is 46 px
 * (44 and a 2 px gap), plus 2 for the walls and 16 of room for the focus ring
 * inside, the 24 px column of row numbers, and the box's own 2 px border. The
 * map's inner minimum width is this less the row numbers and the border, so the
 * two never drift; a page that places a card beside the map asks how wide the
 * map is.
 */
export function binMapWidth(cols: number, axes: MapAxes): number {
  return (
    mapTracks(axes.cols, cols).length * 46 +
    2 +
    16 +
    ROW_NUMBERS_PX +
    MAP_BORDER_PX
  );
}

/** How tall a space is on a bin map: its tracks (44 px a split one, `rowPx` a whole unit). */
function cellHeightPx(
  tracks: ReturnType<typeof mapTracks>,
  rowPx: number,
  span: Span,
): number {
  const { start, count } = trackExtent(tracks, span.rowIdx, span.rowSpan);
  return tracks
    .slice(start, start + count)
    .reduce((h, t) => h + (t.split ? 44 : rowPx), 0);
}

/**
 * A Gridfinity bin grid as a map: cells of 21 mm, drawn in tracks. A whole unit
 * is one track, a unit a half edge cuts (or every unit, with "Half units") is
 * one track a cell, each at least 44 px, so every bin, half and quarter is a
 * 44 px target. Bins are drawn as compartments are, with a bin's name while it
 * is empty; a unit no bin covers is a dashed free area; letters and numbers
 * stay per unit, centred over a split one; "Front" sits under the map, row 1 at
 * the back. Arrow keys move over the cells the map draws (a split unit is two
 * stops, a whole one is one).
 */
function BinAxesMap({
  rows,
  cols,
  compartments,
  selectedId = null,
  onSelect,
  onFree,
  chosen = [],
  outline = null,
  axes,
  rowPx = 44,
  windowed = false,
  label = "Bins",
  className,
  cellClassName,
}: CompartmentMapProps & { axes: MapAxes }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const rowTracks = useMemo(
    () => mapTracks(axes.rows, rows),
    [axes.rows, rows],
  );
  const colTracks = useMemo(
    () => mapTracks(axes.cols, cols),
    [axes.cols, cols],
  );
  const spans = useMemo(
    () =>
      compartments.map<Span>((c) => ({
        rowIdx: c.rowIdx,
        colIdx: c.colIdx,
        rowSpan: c.rowSpan ?? 1,
        colSpan: c.colSpan ?? 1,
      })),
    [compartments],
  );
  const free = useMemo(
    () => drawnFreeAreas(rows, cols, axes, spans),
    [rows, cols, axes, spans],
  );
  const at = (span: Span) => ({
    r: trackExtent(rowTracks, span.rowIdx, span.rowSpan),
    c: trackExtent(colTracks, span.colIdx, span.colSpan),
  });
  const place = (span: Span) => {
    const { r, c } = at(span);
    return {
      gridRow: `${r.start + 1} / span ${r.count}`,
      gridColumn: `${c.start + 1} / span ${c.count}`,
    };
  };
  const isChosen = (span: Span) => chosen.some((x) => spansOverlap(x, span));

  // What the arrow keys visit, in the tracks the map draws.
  const nav = useMemo(() => {
    const inTracks = (id: string, span: Span) => {
      const r = trackExtent(rowTracks, span.rowIdx, span.rowSpan);
      const c = trackExtent(colTracks, span.colIdx, span.colSpan);
      return {
        id,
        rowIdx: r.start,
        colIdx: c.start,
        rowSpan: r.count,
        colSpan: c.count,
      };
    };
    const bins = compartments.flatMap((c, index) =>
      c.href !== undefined || onSelect !== undefined
        ? [inTracks(c.id, spans[index] as Span)]
        : [],
    );
    const freeStops = onFree ? free.map((a) => inTracks(freeId(a), a)) : [];
    return [...bins, ...freeStops];
  }, [compartments, spans, free, onFree, onSelect, rowTracks, colTracks]);

  const [focusId, setFocusId] = useState<string | null>(null);
  const [hiddenHint, setHiddenHint] = useState("");
  const stopId =
    (focusId && nav.some((c) => c.id === focusId) ? focusId : null) ??
    (selectedId && nav.some((c) => c.id === selectedId) ? selectedId : null) ??
    nav[0]?.id ??
    null;
  const isWindowed = windowed && axes.rows.some(Boolean);

  // Open on the chosen cell, or the first free one, inside the map only.
  // Runs on open, when the selected bin changes and when the window starts or stops; never while a choice is made under the thumb.
  useEffect(() => {
    const box = scrollRef.current;
    if (!box) return;
    const target =
      box.querySelector<HTMLElement>("[data-chosen]") ??
      box.querySelector<HTMLElement>(`[data-cell-id="${selectedId}"]`) ??
      (isWindowed ? box.querySelector<HTMLElement>("[data-free]") : null);
    if (!target) return;
    const boxRect = box.getBoundingClientRect();
    const rect = target.getBoundingClientRect();
    if (box.scrollWidth > box.clientWidth) {
      const left = rect.left - boxRect.left + box.scrollLeft;
      box.scrollLeft = Math.max(0, left - (box.clientWidth - rect.width) / 2);
    }
    if (isWindowed && box.scrollHeight > box.clientHeight) {
      const top = rect.top - boxRect.top + box.scrollTop;
      box.scrollTop = Math.max(0, top - (box.clientHeight - rect.height) / 2);
    }
  }, [selectedId, isWindowed]);

  // Name the columns the map hides, now and after every scroll or resize.
  useEffect(() => {
    const box = scrollRef.current;
    if (!box) return;
    const measure = () => {
      if (box.scrollWidth <= box.clientWidth + 1) {
        setHiddenHint("");
        return;
      }
      const sticky = box.querySelector<HTMLElement>("[data-row-numbers]");
      const boxRect = box.getBoundingClientRect();
      const view = {
        left: boxRect.left + (sticky?.getBoundingClientRect().width ?? 0),
        right: boxRect.right,
      };
      const heads = Array.from(
        box.querySelectorAll<HTMLElement>("[data-col-head]"),
      ).map((head) => head.getBoundingClientRect());
      setHiddenHint(hiddenColumnsHint(heads, view));
    };
    measure();
    box.addEventListener("scroll", measure, { passive: true });
    if (typeof ResizeObserver === "undefined") {
      return () => box.removeEventListener("scroll", measure);
    }
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => {
      box.removeEventListener("scroll", measure);
      observer.disconnect();
    };
  }, []);

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (!isNavKey(event.key)) return;
    const el = (event.target as HTMLElement).closest<HTMLElement>(
      "[data-cell-id]",
    );
    if (!el?.dataset.cellId) return;
    const next = nextCompartment(
      nav,
      rowTracks.length,
      colTracks.length,
      el.dataset.cellId,
      event.key,
    );
    if (!next) return;
    event.preventDefault();
    setFocusId(next.id);
    Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>("[data-cell-id]"),
    )
      .find((node) => node.dataset.cellId === next.id)
      ?.focus();
  }

  const rowTemplate = rowTracks
    .map((t) => (t.split ? "44px" : `${rowPx}px`))
    .join(" ");
  const colTemplate = `repeat(${colTracks.length}, minmax(44px, 1fr))`;
  const unitCount = (tracks: typeof rowTracks, unit: number) =>
    tracks.filter((t) => t.unit === unit).length;
  const firstTrack = (tracks: typeof rowTracks, unit: number) =>
    tracks.findIndex((t) => t.unit === unit);

  return (
    <div className={cx("flex w-full min-w-0 flex-col gap-2", className)}>
      {/* biome-ignore lint/a11y/useSemanticElements: a group of cells; the arrow-key handler lives on it */}
      <div
        role="group"
        aria-label={label}
        onKeyDown={onKeyDown}
        onFocus={(event) => {
          const id = (event.target as HTMLElement).dataset?.cellId;
          if (id) setFocusId(id);
        }}
        className="max-w-full min-w-0"
      >
        <div
          ref={scrollRef}
          data-bin-map=""
          data-windowed={isWindowed ? "" : undefined}
          className={cx(
            "relative flex w-full scroll-pr-2 scroll-pl-8 overflow-x-auto overscroll-x-contain rounded-md border border-wall bg-bg",
            isWindowed &&
              cx(WINDOW_MAX, "overflow-y-auto overscroll-y-contain"),
          )}
        >
          <div
            data-row-numbers=""
            className="sticky left-0 z-[3] flex w-6 flex-none flex-col border-wall border-r bg-bg"
          >
            {/* flex-none: in a windowed map the column is as tall as the window, and a header that may shrink goes to nothing and lifts every row number 24 px off its row. */}
            <div
              className="sticky top-0 z-[2] h-6 flex-none bg-bg"
              aria-hidden="true"
            />
            <div
              className="grid gap-[2px] p-[2px]"
              style={{ gridTemplateRows: rowTemplate }}
              aria-hidden="true"
            >
              {axes.rows.map((_, unit) => (
                <span
                  // biome-ignore lint/suspicious/noArrayIndexKey: rows are positional
                  key={unit}
                  className="type-code flex items-center justify-center text-muted"
                  style={{
                    gridRow: `${firstTrack(rowTracks, unit) + 1} / span ${unitCount(rowTracks, unit)}`,
                  }}
                >
                  {unit + 1}
                </span>
              ))}
            </div>
          </div>
          <div
            className="flex flex-1 flex-col pr-2 pb-2 pl-2"
            style={{
              minWidth: `${binMapWidth(cols, axes) - ROW_NUMBERS_PX - MAP_BORDER_PX}px`,
            }}
          >
            <div
              aria-hidden="true"
              className="sticky top-0 z-[2] grid h-6 flex-none gap-[2px] bg-bg px-[2px]"
              style={{ gridTemplateColumns: colTemplate }}
            >
              {axes.cols.map((_, unit) => (
                <span
                  // biome-ignore lint/suspicious/noArrayIndexKey: columns are positional
                  key={unit}
                  data-col-head=""
                  className="type-code flex items-center justify-center text-muted"
                  style={{
                    gridColumn: `${firstTrack(colTracks, unit) + 1} / span ${unitCount(colTracks, unit)}`,
                  }}
                >
                  {columnLetters(unit)}
                </span>
              ))}
            </div>
            <div
              className="grid flex-1 gap-[2px] bg-wall p-[2px]"
              style={{
                gridTemplateColumns: colTemplate,
                gridTemplateRows: rowTemplate,
              }}
            >
              {compartments.map((c, index) => {
                const span = spans[index] as Span;
                const selected = c.id === selectedId;
                const isInk = !selected && isChosen(span);
                const text = `${compartmentLabel(c, selected)}${isInk ? ", chosen" : ""}`;
                const common = {
                  "data-map-cell": "",
                  "data-cell-id": c.id,
                  "data-state": c.state,
                  "data-chosen": isInk ? "" : undefined,
                  "aria-label": text,
                  className: cx(
                    CELL,
                    isInk
                      ? "border-2 border-on-inverse bg-inverse p-0.5 text-on-inverse"
                      : cellTone(c, selected),
                    cellClassName,
                  ),
                  style: place(span),
                };
                const content = (
                  <CellContent
                    c={c}
                    selected={selected || isInk}
                    short={cellHeightPx(rowTracks, rowPx, span) < 60}
                  />
                );
                if (c.href) {
                  return (
                    <Pressable
                      key={c.id}
                      href={c.href}
                      {...common}
                      tabIndex={c.id === stopId ? 0 : -1}
                      aria-current={selected ? "true" : undefined}
                    >
                      {content}
                    </Pressable>
                  );
                }
                if (onSelect) {
                  return (
                    <button
                      key={c.id}
                      type="button"
                      {...common}
                      tabIndex={c.id === stopId ? 0 : -1}
                      aria-pressed={selected || isInk}
                      onClick={() => onSelect(c.id)}
                    >
                      {content}
                    </button>
                  );
                }
                return (
                  <div key={c.id} role="img" {...common}>
                    {content}
                  </div>
                );
              })}
              {free.map((area) => {
                const id = freeId(area);
                const isInk = isChosen(area);
                const common = {
                  "data-map-cell": "",
                  "data-free": "",
                  "data-cell-id": id,
                  "data-chosen": isInk ? "" : undefined,
                  "aria-label": `${freeCellName(area)}${isInk ? ", chosen" : ""}`,
                  className: cx(
                    CELL,
                    isInk
                      ? "border-2 border-on-inverse bg-inverse p-0.5"
                      : "border-0 bg-bg p-1",
                    cellClassName,
                  ),
                  style: place(area),
                };
                if (onFree) {
                  return (
                    <button
                      key={id}
                      type="button"
                      {...common}
                      tabIndex={id === stopId ? 0 : -1}
                      aria-pressed={isInk}
                      onClick={() => onFree(area)}
                    >
                      <FreeFace chosen={isInk} />
                    </button>
                  );
                }
                return (
                  <div key={id} role="img" {...common}>
                    <FreeFace chosen={isInk} />
                  </div>
                );
              })}
              {outline && (
                <span
                  aria-hidden="true"
                  data-outline=""
                  className="pointer-events-none z-[1] flex items-center justify-center border-[3px] border-ink border-dashed"
                  style={place(outline.span)}
                >
                  <span className="type-code bg-bg px-1 font-bold text-ink">
                    {outline.text}
                  </span>
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
      <p className="type-caps-label m-0 text-center text-muted">Front</p>
      {hiddenHint && (
        <p className="type-caption m-0 text-muted">{hiddenHint}</p>
      )}
    </div>
  );
}

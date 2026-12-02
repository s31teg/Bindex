"use client";

import {
  fitClasses,
  type MapCompartment,
  SIZE_STEP_CLASSES,
} from "@/components/compartment-map";
import { PartPicture, partPictureFor } from "@/components/part-picture";
import { StockGlyph } from "@/components/ui";
import { cx } from "@/components/ui/cx";
import {
  cutVariants,
  type SizeRole,
  sizeCut,
  sizeLevels,
} from "@/lib/size-lines";

/**
 * What a cell of the grid page says in words: the size and the name of what it
 * holds, or its picture, the quantity, and the glyph of low and out. It is the
 * box page's cell (compartment-map.tsx) without the run mark and with one tone
 * more, "chosen": a copy, because the box map stays exactly as it is until the
 * Gridfinity work changes that file (the two are to be one component then).
 */

/** The picture's slot, as on the box page. */
const STRIP_SLOT = { width: 44, height: 24 } as const;
/** The picture shows from this much room inside the cell (as on the box page). */
const PICTURE_MIN_PX = 36;

const SIZE_ROLE_CLASS: Record<SizeRole, string> = {
  code: "type-code font-bold",
  stack: "type-code-stack",
  small: "type-code-small",
};

function SizeLineSet({
  lines,
  face,
  beside,
}: {
  lines: readonly string[];
  face: SizeRole;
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

function QuantityLine({ c, chosen }: { c: MapCompartment; chosen: boolean }) {
  const onFill = chosen || c.state === "low";
  if (c.state === "out") {
    return (
      <span className="flex items-center justify-center gap-0.5">
        <StockGlyph
          state="out"
          size={20}
          className="-my-0.5"
          tone={chosen ? "current" : "state"}
        />
        <span className="type-code font-bold">0</span>
      </span>
    );
  }
  if (c.quantity === undefined) {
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

/** The inside of one cell of the grid page. `name` is shown for an empty cell. */
export function EditCellFace({
  c,
  name,
  chosen,
}: {
  c: MapCompartment;
  name: string;
  chosen: boolean;
}) {
  const tall = (c.rowSpan ?? 1) > 1;
  const onFill = chosen || c.state === "low";
  if (c.state === "empty" || !c.words) {
    // Empty: its name, muted (ink on a chosen cell), so the cells can be told apart.
    return (
      <span
        className={cx(
          "type-code block truncate font-bold",
          !onFill && "text-muted",
        )}
      >
        {name}
      </span>
    );
  }
  const more = Math.max(0, (c.itemCount ?? 1) - 1);
  const plus = more > 0 ? `+${more}` : "";
  const { size, name: partName } = c.words;
  if (!size) {
    const [head = "", ...rest] = partName.trim().split(/\s+/u);
    return (
      <>
        <span className="flex min-w-0 justify-center">
          <span className="type-caption-condensed min-w-0 truncate font-semibold">
            {head}
          </span>
          {more > 0 && (
            <span className="type-code flex-none pl-0.5 font-bold">{plus}</span>
          )}
        </span>
        {rest.length > 0 && (
          <span className="type-caption-condensed block truncate font-semibold">
            {rest.join(" ")}
          </span>
        )}
        <QuantityLine c={c} chosen={chosen} />
      </>
    );
  }
  const fit = fitClasses(size.length + plus.length);
  const picture =
    more === 0
      ? partPictureFor(
          {
            name: partName,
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
            name={partName}
            spec={size}
            material={c.words.material}
            kind={c.words.kind}
            pictureChoice={c.words.pictureChoice ?? null}
            slot={STRIP_SLOT}
            className="justify-center"
            imageClassName={
              c.state === "low" || c.state === "out"
                ? "h-4 w-auto lg:h-5"
                : "h-4 w-auto @min-[48px]:h-5 lg:@min-[48px]:h-6"
            }
          />
        </span>
        <QuantityLine c={c} chosen={chosen} />
      </>
    );
  }
  return (
    <>
      <span className="flex min-w-0 items-start justify-center">
        <SizeLines size={size} beside={plus} />
      </span>
      <span
        className={cx(
          "type-caption-condensed hidden truncate",
          tall ? fitClasses(0)?.name : fit?.name,
          !onFill && "text-muted",
        )}
      >
        {more > 0 ? `${c.itemCount} items` : partName}
      </span>
      <QuantityLine c={c} chosen={chosen} />
    </>
  );
}

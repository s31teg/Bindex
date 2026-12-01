import { Checkbox, VisuallyHidden } from "@/components/ui";
import { type BarcodeTick, barcodeKey, barcodeTicks } from "@/lib/barcode";
import { type DecodedCode, describeCode } from "./snapshot";

/** What sits under the list when it offers ticks (design-spec amendment 45, M3). */
export const TICKS_NOTE =
  "Ticked barcodes are remembered for the new item, so a scan of its packet finds it. A shop's own code, such as a Code 128, is offered unticked because it often changes with each delivery: tick it to remember it. Bindex never looks a barcode up anywhere.";

export type CodesListProps = {
  codes: readonly DecodedCode[];
  /**
   * The barcodes carried to the draft from Put away. With `onChoose`, the list
   * offers a tick ("Remember for this item") for each carried barcode and for
   * each code that can be a barcode: a retail number is ticked and any other
   * code is not, unless `choices` (the owner's own ticks, by key) says
   * otherwise. The rows are `barcodeTicks`, the function the save remembers
   * from, so what is ticked here is what is remembered.
   */
  carried?: readonly string[];
  choices?: Readonly<Record<string, boolean>>;
  onChoose?: (tick: BarcodeTick, ticked: boolean) => void;
};

function Remember({
  tick,
  onChoose,
}: {
  tick: BarcodeTick;
  onChoose: (tick: BarcodeTick, ticked: boolean) => void;
}) {
  return (
    <Checkbox
      checked={tick.ticked}
      onChange={(event) => onChoose(tick, event.target.checked)}
    >
      <span>
        Remember for this item
        <VisuallyHidden> ({tick.text})</VisuallyHidden>
      </span>
    </Checkbox>
  );
}

/**
 * Barcodes and QR codes the server decoded from the photos, in words, so the
 * owner sees what was found even when nothing else could be read. A QR web
 * address or a Bindex label gets no tick: it is not a barcode.
 */
export function CodesList({
  codes,
  carried = [],
  choices = {},
  onChoose,
}: CodesListProps) {
  const ticks = onChoose ? barcodeTicks(carried, codes, choices) : [];
  const carriedTicks = ticks.filter((tick) => tick.carried);
  if (codes.length === 0 && carriedTicks.length === 0) return null;
  const tickOf = (code: DecodedCode) => {
    const checked = barcodeKey(code.text);
    if (!checked.ok) return undefined;
    return ticks.find((tick) => !tick.carried && tick.key === checked.key);
  };
  return (
    <div className="flex flex-col gap-2">
      {carriedTicks.length > 0 && onChoose && (
        <ul
          aria-label="Barcodes carried from Put away"
          className="type-small m-0 flex list-none flex-col gap-1 p-0 text-ink"
        >
          {carriedTicks.map((tick) => (
            <li key={tick.key} className="flex flex-col">
              <span>
                Barcode{" "}
                <code className="type-code break-all text-muted">
                  {tick.text}
                </code>{" "}
                from Put away
              </span>
              <Remember tick={tick} onChoose={onChoose} />
            </li>
          ))}
        </ul>
      )}
      {codes.length > 0 && (
        <ul
          aria-label="Codes found in the photos"
          className="type-small m-0 flex list-none flex-col gap-1 p-0 text-ink"
        >
          {codes.map((code) => {
            const tick = tickOf(code);
            return (
              <li key={`${code.format}:${code.text}`} className="flex flex-col">
                <span>
                  Found a {describeCode(code)}:{" "}
                  <code className="type-code break-all text-muted">
                    {code.text}
                  </code>
                </span>
                {tick && onChoose && (
                  <Remember tick={tick} onChoose={onChoose} />
                )}
              </li>
            );
          })}
        </ul>
      )}
      {ticks.length > 0 && (
        <p className="type-caption m-0 text-muted">{TICKS_NOTE}</p>
      )}
    </div>
  );
}

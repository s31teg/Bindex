"use client";

import { BottomSheet } from "@/components/ui";
import type { PhotoOption } from "./photo-choice";
import type { CodeName } from "./types";

export type PhotoChoiceState = {
  options: PhotoOption[];
  /** Further codes in the photo that are not listed. */
  more: number;
  /** What the lookup called each code, by the text; empty until it answers. */
  names: Record<string, CodeName>;
  /** The lookup has answered (or failed): a code without a name is unknown, not still loading. */
  named: boolean;
};

export type PhotoChoiceSheetProps = {
  choice: PhotoChoiceState | null;
  onChoose: (option: PhotoOption) => void;
  onClose: () => void;
};

function nameText(option: PhotoOption, choice: PhotoChoiceState): string {
  const name = choice.names[option.value]?.name;
  if (name) return name;
  return choice.named ? "Not in this inventory" : "Looking it up";
}

/**
 * A photo that holds several labels: Bindex does not guess which one the
 * person meant. Each is a button with its short code and, when the lookup
 * knows it, the part or place it belongs to.
 */
export function PhotoChoiceSheet({
  choice,
  onChoose,
  onClose,
}: PhotoChoiceSheetProps) {
  const count = choice ? choice.options.length + choice.more : 0;
  return (
    <BottomSheet open={choice !== null} onClose={onClose} title="Which label?">
      {choice && (
        <>
          <p className="type-body m-0 text-muted">
            The photo shows {count} different{" "}
            {choice.options.every((option) => option.label)
              ? "labels"
              : "codes"}
            . Choose the one you want.
          </p>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {choice.options.map((option) => (
              <li key={option.key}>
                <button
                  type="button"
                  onClick={() => onChoose(option)}
                  className="flex min-h-14 w-full cursor-pointer items-center justify-between gap-3 rounded-md border border-wall bg-surface px-3 py-2 text-left text-ink"
                >
                  <span className="type-body min-w-0">
                    {nameText(option, choice)}
                  </span>
                  <span className="type-code flex-none">
                    {option.label ?? option.value.slice(0, 18)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {choice.more > 0 && (
            <p className="type-small m-0 text-muted">
              {choice.more} more {choice.more === 1 ? "code is" : "codes are"}{" "}
              in the photo. Take a closer photo of the one you want.
            </p>
          )}
        </>
      )}
    </BottomSheet>
  );
}

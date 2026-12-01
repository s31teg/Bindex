import type { LocationKind } from "@/lib/domain";
import type { PlaceOption } from "@/lib/place-options";

/**
 * The options a place may be put in, as far as kind goes (design-spec
 * amendment 44): nothing goes inside a bag, and a storage box does not go
 * inside another storage box. `moving` is the kind of the place being added or
 * moved; left out, only bags are dropped. The service refuses the same two
 * cases (`assertCanContain`); this keeps them out of the pickers.
 */
export function holdingOptions<T extends Pick<PlaceOption, "kind">>(
  options: readonly T[],
  moving?: LocationKind,
): T[] {
  return options.filter(
    (option) =>
      option.kind !== "bag" &&
      !(moving === "storage_box" && option.kind === "storage_box"),
  );
}

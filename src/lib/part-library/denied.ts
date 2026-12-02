/**
 * Names of shops and makers that a part of the library never carries.
 * Matched as whole words after `foldText`, in every text field and in the change summary (check 5).
 *
 * `wish` is left out on purpose: as a whole word it is ordinary English ("I
 * wish the standard...") and the shop is not a parts supplier.
 */
export const DENIED_NAMES: readonly string[] = [
  "amazon",
  "ebay",
  "aliexpress",
  "alibaba",
  "temu",
  "bambu",
  "bambu lab",
  "prusa",
  "misumi",
  "screwfix",
  "toolstation",
  "rs components",
  "farnell",
  "mouser",
  "digi-key",
  "accu",
  "wurth",
  "würth",
  "wago",
  "ruthex",
  "cnc kitchen",
];

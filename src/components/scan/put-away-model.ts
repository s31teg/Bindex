import type { Note } from "@/components/printing/note";
import type { FoundBy, PutAwayView, PutLabel, PutPlace } from "./types";

/**
 * The rules of the Put away sheet (M31, design-spec amendment 45), with no
 * browser in them: the label line of 8.3, the stepper's start and words, the
 * words of the Add button, what is locked after an answer that is not known,
 * and what the ending row is after Add. The sheet draws what these say.
 */

export const MIN_AMOUNT = 1;
export const MAX_AMOUNT = 100_000;
/** The most copies one press of Print sends (the label queue's own limit). */
export const MAX_LABELS = 100;
export const AMOUNT_ERROR = "Enter an amount from 1 to 100,000.";

export const nameOf = (item: { name: string; spec: string | null }): string =>
  item.spec ? `${item.name} ${item.spec}` : item.name;

const plural = (count: number, noun: string) =>
  count === 1 ? `1 ${noun}` : `${count} ${noun}s`;

// --- The amount ----------------------------------------------------------------------

/** Whether a number can be added: a whole number from 1 to 100,000. */
export function validAmount(amount: number): boolean {
  return (
    Number.isInteger(amount) && amount >= MIN_AMOUNT && amount <= MAX_AMOUNT
  );
}

/** The sentence under the stepper, or null while the amount is fine. `over`: a number above the maximum is typed. */
export function amountError(amount: number, over: boolean): string | null {
  return over || !validAmount(amount) ? AMOUNT_ERROR : null;
}

export type StepperWords = {
  /** How much one press of minus or plus changes the amount. */
  step: number;
  labels: { down: string; up: string };
  /** The line under the stepper: "A pack is 20.", or null. */
  help: string | null;
};

/**
 * The stepper's step and words, from where its start came from: a pack, a bag
 * or neither. Going into a place of kind bag (a storage box's bag), the item's
 * bags are called packets, so the two meanings of "bag" never meet.
 */
export function stepperFor(
  start: PutAwayView["start"],
  targetKind: string | null,
): StepperWords {
  if (start.from === "pack") {
    return {
      step: start.step,
      labels: { down: "One pack fewer", up: "One pack more" },
      help: `A pack is ${start.step}.`,
    };
  }
  if (start.from === "bag") {
    const noun = targetKind === "bag" ? "packet" : "bag";
    return {
      step: start.step,
      labels: { down: `One ${noun} fewer`, up: `One ${noun} more` },
      help: `A ${noun} holds ${start.step}.`,
    };
  }
  return {
    step: 1,
    labels: { down: "One fewer", up: "One more" },
    help: null,
  };
}

// --- The label line (8.2, 8.3) ----------------------------------------------------------

export type LabelLine = {
  /** What the line says first; null when the label block's own notice stands in its place. */
  sentence: string | null;
  /** The existing label block notice, when nothing can print. */
  notice: "no-address" | "unmakeable" | null;
  /** How many labels the rule asks for at this amount, before any printed from the sheet. */
  needed: number;
  /** How many are still wanted after `printedHere`. */
  wanted: number;
  /** "At most 100 at a time.": the bags in the amount are more than one press can print. */
  capped: boolean;
  /** The line's own print button; null when there is none (a notice, a waiting label). */
  button: {
    words: string;
    variant: "secondary" | "ghost";
    /** What a press sends. */
    copies: number;
  } | null;
  /** "Open waiting labels": the only action of a first label that is already waiting. */
  waitingLink: { href: string; label: string } | null;
};

export type LabelLineInput = {
  label: PutLabel;
  /** The amount on the stepper (an invalid one reads as one bag, so the line has words). */
  amount: number;
  /** The kind of the place the amount goes in; "bag" turns bags into packets. */
  targetKind: string | null;
  /** Labels printed from this sheet whose answer was recorded (8.2): sent, or failed and waiting in Labels. */
  printedHere: number;
  /**
   * Of `printedHere`, the copies that failed and wait in Labels. A label that waits is sent from there, never
   * again from here (8.2), so the line offers no second press for it.
   */
  queuedHere?: number;
};

const labelCount = (count: number) => plural(count, "label");

/** The sentence of a bagged part (8.3); `noun` is "bag" or "packet". */
function baggedSentence(
  size: number,
  amount: number,
  noun: "bag" | "packet",
): string {
  const whole = Math.floor(amount / size);
  const rest = amount % size;
  const held =
    noun === "bag"
      ? `Kept in bags of ${size}`
      : `Kept in packets of ${size} with a label each`;
  if (rest === 0) {
    return noun === "bag"
      ? `${held}, so each new bag needs a label.`
      : `${held}, so each new packet needs one.`;
  }
  if (whole === 0) {
    return `${held}: this is 1 ${noun} of ${rest}. Its label says ${size}.`;
  }
  return `${held}: this makes ${plural(whole, `full ${noun}`)} and 1 of ${rest}. Each label says ${size}.`;
}

export function labelLine(input: LabelLineInput): LabelLine {
  const { label, targetKind, printedHere } = input;
  const base = {
    needed: 0,
    wanted: 0,
    capped: false,
    button: null,
    waitingLink: null,
  };
  if (label.print.kind === "no-address") {
    return { ...base, sentence: null, notice: "no-address" };
  }
  if (label.print.kind === "unmakeable") {
    return { ...base, sentence: null, notice: "unmakeable" };
  }

  // A bagged part: every new bag needs a label.
  if (label.bagSize !== null) {
    const size = label.bagSize;
    const amount = validAmount(input.amount) ? input.amount : size;
    const bags = Math.max(1, Math.ceil(amount / size));
    const needed = Math.min(bags, MAX_LABELS);
    const wanted = Math.max(0, needed - printedHere);
    const noun = targetKind === "bag" ? "packet" : "bag";
    const waiting =
      label.waiting === 0
        ? ""
        : label.waiting === 1
          ? " One is waiting in Labels."
          : ` ${label.waiting} are waiting in Labels.`;
    const queued = (input.queuedHere ?? 0) > 0;
    const button =
      printedHere === 0
        ? {
            words: `Print ${labelCount(needed)}`,
            variant: "secondary" as const,
            copies: needed,
          }
        : wanted > 0
          ? {
              words: `Print ${wanted} more ${wanted === 1 ? "label" : "labels"}`,
              variant: "secondary" as const,
              copies: wanted,
            }
          : queued
            ? null
            : {
                words: "Print again",
                variant: "ghost" as const,
                copies: needed,
              };
    return {
      ...base,
      sentence: `${baggedSentence(size, amount, noun)}${waiting}`,
      notice: null,
      needed,
      wanted,
      capped: bags > MAX_LABELS,
      button,
      // Labels that failed wait in Labels, and Labels sends them: "Print again" here would make them twice.
      // (The result of the failed press carries the link to Labels itself.)
    };
  }

  // Any other item: a label only when none was ever sent or printed from the browser.
  if (label.lastSent) {
    const how =
      label.lastSent.how === "browser"
        ? `Label printed from the browser ${label.lastSent.on}.`
        : `Label sent ${label.lastSent.on}.`;
    return {
      ...base,
      sentence: `${how} Print another only if it is missing.`,
      notice: null,
      button: { words: "Print again", variant: "ghost", copies: 1 },
    };
  }
  if (label.waiting > 0 || (input.queuedHere ?? 0) > 0) {
    // Labels sends it, once: the sheet makes no second job for it (one that failed here waits there too, and the
    // result of that press already carries the link to Labels).
    return {
      ...base,
      sentence: "Its label is waiting in Labels and has not been sent.",
      notice: null,
      waitingLink:
        (input.queuedHere ?? 0) > 0
          ? null
          : { href: "/labels", label: "Open waiting labels" },
    };
  }
  const wanted = Math.max(0, 1 - printedHere);
  return {
    ...base,
    sentence: "Bindex has no record of a label for it.",
    notice: null,
    needed: 1,
    wanted,
    button:
      printedHere === 0
        ? { words: "Print label", variant: "secondary", copies: 1 }
        : { words: "Print again", variant: "ghost", copies: 1 },
  };
}

/** Whether a press of Print can send anything from here: a printer, or the browser's print page. */
export function canPrint(label: PutLabel): boolean {
  return label.print.kind === "printer" || label.print.kind === "browser";
}

/**
 * How many of `copies` a print note says were recorded as jobs (8.2): a label
 * that was sent, or one that failed and so waits in Labels. A refusal for the
 * roll, a failed call and a note that sends nothing record none.
 */
export function recordedCopies(note: Note | null, copies: number): number {
  if (note === null) return 0;
  if (note.tone === "ok" && note.sent !== undefined) return copies;
  if (note.tone === "fail" && note.link?.href === "/labels") return copies;
  return 0;
}

/** Of the copies a note records, those that failed and wait in Labels (they are sent from there, not again from the sheet). */
export function queuedCopies(note: Note | null, copies: number): number {
  return note?.tone === "fail" && note.link?.href === "/labels" ? copies : 0;
}

// --- Add (11.4) ---------------------------------------------------------------------------

export type AddButton = {
  text: string;
  /** Drawn and read as unavailable (aria-disabled, never the disabled attribute). */
  unavailable: boolean;
  /** The press is ignored. A press with no place still says why. */
  inert: boolean;
};

export function addButton(input: {
  amount: number;
  over: boolean;
  target: Pick<PutPlace, "short"> | null;
  adding: boolean;
}): AddButton {
  if (input.adding) {
    return { text: "Adding…", unavailable: true, inert: true };
  }
  if (amountError(input.amount, input.over) !== null) {
    return { text: "Add", unavailable: true, inert: true };
  }
  if (!input.target) {
    return {
      text: `Add ${input.amount}`,
      unavailable: true,
      inert: false,
    };
  }
  return {
    text: `Add ${input.amount} to ${input.target.short}`,
    unavailable: false,
    inert: false,
  };
}

export const NO_PLACE_STATUS = "Choose where it goes first.";
export const LOCKED_LINE =
  "Kept as it was until Bindex answers, so it is not added twice.";

/**
 * The amount and the place are locked while an Add has no known answer: the
 * key is made from the item, the place and the amount, so a changed amount or
 * place would make a new key and could add the delivery twice.
 */
export function controlsLocked(state: {
  unknown: boolean;
  adding: boolean;
}): boolean {
  return state.unknown || state.adding;
}

/** The key's subject: one press of Add for this item, place and amount. */
export const putKeyOf = (
  itemId: string,
  locationId: string,
  amount: number,
): string => `${itemId}.${locationId}.${amount}`;

const TRY_AGAIN = "Press Add again: within two minutes it is not added twice.";

/** What the status line says when an Add has no answer, or the answer says the server failed. */
export function addFailureText(
  kind: "unknown" | "silent" | "thrown",
  message?: string,
): string {
  if (kind === "silent") {
    return `No answer from Bindex. It may or may not have been added. ${TRY_AGAIN}`;
  }
  if (kind === "thrown") {
    return `Could not reach Bindex. It may or may not have been added. ${TRY_AGAIN}`;
  }
  return `${message ?? "Bindex failed."} It may or may not have been added. ${TRY_AGAIN}`;
}

export const addedStatus = (added: number, place: string, there: number) =>
  `Added ${added} to ${place}. ${there} there now.`;

export const addedToast = (
  item: { name: string; spec: string | null },
  added: number,
  place: string,
  there: number,
) => `Added ${added} ${nameOf(item)} to ${place}. ${there} there now.`;

export const tookBackToast = (
  item: { name: string; spec: string | null },
  amount: number,
  left: number,
) => `Took back ${amount} ${nameOf(item)}. ${left} left.`;

export const scannedNotice = (text: string) =>
  `Scanned ${text}. Add or close this one first.`;

export const rememberedStatus = (text: string, added: boolean) =>
  added
    ? `Remembered ${text} for this item.`
    : `Bindex already pairs ${text} with this item.`;

export const unpairedStatus = (text: string) =>
  `Bindex no longer pairs ${text} with this item.`;

// --- After Add ------------------------------------------------------------------------------

export type EndingRow = {
  /** "close": the sheet closes with its toast. "stay": it stays with Done and, when labels are wanted, Print. */
  after: "close" | "stay";
  /** The ending row's Print after Add, or null. */
  print: { words: string; copies: number } | null;
};

/**
 * What follows an Add (11.4): the sheet closes with a toast, unless the label
 * line still wants labels that were not printed from the sheet and something
 * can print them. Then it stays with Done and Print for the labels still
 * wanted ("Print 1 more label" after an earlier print).
 */
export function endingRow(
  line: LabelLine,
  label: PutLabel,
  printedHere: number,
): EndingRow {
  if (line.wanted > 0 && canPrint(label)) {
    const more = printedHere > 0 ? " more" : "";
    return {
      after: "stay",
      print: {
        words: `Print ${line.wanted}${more} ${line.wanted === 1 ? "label" : "labels"}`,
        copies: line.wanted,
      },
    };
  }
  return { after: "close", print: null };
}

// --- The place block and the quantity line (11.3) ------------------------------------------------

/** The quantity line: "132 in B2 now", and for a place it does not live in yet, "0 in C4 now · a new place for it". */
export function quantityLine(place: PutPlace): string {
  const now = `${place.quantity} in ${place.name} now`;
  return place.first ? `${now} · a new place for it` : now;
}

/** The places it lives in that cannot take stock, as one muted line, or null. */
export function closedLine(closed: readonly string[]): string | null {
  return closed.length === 0
    ? null
    : `Also in ${closed.map((place) => `${place} (archived)`).join(", ")}.`;
}

/**
 * The place block read as one sentence: the visual lines are aria-hidden beside it. `lead` is the words before the
 * place: "Goes in" for Put away, "Comes from" for Take out.
 */
export function placeSentence(place: PutPlace, lead = "Goes in"): string {
  const parts = place.path.split(" / ").filter(Boolean);
  const goes = place.parent
    ? `${lead} ${place.parent}, ${place.name}.`
    : `${lead} ${place.name}.`;
  return parts.length >= 3 ? `${goes} ${place.path}.` : goes;
}

/** The path line shows only when the path has three steps or more. */
export const showsPath = (place: PutPlace): boolean =>
  place.path.split(" / ").filter(Boolean).length >= 3;

/** The words of the link to where it goes: the map for a compartment, the page for any other place. */
export function placeLink(place: PutPlace): { text: string; name: string } {
  return place.link === "map"
    ? { text: "Show on the map", name: `Show on the map: ${place.short}` }
    : { text: `Open ${place.name}`, name: `Open ${place.name}` };
}

/** "Found by its barcode 5012345678900": the words before the code, the code in its own role, the words after. */
export function foundByParts(
  foundBy: FoundBy | null,
): { before: string; code: string | null } | null {
  if (!foundBy) return null;
  switch (foundBy.by) {
    case "label":
      return { before: "Found by its Bindex label", code: foundBy.text };
    case "barcode":
      return { before: "Found by its barcode", code: foundBy.text };
    case "store-code":
      return { before: "Found by its store code", code: foundBy.text };
    case "name":
      return {
        before: "Found by name. Check it is the right item.",
        code: null,
      };
  }
}

/** The chips of "Where it goes": a chip per place, the quantity as its detail, then "Another place…". */
export const OTHER_PLACE = "__other";

export function placeChips(
  places: readonly PutPlace[],
  target: PutPlace | null,
): { value: string; label: string; detail?: string; detailLabel?: string }[] {
  const chips: {
    value: string;
    label: string;
    detail?: string;
    detailLabel?: string;
  }[] = places.map((place) => ({
    value: place.locationId,
    label: place.short,
    detail: String(place.quantity),
    detailLabel: String(place.quantity),
  }));
  // A place chosen with "Another place…": a chip for it, marked "new" until Add gives it its stock row.
  if (
    target &&
    !places.some((place) => place.locationId === target.locationId)
  ) {
    chips.push({
      value: target.locationId,
      label: target.short,
      detail: "new",
      detailLabel: "new",
    });
  }
  chips.push({ value: OTHER_PLACE, label: "Another place…" });
  return chips;
}

/**
 * The chips of "Where it goes" as the row draws them: each place's own name
 * (the last step of its path: "A1", "Bin 1", "Bag 2", with the " / " before it)
 * is marked as the part that is never cut, so the path gives way first.
 * "Another place…" and a chip whose label is a single step are left as they are.
 */
export function chipsKeepingOwnName<T extends { label: string }>(
  chips: readonly T[],
): (T & { keep?: string })[] {
  return chips.map((chip) => {
    const at = chip.label.lastIndexOf(" / ");
    return at > 0 ? { ...chip, keep: chip.label.slice(at) } : { ...chip };
  });
}

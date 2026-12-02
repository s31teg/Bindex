import type { PartInput, PictureDrawing } from "@/lib/part-picture";
import { specAsStored } from "@/lib/spec";
import { checkPictureChoice, itemDrawing, type PictureChoice } from "./choice";
import { noPictureReason, suggestSpecs } from "./suggest";
import {
  BINDEX_DECIDES_CAPTION,
  CHOSEN_CAPTION,
  chosenLine,
  describeDrawing,
  drawnAs,
  METAL_CAPTION,
  materialCaption,
  NAME_CAPTION,
  NEODYMIUM_CAPTION,
  NO_PICTURE,
  NO_PICTURE_YET,
  NO_PICTURE_YET_CAPTION,
  NONE_CHOSEN_LINE,
  noSpecCaption,
  specCaption,
  WOULD_NOT_DRAW,
  wouldDraw,
} from "./words";

/**
 * The Picture field's state (design-spec amendment 48, section 8.5): what the
 * field says, from the typed text and the choice, and nothing else. Pure; the
 * component renders from it on the server and in the browser alike.
 */

/** How long the typed text rests before the field reads it, as the draft saver's delay. */
export const PICTURE_FIELD_DELAY_MS = 600;

export type PictureFieldButton = "choose" | "show-none" | "let-bindex-decide";

export type PictureFieldState = {
  /** What the 64 px slot shows: `itemDrawing` of the typed text and the choice. */
  drawing: PictureDrawing | null;
  line: string;
  caption: string;
  /** Corrected specs, 0 to 2; only when nothing is chosen and Bindex draws none. */
  suggestions: string[];
  buttons: PictureFieldButton[];
};

const WITH_NO_CHOICE: PictureFieldButton[] = ["choose", "show-none"];
const WITH_A_CHOICE: PictureFieldButton[] = ["choose", "let-bindex-decide"];

/**
 * The field for a part; null for a tool (the field is not shown). The spec is
 * read as it will be stored (`specAsStored`). The buttons depend only on
 * whether a choice stands, never on the typed text.
 */
export function pictureFieldState(
  typed: PartInput,
  choice: PictureChoice | null,
): PictureFieldState | null {
  if (typed.kind === "tool") return null;
  const stored = { ...typed, spec: specAsStored(typed.spec ?? "") };

  if (choice?.source === "drawing") {
    return {
      drawing: itemDrawing({ ...stored, pictureChoice: choice }),
      line: chosenLine(describeDrawing(choice.drawing)),
      caption: CHOSEN_CAPTION,
      suggestions: [],
      buttons: WITH_A_CHOICE,
    };
  }

  const bindex = itemDrawing({ ...stored, pictureChoice: null });
  if (choice?.source === "none") {
    return {
      drawing: null,
      line: NONE_CHOSEN_LINE,
      caption: bindex ? wouldDraw(describeDrawing(bindex)) : WOULD_NOT_DRAW,
      suggestions: [],
      buttons: WITH_A_CHOICE,
    };
  }

  if ((stored.name ?? "").trim() === "") {
    return {
      drawing: null,
      line: NO_PICTURE_YET,
      caption: NO_PICTURE_YET_CAPTION,
      suggestions: [],
      buttons: WITH_NO_CHOICE,
    };
  }
  if (bindex) {
    return {
      drawing: bindex,
      line: drawnAs(describeDrawing(bindex)),
      caption: BINDEX_DECIDES_CAPTION,
      suggestions: [],
      buttons: WITH_NO_CHOICE,
    };
  }

  const suggestions = suggestSpecs(stored).map((s) => s.spec);
  const why = noPictureReason(stored);
  let line = NO_PICTURE;
  let caption = NAME_CAPTION;
  if (why?.reason === "no-spec") {
    line = NO_PICTURE_YET;
    caption = noSpecCaption(why.type);
  } else if (why?.reason === "spec") {
    caption = specCaption(why.type);
  } else if (why?.reason === "material") {
    caption =
      why.metal === "Neodymium"
        ? NEODYMIUM_CAPTION
        : why.metal === "Steel"
          ? METAL_CAPTION
          : materialCaption(stored.material ?? "");
  }
  return {
    drawing: null,
    line,
    caption,
    suggestions,
    buttons: WITH_NO_CHOICE,
  };
}

// --- What the form posts -------------------------------------------------------

/** The hidden field `picture` posts "" when the owner has not changed the picture in this visit. */
export const FORM_PICTURE_UNTOUCHED = "";
/** … "automatic" for Bindex decides. Otherwise the choice as JSON. */
export const FORM_PICTURE_AUTOMATIC = "automatic";

/** What the hidden field holds: undefined (untouched) is "", null is "automatic", a choice is its JSON. */
export function encodeFormPicture(
  choice: PictureChoice | null | undefined,
): string {
  if (choice === undefined) return FORM_PICTURE_UNTOUCHED;
  if (choice === null) return FORM_PICTURE_AUTOMATIC;
  return JSON.stringify(choice);
}

export type DecodedFormPicture =
  | { ok: true; value: undefined }
  | { ok: true; value: null }
  | { ok: true; value: PictureChoice }
  | { ok: false };

/**
 * The hidden field read back: undefined (leave the stored picture as it is),
 * null (Bindex decides), a checked choice, or a refusal for anything else.
 */
export function decodeFormPicture(text: unknown): DecodedFormPicture {
  if (typeof text !== "string") return { ok: false };
  if (text === FORM_PICTURE_UNTOUCHED) return { ok: true, value: undefined };
  if (text === FORM_PICTURE_AUTOMATIC) return { ok: true, value: null };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false };
  }
  const checked = checkPictureChoice(parsed);
  return checked.ok ? { ok: true, value: checked.choice } : { ok: false };
}

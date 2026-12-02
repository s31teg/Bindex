import {
  type PartInput,
  PICTURE_VERSION,
  type PictureDrawing,
  parsePictureQuery,
  partDrawing,
} from "@/lib/part-picture";

/**
 * The owner's chosen picture of a part (design-spec amendment 48). null (no
 * choice) lets Bindex decide from the name, spec, material and kind.
 *
 * `{ source: "none" }` shows no picture. `{ source: "drawing" }` shows that
 * drawing, which is always one the picture route would answer, canonical (on
 * its grid and inside its limits). `source` is the discriminator: a later
 * source (a library part) is read by this version as "Bindex decides".
 */
export type PictureChoice =
  | { source: "none" }
  | { source: "drawing"; drawing: PictureDrawing };

export type PictureChoiceCheck =
  | { ok: true; choice: PictureChoice }
  | { ok: false; path: string[]; message: string };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.prototype.toString.call(value) === "[object Object]"
  );
}

function refuse(path: string[], message: string): PictureChoiceCheck {
  return { ok: false, path, message };
}

const DRAWING_KEYS = [
  "type",
  "thread",
  "length",
  "outerDiameter",
  "material",
] as const;

/** The address's parameter name for a drawing field (the route calls the outside diameter "od"). */
function fieldOfParameter(parameter: string): string {
  return parameter === "od" ? "outerDiameter" : parameter;
}

/**
 * Checks a value on its way in. It builds the address the picture route would
 * receive for the drawing and runs the route's own `parsePictureQuery` on it
 * (so the limits live in one place), then requires the route's canonical
 * drawing to equal the one given: nothing is clamped or rounded in silence.
 */
export function checkPictureChoice(value: unknown): PictureChoiceCheck {
  if (!isPlainObject(value)) {
    return refuse(
      [],
      'A chosen picture is {"source":"none"} or {"source":"drawing","drawing":{…}}; null lets Bindex decide.',
    );
  }
  if (value.source === "none") {
    if (Object.keys(value).length === 1)
      return { ok: true, choice: { source: "none" } };
    return refuse([], '{"source":"none"} takes no other field.');
  }
  if (value.source !== "drawing") {
    return refuse(["source"], 'source must be "none" or "drawing".');
  }
  const keys = Object.keys(value);
  const drawing = value.drawing;
  if (
    keys.length !== 2 ||
    !keys.includes("source") ||
    !keys.includes("drawing") ||
    !isPlainObject(drawing)
  ) {
    return refuse(
      ["drawing"],
      '{"source":"drawing"} takes one more field, drawing, an object.',
    );
  }
  const drawingKeys = Object.keys(drawing);
  if (
    drawingKeys.length !== DRAWING_KEYS.length ||
    !DRAWING_KEYS.every((key) => drawingKeys.includes(key))
  ) {
    return refuse(
      ["drawing"],
      "A drawing has exactly type, thread, length, outerDiameter and material (null where the type has none).",
    );
  }
  const { type, thread, length, outerDiameter, material } = drawing;
  if (
    typeof type !== "string" ||
    typeof material !== "string" ||
    (thread !== null && typeof thread !== "string") ||
    (length !== null && typeof length !== "number") ||
    (outerDiameter !== null && typeof outerDiameter !== "number")
  ) {
    return refuse(
      ["drawing"],
      "type and material are text, thread is text or null, length and outerDiameter are numbers or null.",
    );
  }

  const query: Record<string, string> = {
    v: String(PICTURE_VERSION),
    type,
    material,
    size: "40x40",
    ratio: "1",
    scheme: "light",
  };
  if (thread !== null) query.thread = thread as string;
  if (length !== null) query.length = String(length);
  if (outerDiameter !== null) query.od = String(outerDiameter);
  const parsed = parsePictureQuery(query);
  if (!parsed.ok) {
    return refuse(["drawing", fieldOfParameter(parsed.field)], parsed.message);
  }
  const canonical = parsed.request.drawing;
  for (const key of ["length", "outerDiameter"] as const) {
    if (canonical[key] !== drawing[key]) {
      return refuse(
        ["drawing", key],
        `${drawing[key]} is not a ${key} Bindex draws for this picture; the nearest it draws is ${canonical[key]}.`,
      );
    }
  }
  return {
    ok: true,
    choice: {
      source: "drawing",
      drawing: {
        type: canonical.type,
        thread: canonical.thread,
        length: canonical.length,
        outerDiameter: canonical.outerDiameter,
        material: canonical.material,
      } as PictureDrawing,
    },
  };
}

/**
 * A stored value as this version reads it: a choice, or null (Bindex decides)
 * for nothing, JSON null or anything it cannot read. It does not parse
 * strings (a double-encoded value reads as "Bindex decides") and never throws.
 */
export function readPictureChoice(value: unknown): PictureChoice | null {
  try {
    if (!isPlainObject(value)) return null;
    const checked = checkPictureChoice(value);
    return checked.ok ? checked.choice : null;
  } catch {
    return null;
  }
}

/** An item as far as its picture goes: what Bindex reads, and the owner's choice. */
export type ItemPictureInput = PartInput & {
  pictureChoice: PictureChoice | null;
};

/**
 * The picture an item shows, on every screen: none for a tool; the owner's
 * chosen picture when there is one (a drawing, or none); otherwise what Bindex
 * decides from the name, spec, material and kind (partDrawing, unchanged).
 * Pure; shared by the server and the browser.
 */
export function itemDrawing(item: ItemPictureInput): PictureDrawing | null {
  if (item.kind === "tool") return null;
  const choice = item.pictureChoice;
  if (!choice) return partDrawing(item);
  return choice.source === "drawing" ? choice.drawing : null;
}

/** What a part shows, in one word, for MCP: null for a tool. */
export type PictureShown = "bindex" | "chosen" | "none-chosen" | "none";

export function pictureShown(item: ItemPictureInput): PictureShown | null {
  if (item.kind === "tool") return null;
  const choice = item.pictureChoice;
  if (choice) return choice.source === "drawing" ? "chosen" : "none-chosen";
  return partDrawing(item) ? "bindex" : "none";
}

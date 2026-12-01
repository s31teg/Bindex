/**
 * What a hand-held barcode reader looks like to a page: it types the
 * characters and presses Enter (design-spec amendment 45, section 11.9). This
 * is the rule, with no browser in it: `stepTypedScan` takes the buffer and one
 * keydown and says what the buffer is now, whether the key's default must be
 * prevented, and whether a scan is complete.
 *
 * No timing guess tells a reader from a person. A person who types four
 * characters outside a field and presses Enter in Put away starts a lookup,
 * which changes nothing. The 1000 ms only forgets a half-typed buffer that
 * was left behind, so that a stray key does not join a later scan.
 *
 * A key is never prevented unless it is buffered, or it is the Enter that
 * ends buffered keys: a Space or an Enter with nothing buffered still presses
 * a focused button for a person, and Escape still closes a sheet.
 */

/** A buffer whose last key came longer ago than this counts as empty. */
export const TYPED_STALE_MS = 1000;
/** The fewest characters that make a scan when Enter follows. */
export const TYPED_MIN_LENGTH = 4;

/** Keys that change a character or the keyboard and are not part of a scan. */
const MODIFIER_KEYS = new Set([
  "Shift",
  "CapsLock",
  "AltGraph",
  "Control",
  "Alt",
  "Meta",
]);

export type TypedBuffer = {
  text: string;
  /** `event.timeStamp` of the last key that went into the buffer, or null when it is empty. */
  last: number | null;
};

export const EMPTY_TYPED_BUFFER: TypedBuffer = { text: "", last: null };

export type TypedKey = {
  key: string;
  /** `event.timeStamp`. */
  at: number;
  ctrl: boolean;
  meta: boolean;
  alt: boolean;
  /** The key went to an editable element (input, textarea, select, contenteditable). */
  editable: boolean;
};

export type TypedStep = {
  buffer: TypedBuffer;
  /** The key's default must be prevented (the key was buffered, or it ended a buffered scan). */
  preventDefault: boolean;
  /** A complete scan: four characters or more, ended by Enter. */
  scan: string | null;
};

const keep = (buffer: TypedBuffer): TypedStep => ({
  buffer,
  preventDefault: false,
  scan: null,
});

/** The buffer as this key finds it: a buffer left behind for too long is empty. */
function fresh(buffer: TypedBuffer, at: number): TypedBuffer {
  return buffer.last !== null && at - buffer.last > TYPED_STALE_MS
    ? EMPTY_TYPED_BUFFER
    : buffer;
}

export function stepTypedScan(buffer: TypedBuffer, key: TypedKey): TypedStep {
  // 0. Typing into a field, or a shortcut: not a reader's, and the buffer stays as it is.
  if (key.editable || key.ctrl || key.meta || key.alt) return keep(buffer);
  // 1. A reader sends a Shift before each capital: it is not part of the scan.
  if (MODIFIER_KEYS.has(key.key)) return keep(buffer);

  const current = fresh(buffer, key.at);

  // 3. A printable character other than Space.
  if (key.key.length === 1 && key.key !== " ") {
    return {
      buffer: { text: current.text + key.key, last: key.at },
      preventDefault: true,
      scan: null,
    };
  }
  // 4. Space belongs to the scan only while something is buffered: otherwise it presses a focused button.
  if (key.key === " ") {
    if (current.text === "") return keep(EMPTY_TYPED_BUFFER);
    return {
      buffer: { text: `${current.text} `, last: key.at },
      preventDefault: true,
      scan: null,
    };
  }
  // 5. Enter after buffered keys never presses a focused button, whatever the buffer's length.
  if (key.key === "Enter") {
    if (current.text === "") return keep(EMPTY_TYPED_BUFFER);
    return {
      buffer: EMPTY_TYPED_BUFFER,
      preventDefault: true,
      scan:
        current.text.trim().length >= TYPED_MIN_LENGTH
          ? current.text.trim()
          : null,
    };
  }
  // 6. Escape, Tab, an arrow, anything else: the buffer empties, the key keeps its default.
  return keep(EMPTY_TYPED_BUFFER);
}

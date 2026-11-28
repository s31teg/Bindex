import "server-only";

/**
 * Parsers for what a Zebra printer says back on port 9100. Pure functions over
 * the text of a reply; none of them touches the network.
 *
 * Replies are framed STX (0x02) ... ETX (0x03), usually followed by CR LF, but
 * a parser also accepts a reply that arrives without the framing (a proxy or an
 * older firmware may strip it). Each returns null when the text is not the
 * reply it parses, so the caller can say so in words.
 *
 * Reference: ZPL II Programming Guide, ~HI, ~HS, ~HQES and ^HW; see the notes
 * in the research file. The field layouts are verified against the guide; the
 * exact whitespace of a real printer's directory listing is not, so that
 * parser is deliberately forgiving.
 */

export const STX = "\x02";
export const ETX = "\x03";

/** The bytes between each STX and the next ETX, or the whole text if unframed. */
export function frames(text: string): string[] {
  const out: string[] = [];
  let index = 0;
  while (index < text.length) {
    const start = text.indexOf(STX, index);
    if (start === -1) break;
    const end = text.indexOf(ETX, start + 1);
    out.push(text.slice(start + 1, end === -1 ? undefined : end));
    if (end === -1) break;
    index = end + 1;
  }
  if (out.length === 0) {
    const bare = text.split(ETX).join("").trim();
    if (bare !== "") out.push(bare);
  }
  return out;
}

const lines = (frame: string): string[] =>
  frame
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");

// --- ~HI host identification -------------------------------------------------

export interface HostIdentification {
  /** Printer model as it names itself, e.g. "ZD420-203dpi". */
  model: string;
  /** Firmware version, e.g. "V84.20.18Z". */
  firmware: string;
  /** Print resolution in dots per millimetre (6, 8, 12 or 24). */
  dpmm: number;
  /** Memory in kilobytes, when it says. */
  memoryKb: number | null;
  /** Any further fields, for the settings screen. */
  options: string[];
}

/** ~HI answers "model,firmware,dots-per-mm,memory,options". */
export function parseHostIdentification(
  text: string,
): HostIdentification | null {
  const [frame] = frames(text);
  const first = frame ? lines(frame)[0] : undefined;
  if (!first) return null;
  const fields = first.split(",").map((field) => field.trim());
  const [model, firmware, dpmmText, memoryText, ...options] = fields;
  if (!model || !firmware || !dpmmText) return null;
  if (!/^\d+$/.test(dpmmText)) return null;
  const memory = memoryText ? /^(\d+)\s*KB$/i.exec(memoryText) : null;
  return {
    model,
    firmware,
    dpmm: Number(dpmmText),
    memoryKb: memory ? Number(memory[1]) : null,
    options: options.filter((option) => option !== ""),
  };
}

// --- ~HS host status ---------------------------------------------------------

export interface HostStatus {
  paperOut: boolean;
  paused: boolean;
  headOpen: boolean;
  ribbonOut: boolean;
  /** The receive buffer is full. */
  bufferFull: boolean;
  overTemperature: boolean;
  underTemperature: boolean;
  /** Label length in dots, as measured by the printer. */
  labelLengthDots: number;
  formatsInBuffer: number;
  labelsRemaining: number;
  /** Thermal transfer (ribbon) rather than direct thermal. */
  thermalTransfer: boolean;
  /** Continuous media rather than die-cut. */
  continuousMedia: boolean;
  /** Print mode code: 0 rewind, 1 peel, 2 tear-off, 3 cutter... */
  printMode: number;
  /** Number of graphics stored in memory. */
  graphicsStored: number;
}

const flag = (value: string | undefined): boolean => value?.trim() === "1";
const int = (value: string | undefined): number => {
  const parsed = Number.parseInt((value ?? "").trim(), 10);
  return Number.isFinite(parsed) ? parsed : 0;
};

/**
 * ~HS answers three framed strings:
 *  1: aaa,b,c,dddd,eee,f,g,h,iii,j,k,l
 *     comms, paper out, pause, label length, formats in buffer, buffer full,
 *     diagnostic mode, partial format, unused, corrupt RAM, under temperature,
 *     over temperature
 *  2: mmm,n,o,p,q,r,s,t,uuuuuuuu,v,www
 *     function settings (hex; bit 7 = continuous media), unused, head up,
 *     ribbon out, thermal transfer, print mode, print width mode, label
 *     waiting, labels remaining, format while printing, graphics stored
 *  3: xxxx,y   password, static RAM
 * Returns null unless the first two strings have the right number of fields.
 */
export function parseHostStatus(text: string): HostStatus | null {
  const parts = frames(text);
  // Unframed, one string per line.
  const strings = parts.length >= 2 ? parts : parts.flatMap((p) => lines(p));
  const one = strings[0] ? lines(strings[0])[0] : undefined;
  const two = strings[1] ? lines(strings[1])[0] : undefined;
  if (!one || !two) return null;
  const a = one.split(",");
  const b = two.split(",");
  if (a.length < 12 || b.length < 11) return null;
  const function_ = Number.parseInt((b[0] ?? "").trim(), 16);
  return {
    paperOut: flag(a[1]),
    paused: flag(a[2]),
    labelLengthDots: int(a[3]),
    formatsInBuffer: int(a[4]),
    bufferFull: flag(a[5]),
    underTemperature: flag(a[10]),
    overTemperature: flag(a[11]),
    headOpen: flag(b[2]),
    ribbonOut: flag(b[3]),
    thermalTransfer: flag(b[4]),
    printMode: int(b[5]),
    labelsRemaining: int(b[8]),
    graphicsStored: int(b[10]),
    continuousMedia: Number.isFinite(function_) && (function_ & 0x80) !== 0,
  };
}

// --- ~HQES extended error status -----------------------------------------------

export interface ErrorStatus {
  /** Any error at all. */
  hasErrors: boolean;
  hasWarnings: boolean;
  errors: {
    mediaOut: boolean;
    ribbonOut: boolean;
    headOpen: boolean;
    cutterFault: boolean;
    printheadOverTemperature: boolean;
    motorOverTemperature: boolean;
    badPrintheadElement: boolean;
    printheadDetectError: boolean;
    invalidFirmwareConfig: boolean;
    thermistorOpen: boolean;
    paused: boolean;
  };
  warnings: {
    needsCalibration: boolean;
    cleanPrinthead: boolean;
    replacePrinthead: boolean;
    paperNearEnd: boolean;
  };
  /** The raw hex groups, for the log. */
  raw: { errors: string; warnings: string };
}

/** The value of nibble `n` (1 is the least significant) of a hex string. */
function nibble(hex: string, n: number): number {
  const digit = hex.charAt(hex.length - n);
  const value = Number.parseInt(digit, 16);
  return Number.isFinite(value) ? value : 0;
}

/**
 * ~HQES answers
 *   PRINTER STATUS
 *    ERRORS: 1 00000000 00000005
 *    WARNINGS: 1 00000000 00000002
 * Each group line is: flag, then two 8-digit hex groups (nibbles 16-9, then
 * 8-1). Nibble 1 of the errors: 1 media out, 2 ribbon out, 4 head open,
 * 8 cutter fault. Nibble 2: 1 head over-temperature, 2 motor over-temperature,
 * 4 bad head element, 8 head detect error. Nibble 3: 1 invalid firmware
 * configuration, 2 thermistor open. Nibble 5, value 1: paused. Warnings,
 * nibble 1: 1 needs calibration, 2 clean head, 4 replace head, 8 paper near end.
 */
export function parseErrorStatus(text: string): ErrorStatus | null {
  const [frame] = frames(text);
  if (!frame) return null;
  let errorsLine: RegExpExecArray | null = null;
  let warningsLine: RegExpExecArray | null = null;
  for (const line of lines(frame)) {
    errorsLine ??=
      /^ERRORS:\s*(\d)\s+([0-9A-Fa-f]{8})\s+([0-9A-Fa-f]{8})$/.exec(line);
    warningsLine ??=
      /^WARNINGS:\s*(\d)\s+([0-9A-Fa-f]{8})\s+([0-9A-Fa-f]{8})$/.exec(line);
  }
  if (!errorsLine || !warningsLine) return null;
  const e = errorsLine[3] ?? "00000000";
  const w = warningsLine[3] ?? "00000000";
  const has = (value: number, bit: number) => (value & bit) !== 0;
  const errors = {
    mediaOut: has(nibble(e, 1), 1),
    ribbonOut: has(nibble(e, 1), 2),
    headOpen: has(nibble(e, 1), 4),
    cutterFault: has(nibble(e, 1), 8),
    printheadOverTemperature: has(nibble(e, 2), 1),
    motorOverTemperature: has(nibble(e, 2), 2),
    badPrintheadElement: has(nibble(e, 2), 4),
    printheadDetectError: has(nibble(e, 2), 8),
    invalidFirmwareConfig: has(nibble(e, 3), 1),
    thermistorOpen: has(nibble(e, 3), 2),
    paused: has(nibble(e, 5), 1),
  };
  const warnings = {
    needsCalibration: has(nibble(w, 1), 1),
    cleanPrinthead: has(nibble(w, 1), 2),
    replacePrinthead: has(nibble(w, 1), 4),
    paperNearEnd: has(nibble(w, 1), 8),
  };
  return {
    hasErrors: Object.values(errors).some(Boolean),
    hasWarnings: Object.values(warnings).some(Boolean),
    errors,
    warnings,
    raw: {
      errors: `${errorsLine[2]} ${errorsLine[3]}`,
      warnings: `${warningsLine[2]} ${warningsLine[3]}`,
    },
  };
}

// --- ^HW directory listing -----------------------------------------------------

export interface DirectoryEntry {
  /** "BXP1A.ZPL", as the printer prints it, with padding removed. */
  name: string;
  /** The drive it was found on ("E"), when the line says. */
  drive: string | null;
  /** Object size in bytes. */
  size: number;
}

export interface DirectoryListing {
  files: DirectoryEntry[];
  /** Free space on the drive, when the listing ends with the usual line. */
  bytesFree: number | null;
}

const ENTRY =
  /^\*\s*(?:([A-Za-z]):)?\s*([A-Za-z0-9_\-$]+)\s*\.\s*([A-Za-z0-9]{1,3})\s+(\d+)(?:\s+\S+)?$/;

/**
 * ^HW answers
 *   <STX><CR><LF>DIR E:<CR><LF>
 *   *E:BXP1A.ZPL      1234<CR><LF>
 *   <CR><LF>-1234567 bytes free E:<CR><LF><ETX>
 * Each file line starts with "*". Several drives in one reply (^HW for R: and
 * E: at once) are all returned; the drive is on each entry. A reply with no
 * file lines is a valid empty directory when it names a DIR or free space;
 * anything else is null.
 */
export function parseDirectoryListing(text: string): DirectoryListing | null {
  const [frame] = frames(text);
  if (frame === undefined) return null;
  const files: DirectoryEntry[] = [];
  let bytesFree: number | null = null;
  let recognised = false;
  let currentDrive: string | null = null;
  for (const line of lines(frame)) {
    const dir = /^-?\s*DIR\s+([A-Za-z]):/i.exec(line);
    if (dir) {
      recognised = true;
      currentDrive = (dir[1] ?? "").toUpperCase();
      continue;
    }
    const free = /(\d+)\s+bytes\s+free/i.exec(line);
    if (free) {
      recognised = true;
      bytesFree = Number(free[1]);
      continue;
    }
    const entry = ENTRY.exec(line);
    if (entry) {
      recognised = true;
      files.push({
        name: `${(entry[2] ?? "").toUpperCase()}.${(entry[3] ?? "").toUpperCase()}`,
        drive: entry[1] ? entry[1].toUpperCase() : currentDrive,
        size: Number(entry[4]),
      });
    }
  }
  return recognised ? { files, bytesFree } : null;
}

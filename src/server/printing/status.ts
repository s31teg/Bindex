import "server-only";
import type { ErrorStatus, HostStatus } from "./zebra-parsers";

/**
 * Turns what a printer reports (~HS and ~HQES) into plain English for the
 * settings screen and the "why did my print not come out" message. Pure: the
 * service in printers.ts does the talking.
 */

export interface StatusIssue {
  /** Stable code for the UI to key on. */
  code: string;
  message: string;
}

export interface PrinterStatus {
  reachable: boolean;
  /** ready: nothing wrong. attention: it answered but needs a person. offline: no connection. */
  state: "ready" | "attention" | "offline";
  /** One sentence for a banner. */
  summary: string;
  problems: StatusIssue[];
  warnings: StatusIssue[];
  /** The label length the printer measured, in millimetres. */
  labelLengthMm: number | null;
  formatsInBuffer: number | null;
  /** The printer connected but gave no ~HS reply, which is how it signals some faults. */
  silentOnStatus: boolean;
  checkedAt: string;
}

const MESSAGES = {
  "media-out":
    "Out of labels, or the label sensor cannot see the media. Load labels, then press Feed.",
  paused: "Paused. Press the pause button on the printer to resume.",
  "head-open": "The print head is open. Close it firmly.",
  "ribbon-out": "Out of ribbon.",
  "buffer-full":
    "The printer's memory is full. Wait for it to finish, or cancel pending jobs.",
  "head-hot": "The print head is too hot. Let it cool down.",
  "head-cold": "The print head is too cold. Let the printer warm up.",
  "motor-hot": "The motor is too hot. Let the printer cool down.",
  "cutter-fault": "The cutter is jammed.",
  "bad-element":
    "A print head element has failed, so labels may have a faint line.",
  "head-detect": "The printer cannot detect its print head.",
  "firmware-config": "The printer's firmware configuration is invalid.",
  thermistor: "The print head's temperature sensor is faulty.",
  "no-status-reply":
    "The printer is connected but not answering status requests. That usually means it is out of labels, has its head open or is too hot.",
} as const;

const WARNING_MESSAGES = {
  "needs-calibration": "Needs media calibration. Run Calibrate.",
  "clean-head": "The print head needs cleaning.",
  "replace-head": "The print head is wearing out; plan to replace it.",
  "paper-near-end": "Labels are running low.",
  "status-unreadable": "The printer's status reply could not be read.",
} as const;

type ProblemCode = keyof typeof MESSAGES;
type WarningCode = keyof typeof WARNING_MESSAGES;

export function describeStatus(input: {
  hs: HostStatus | null;
  hqes: ErrorStatus | null;
  /** ~HS got no reply. */
  silentOnStatus: boolean;
  /** The printer's resolution, to convert the measured length. */
  dpmm: number;
  now?: Date;
}): PrinterStatus {
  const { hs, hqes } = input;
  const problems = new Set<ProblemCode>();
  const warnings = new Set<WarningCode>();

  if (hs) {
    if (hs.paperOut) problems.add("media-out");
    if (hs.paused) problems.add("paused");
    if (hs.headOpen) problems.add("head-open");
    if (hs.ribbonOut && hs.thermalTransfer) problems.add("ribbon-out");
    if (hs.bufferFull) problems.add("buffer-full");
    if (hs.overTemperature) problems.add("head-hot");
    if (hs.underTemperature) problems.add("head-cold");
  }
  if (hqes) {
    const e = hqes.errors;
    if (e.mediaOut) problems.add("media-out");
    // A direct thermal printer has no ribbon to run out of.
    if (e.ribbonOut && (hs === null || hs.thermalTransfer))
      problems.add("ribbon-out");
    if (e.headOpen) problems.add("head-open");
    if (e.cutterFault) problems.add("cutter-fault");
    if (e.printheadOverTemperature) problems.add("head-hot");
    if (e.motorOverTemperature) problems.add("motor-hot");
    if (e.badPrintheadElement) problems.add("bad-element");
    if (e.printheadDetectError) problems.add("head-detect");
    if (e.invalidFirmwareConfig) problems.add("firmware-config");
    if (e.thermistorOpen) problems.add("thermistor");
    if (e.paused) problems.add("paused");
    const w = hqes.warnings;
    if (w.needsCalibration) warnings.add("needs-calibration");
    if (w.cleanPrinthead) warnings.add("clean-head");
    if (w.replacePrinthead) warnings.add("replace-head");
    if (w.paperNearEnd) warnings.add("paper-near-end");
  }
  if (input.silentOnStatus && problems.size === 0) {
    problems.add("no-status-reply");
  }
  if (!hs && !input.silentOnStatus) warnings.add("status-unreadable");

  const problemList = [...problems].map((code) => ({
    code,
    message: MESSAGES[code],
  }));
  const warningList = [...warnings].map((code) => ({
    code,
    message: WARNING_MESSAGES[code],
  }));
  const state = problemList.length > 0 ? "attention" : "ready";
  const length =
    hs && hs.labelLengthDots > 0 && input.dpmm > 0
      ? Math.round((hs.labelLengthDots / input.dpmm) * 10) / 10
      : null;
  return {
    reachable: true,
    state,
    summary:
      state === "ready"
        ? "Ready"
        : problemList.map((problem) => problem.message).join(" "),
    problems: problemList,
    warnings: warningList,
    labelLengthMm: length,
    formatsInBuffer: hs ? hs.formatsInBuffer : null,
    silentOnStatus: input.silentOnStatus,
    checkedAt: (input.now ?? new Date()).toISOString(),
  };
}

/** The status of a printer that could not be reached at all. */
export function offlineStatus(
  message: string,
  now = new Date(),
): PrinterStatus {
  return {
    reachable: false,
    state: "offline",
    summary: message,
    problems: [{ code: "offline", message }],
    warnings: [],
    labelLengthMm: null,
    formatsInBuffer: null,
    silentOnStatus: false,
    checkedAt: now.toISOString(),
  };
}

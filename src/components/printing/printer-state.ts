/**
 * The printer's state in words, from what the database last stored
 * (`printers.last_status`, a PrinterStatus written by getStatus). Pure: no
 * server imports, so the status strip, the top-bar chip and the tests share it.
 */

export type PrinterStateKind =
  | "ready"
  | "paused"
  | "out-of-labels"
  | "head-open"
  | "needs-attention"
  | "not-answering"
  | "not-checked"
  | "not-set-up";

/** The part of a stored PrinterStatus the screens use. All plain data. */
export type StoredStatus = {
  reachable: boolean;
  state: "ready" | "attention" | "offline";
  summary: string;
  problems: { code: string; message: string }[];
  warnings: { code: string; message: string }[];
  labelLengthMm: number | null;
  silentOnStatus: boolean;
  checkedAt: string;
};

export type PrinterStateView = {
  kind: PrinterStateKind;
  /** One or two words: "Ready", "Out of labels". */
  title: string;
  /** What is wrong, in sentences, most important first. Empty when ready. */
  lines: string[];
  /** Things worth knowing that do not stop printing ("Labels are running low."). */
  warnings: string[];
  /** ISO time of the check this is from; null when never checked. */
  checkedAt: string | null;
  /** ISO time the server made this view at: the "now" a hydrated component counts the age of `checkedAt` from. */
  renderedAt: string;
  /** The print head, when the printer answered: closed or open. */
  head?: "closed" | "open" | null;
  /** The labels, when the printer answered: loaded ("ok") or out. */
  media?: "ok" | "out" | null;
};

export const STATE_TITLES: Record<PrinterStateKind, string> = {
  ready: "Ready",
  paused: "Paused",
  "out-of-labels": "Out of labels",
  "head-open": "Head open",
  "needs-attention": "Needs attention",
  "not-answering": "Not answering",
  "not-checked": "Not checked yet",
  "not-set-up": "Not set up",
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isIssueList = (value: unknown): value is { message: string }[] =>
  Array.isArray(value) &&
  value.every((item) => isRecord(item) && typeof item.message === "string");

/** Reads the jsonb column defensively: anything that is not a status is "never checked". */
export function readStoredStatus(value: unknown): StoredStatus | null {
  if (!isRecord(value)) return null;
  if (typeof value.checkedAt !== "string") return null;
  if (typeof value.reachable !== "boolean") return null;
  if (!isIssueList(value.problems) || !isIssueList(value.warnings)) return null;
  const issues = (list: unknown) =>
    (list as { code?: unknown; message: string }[]).map((item) => ({
      code: typeof item.code === "string" ? item.code : "",
      message: item.message,
    }));
  return {
    reachable: value.reachable,
    state:
      value.state === "ready" || value.state === "offline"
        ? value.state
        : "attention",
    summary: typeof value.summary === "string" ? value.summary : "",
    problems: issues(value.problems),
    warnings: issues(value.warnings),
    labelLengthMm:
      typeof value.labelLengthMm === "number" ? value.labelLengthMm : null,
    silentOnStatus: value.silentOnStatus === true,
    checkedAt: value.checkedAt,
  };
}

/** The order problems decide the headline: what stops a label first. */
const HEADLINE: [code: string, kind: PrinterStateKind][] = [
  ["head-open", "head-open"],
  ["media-out", "out-of-labels"],
  ["paused", "paused"],
];

/** Turns a stored status into the words shown on the strip, the chip and the status section. */
export function describePrinterState(
  status: StoredStatus | null,
  now: Date,
): PrinterStateView {
  const renderedAt = now.toISOString();
  if (!status) {
    return {
      kind: "not-checked",
      title: STATE_TITLES["not-checked"],
      lines: [],
      warnings: [],
      checkedAt: null,
      renderedAt,
    };
  }
  const warnings = status.warnings.map((warning) => warning.message);
  const codes = new Set(status.problems.map((problem) => problem.code));
  let kind: PrinterStateKind;
  if (!status.reachable) {
    kind = "not-answering";
  } else {
    kind =
      HEADLINE.find(([code]) => codes.has(code))?.[1] ??
      (codes.has("no-status-reply")
        ? "not-answering"
        : status.problems.length > 0
          ? "needs-attention"
          : "ready");
  }
  return {
    kind,
    title: STATE_TITLES[kind],
    lines: status.problems.map((problem) => problem.message),
    warnings,
    checkedAt: status.checkedAt,
    renderedAt,
    head: status.reachable
      ? codes.has("head-open")
        ? "open"
        : "closed"
      : null,
    media: status.reachable ? (codes.has("media-out") ? "out" : "ok") : null,
  };
}

/** "just now", "5 min ago", "3 h ago", "2 d ago". */
export function ageWords(iso: string | null, now: Date): string {
  if (!iso) return "never";
  const seconds = Math.max(
    0,
    Math.round((now.getTime() - Date.parse(iso)) / 1000),
  );
  if (Number.isNaN(seconds)) return "never";
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}

/** Past this age the chip says when the state was last seen, since it is not live. */
export const STALE_AFTER_MS = 60 * 60 * 1000;

export function isStale(iso: string | null, now: Date): boolean {
  if (!iso) return true;
  return now.getTime() - Date.parse(iso) > STALE_AFTER_MS;
}

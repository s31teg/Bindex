import { formatMovementWhen } from "@/components/movement-row";

/**
 * When a check started or finished, in the app's one date format (the one the
 * movement rows, tokens and the label tray use): today shows the time ("Today
 * 15:12"), the last six days the weekday ("Mon 18:40"), older the date
 * ("12 Nov"). `now` is the caller's clock.
 */
export function formatWhen(value: string | Date, now: Date): string {
  return formatMovementWhen(new Date(value), now);
}

/** "1 line" or "9 lines". */
export function linesText(count: number): string {
  return count === 1 ? "1 line" : `${count} lines`;
}

/** "1 line was not counted and was left as it was." / "2 lines were not counted and were left as they were." */
export function uncountedText(count: number): string {
  return count === 1
    ? `${linesText(count)} was not counted and was left as it was.`
    : `${linesText(count)} were not counted and were left as they were.`;
}

/** The Finish confirmation: "1 line will change. ..." / "3 lines will change. ...", or none. */
export function willChangeText(count: number): string {
  return count === 0
    ? "No stock will change. The check is closed."
    : `${linesText(count)} will change. Each change is written to the item's history.`;
}

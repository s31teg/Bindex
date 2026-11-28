const SEP = " / ";

const lastStep = (path: string) => path.split(SEP).pop() ?? path;

/** True when `inner` is `outer` itself or sits somewhere below it. */
const isWithin = (inner: string, outer: string) =>
  inner === outer || inner.startsWith(`${outer}${SEP}`);

export type OverlapWording = {
  title: string;
  /** Names both places and says which contains which. */
  text: string;
  /** The label of the button that opens the other check. */
  openLabel: string;
};

/**
 * What to say when a check cannot start because another open check covers the
 * requested place, one of its parents or one of the places inside it. Which
 * place contains which is worked out from the two paths ("Office / Shelf A /
 * Box 02").
 */
export function overlapWording(
  requestedPath: string,
  openPath: string,
): OverlapWording {
  const requested = lastStep(requestedPath);
  const open = lastStep(openPath);
  const finish = "Finish or abandon that one first.";
  const base = { title: "Another check is open here" };
  if (requestedPath !== openPath && isWithin(requestedPath, openPath)) {
    return {
      ...base,
      text: `${requested} is inside ${open}, which already has an open stock check. ${finish}`,
      openLabel: `Open the check of ${open}`,
    };
  }
  if (requestedPath !== openPath && isWithin(openPath, requestedPath)) {
    return {
      ...base,
      text: `${requested} has ${open} inside it, and ${open} already has an open stock check. ${finish}`,
      openLabel: `Open the check of ${open}`,
    };
  }
  return {
    ...base,
    text: `${requested} overlaps ${open}, which already has an open stock check. ${finish}`,
    openLabel: `Open the check of ${open}`,
  };
}

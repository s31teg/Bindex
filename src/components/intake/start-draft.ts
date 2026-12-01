import { type CarryRef, draftHref, type PlaceRef } from "./place-links";

/**
 * The rules of starting a draft from photos, apart from React so they can be
 * tested: one press opens one file chooser, and one set of photos makes one
 * draft, however fast the presses come.
 */

/**
 * What stops a second press. `pressed` is asked when a Take photo button is
 * pressed: it says yes once, until the chooser closes (a file was picked, the
 * chooser was cancelled, or the page was left). `starting` is asked when
 * photos were picked: it says yes once, until the draft failed or the page
 * was left.
 */
export function createStartGuard() {
  let choosing = false;
  let starting = false;
  return {
    /** True when a chooser should open now; false while one is open or a draft is starting. */
    pressed(): boolean {
      if (choosing || starting) return false;
      choosing = true;
      return true;
    },
    /** The chooser closed with no photos, or with some. */
    chooserClosed(): void {
      choosing = false;
    },
    /** True when a draft may be made for the photos just picked. */
    starts(): boolean {
      choosing = false;
      if (starting) return false;
      starting = true;
      return true;
    },
    /** The draft could not be made: photos may be picked again. */
    failed(): void {
      starting = false;
    },
    /** Back to rest: the page was left, or is shown again. */
    reset(): void {
      choosing = false;
      starting = false;
    },
  };
}

export type StartGuard = ReturnType<typeof createStartGuard>;

type Made =
  | { ok: true; data: { id: string } }
  | { ok: false; error: { message: string } };

export type StartDeps = {
  createDraft: (input: {
    locationId?: string;
    barcode?: string;
  }) => Promise<Made>;
  hold: (draftId: string, files: File[]) => void;
  go: (href: string) => void;
  busy: (busy: boolean) => void;
  error: (message: string | null) => void;
  /** Called once photos are accepted for a draft, before it is made. */
  started?: () => void;
};

/**
 * Makes a draft for the photos and moves to it. Answers "started" when the
 * browser was sent to the draft, "refused" when the draft could not be made
 * (the message is given to `error`), and "ignored" when there were no photos
 * or a draft was already being made for them.
 */
export async function startDraft(
  guard: StartGuard,
  deps: StartDeps,
  files: File[],
  place?: PlaceRef | null,
  carry?: CarryRef | null,
): Promise<"started" | "refused" | "ignored"> {
  if (files.length === 0) {
    guard.chooserClosed();
    return "ignored";
  }
  if (!guard.starts()) return "ignored";
  deps.busy(true);
  deps.error(null);
  deps.started?.();
  let result: Made;
  try {
    // The barcode of a packet Put away did not know goes with the draft; saving remembers it.
    result = await deps.createDraft({
      ...(place ? { locationId: place.id } : {}),
      ...(carry?.barcode ? { barcode: carry.barcode } : {}),
    });
  } catch {
    result = {
      ok: false,
      error: { message: "The draft could not be made. Check the connection." },
    };
  }
  if (!result.ok) {
    guard.failed();
    deps.busy(false);
    deps.error(result.error.message);
    return "refused";
  }
  deps.hold(result.data.id, files);
  deps.go(
    draftHref(
      result.data.id,
      place ? { id: place.id, code: place.code ?? null } : null,
      carry,
    ),
  );
  return "started";
}
